# 03: Architecture and stack (Passline)

Goals, in priority order: **fast** (p95 < 50 ms server time on core pages), **reliable** (one process, few moving parts, transactional writes, tested), **cheap to run** (under $15/mo until roughly 500 customers).

## 1. What the product does (MVP scope)

| Capability | Description |
|---|---|
| Catalog | SKUs with HTS code, country of origin, customs value per unit, sell price, annual volume. Imported by CSV or added by hand |
| Measure library | Tariff measures (Section 301, Section 232, Section 122, IEEPA and others), each with a rate, HTS-prefix scope, origin scope, effective window, stacking exclusions, source citation and a refundable flag. Every org gets its own editable copy of a curated library |
| Duty engine | For each SKU on a date: matching measures, then stacking exclusions, then additional duty per unit, then a surcharge under the org's pass-through policy |
| Schedules | Versioned surcharge schedules: draft, then published, then superseded. Published schedules are immutable snapshots that store their full basis |
| Customer notice | Public, unguessable-token page showing the per-SKU surcharge **and its basis** (measure, rate, citation, effective date). Printable, plus a CSV export for ERP import |
| Drift monitor | Compares the live schedule with what today's measures justify. Flags over-collection (unwind needed) and under-recovery (margin leak) with annualized dollars. Also lists measures that start or expire within 60 days |
| Audit log | Every publish, import and measure edit, recorded with user and time |

## 2. Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | **Node.js 20 LTS + TypeScript** | One language end to end; huge hiring pool |
| HTTP | **Fastify 5** | One of the fastest Node frameworks; schema hooks; `inject()` for in-process tests |
| Rendering | **Server-rendered HTML** (tagged-template views with auto-escaping) and one small vanilla JS file | No SPA bundle and no hydration cost. Pages are a few KB, fast on any laptop, and simple to cache |
| DB | **SQLite (better-sqlite3) in WAL mode** | Zero-ops, in-process, microsecond queries. Handles thousands of writes per second, far above B2B SaaS needs. Moves to Postgres only if multi-region writes are ever needed (the repo layer isolates SQL) |
| Validation | **zod** | Single source of truth for input shapes |
| Auth | Email and password (Node `crypto.scrypt`), DB-backed opaque sessions (HttpOnly, SameSite=Lax, Secure in production), per-session CSRF token, login rate limiting | No third-party auth bill; SSO added later for upmarket deals |
| Styling | One hand-written CSS file built on tokens from `DESIGN.md`; system font stacks | No font downloads and no CSS framework; looks deliberate, not templated |
| Tests | **Vitest** (unit and integration through `app.inject`), **Playwright** (end-to-end and accessibility smoke tests), **autocannon** (load) | Fast feedback; the CI gate blocks merges on failure |

## 3. Deployment (cheap and reliable)

```
               ┌───────────────── Fly.io / Hetzner VM ($5–7/mo) ─────────────────┐
 browser ──TLS─▶ Caddy / Fly proxy ──▶ node dist/server.js (Fastify, 1 proc)       │
               │                           │                                     │
               │                     SQLite file (WAL) on volume                 │
               │                           │ continuous replication              │
               └───────────────────────────┼─────────────────────────────────────┘
                                           ▼
                                Litestream ──▶ Cloudflare R2 / S3 (~$1/mo)
```

- **Backups:** Litestream streams WAL frames to object storage, giving point-in-time restore. Restore drills are run monthly.
- **Zero-downtime deploys:** Fly rolling deploys with a health check on `/healthz`. Migrations are forward-only and additive.
- **Observability:** Fastify's pino JSON logs go to the platform's log drain; uptime is monitored with a free tier (Better Stack or UptimeRobot); errors go to Sentry's free tier.
- **Scale path:** (1) a larger VM; SQLite on NVMe handles tens of thousands of reads per second. (2) Read replicas via LiteFS. (3) Swap the repo layer to Postgres (Neon or RDS) for multi-writer or enterprise data residency.
- **Estimated run cost:** VM about $7, backups about $1, domain and email about $3, for a total of roughly **$11/mo** before revenue.

## 4. Code layout

```
app/
  src/
    server.ts            # process entry: env, listen, graceful shutdown
    app.ts               # buildApp(): plugins, security headers, routes
    config.ts
    db/
      schema.sql         # tables + indexes
      db.ts              # open(), migrate(), WAL pragmas
      seed.ts            # measure library + sample catalog
    domain/              # PURE, no I/O; most heavily unit tested
      engine.ts          # match → stack → duty → surcharge → drift
      money.ts           # integer cents / basis points helpers
      csv.ts             # RFC 4180 parser + catalog import mapping
    auth/                # password hashing, sessions, csrf, rate limit
    repo/                # all SQL lives here (prepared statements)
    web/
      html.ts            # escaping tagged template, layout, components
      views/             # page renderers
      routes/            # route modules (marketing, auth, app, public)
    static/              # app.css, app.js, favicon.svg
  tests/{unit,integration}/
  e2e/                   # Playwright specs
  scripts/stress.mjs     # autocannon load test
```

## 5. Data model

```
orgs(id, name, pass_through_bp, rounding_cents, drift_threshold_bp, created_at)
users(id, org_id→orgs, email UNIQUE, name, password_hash, role, created_at)
sessions(id_hash PK, user_id→users, csrf, expires_at, created_at)
measures(id, org_id→orgs, code, name, authority, rate_bp, hts_prefixes, origins,
         excluded_by, effective_from, effective_to, refundable, source_url, notes)
products(id, org_id→orgs, sku, description, hts, origin, unit_value_cents,
         unit_price_cents, annual_units, created_at, updated_at, UNIQUE(org_id, sku))
schedules(id, org_id, version, status, effective_date, pass_through_bp, note,
          public_token UNIQUE, created_by, created_at, published_at)
schedule_lines(schedule_id, product_id, sku, description, hts, origin,
               unit_value_cents, unit_price_cents, duty_cents, surcharge_cents, basis_json)
audit_log(id, org_id, user_id, action, detail, created_at)
```

Money is always stored as **integer cents**, and rates as **integer basis points** (1% = 100 bp), so there is no floating-point drift. Every query is scoped by `org_id`; tenant isolation is enforced in the repo layer and covered by integration tests.

## 6. Duty engine rules

1. **Match:** a measure applies when its window covers the date (`effective_from ≤ d ≤ effective_to`, where an open end means indefinite), the origin matches (`*` or a listed ISO code), and the HTS matches one of its prefixes (empty means all), ignoring dots.
2. **Stack:** a measure listing `excluded_by` authorities (for example, Section 301 forced-labor tariffs are excluded by Section 232) is dropped if any other matched measure has that authority.
3. **Duty per unit:** each measure is rounded separately, `round(value_cents × rate_bp / 10 000)`, and the results are summed. The result only covers **additional tariff measures**, which is the amount a surcharge is meant to recover; MFN base duty stays in the base price.
4. **Surcharge:** `duty × pass_through_bp / 10 000`, rounded up to the org's rounding increment.
5. **Drift:** `delta = live_surcharge − justified_surcharge_today`. A positive delta means over-collection and a negative one means under-recovery. A line is flagged when `|delta| / unit_price ≥ threshold`. Annual impact is `delta × annual_units`.

## 7. Security

- CSP `default-src 'self'` with no inline scripts; `frame-ancestors 'none'`; `X-Content-Type-Options`; `Referrer-Policy: same-origin`.
- Passwords are hashed with scrypt (N=16384, r=8, p=1, 16-byte salt) and compared with `timingSafeEqual`.
- Sessions are 32-byte random tokens; only their SHA-256 hash is stored, and they expire after 14 days.
- A CSRF synchronizer token is required on every state-changing POST.
- Public notice tokens are 24 random bytes (base64url). Notice pages are served with `noindex`.
- The CSV import is size-capped (2 MB) and row-capped (25k); every field is validated.

## 8. Test strategy (CI gate)

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | Engine matching, stacking, date windows, rounding, drift, CSV parsing, HTML escaping, money formatting |
| Integration | Vitest + `app.inject` | Auth flows, CSRF rejection, tenant isolation, product CRUD, CSV import errors, schedule lifecycle, public notice, drift after a measure change |
| End to end | Playwright | Signup, sample data, publishing a schedule, opening the notice; keyboard focus visibility; every form control labelled |
| Load | autocannon | Dashboard and notice pages with a 5,000-SKU catalog |
