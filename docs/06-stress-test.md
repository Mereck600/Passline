# 06: Stress test and polish results

## Setup
- **Build:** production (`npm run build`, `node dist/server.js`), a single Node 20 process, SQLite in WAL mode, logging off.
- **Machine:** the developer's Windows 11 laptop, with client and server on the same host. That understates server-only capacity, because autocannon competes for CPU.
- **Data:** one workspace with a **5,000-SKU** catalog across 10 origins and 10 HTS headings, a full measure library, and a published schedule.
- **Load:** autocannon with **50 concurrent connections**, 8 s per endpoint. Reproduce with `npm run build && npm run stress`.

## Results: before and after optimisation

| Endpoint | Before (req/s, p99) | After (req/s, p99) | Change |
|---|---|---|---|
| `GET /healthz` | 30,698 · 3 ms | 30,794 · 2 ms | — |
| `GET /` landing | 20,496 · 3 ms | 20,044 · 3 ms | — |
| `GET /app` overview (evaluates all 5k SKUs) | **23 · 2,188 ms** | **3,150 · 20 ms** | **137×** |
| `GET /app/catalog` page 1 | **19 · 5,221 ms** | **2,280 · 24 ms** | **120×** |
| `GET /app/catalog?status=drift` | 20 · 5,014 ms | 2,104 · 27 ms | 105× |
| `GET /n/:token` customer notice (5k lines, gzip) | **18 · 5,299 ms** | **1,643 · 34 ms** | **91×** |
| `GET /n/:token` (no compression, 2.3 MB page) | 18 · 5,299 ms | 207 · 327 ms | Bandwidth-bound; real browsers always send gzip |
| `GET /static/app.css` | 25,111 · 2 ms | 40,748 · 2 ms | — |
| `POST /app/catalog/:id` (write, CSRF-checked) | 8,104 · 31 ms | 9,316 · 12 ms | — |

The "non-2xx" counts on the write test are the expected `303 See Other` redirects. **Every run finished with 0 errors and 0 timeouts.**

Other measurements:
- Importing a 5,000-row CSV takes **63 ms** end to end; drafting a 5,000-line schedule takes **57 ms**.
- An uncached catalog evaluation (the worst case, right after a write) takes **16 ms at 5k SKUs** and **77 ms at 25k SKUs** (the Pro-tier ceiling). A cache hit takes about 0.1 µs (`npm run bench`).

## What changed to get there
1. **Compiled measures:** each measure's HTS prefixes, origins and stacking rules are parsed once per request instead of once per SKU (a `WeakMap` in `engine.ts`).
2. **Per-org evaluation cache:** an in-memory memo keyed by `(org write-generation, date)`. Every mutation in the repo layer bumps the generation, so caches are never stale. Integration tests cover edits, imports, measure changes and renames.
3. **Immutable-notice cache:** published schedules never change, so rendered notices are cached and pre-gzipped (bounded to 200 entries, invalidated by org generation).
4. **Indexed lookups** replaced whole-schedule scans on the SKU page.

## Capacity estimate
B2B usage is light: a 5,000-SKU distributor with 10 users makes perhaps a few hundred page views a day. At about 2,000 req/s on the heaviest authenticated page, **one $7/mo VM serves well over 1,000 customer workspaces**. The first scaling limit is memory for per-org caches, at roughly 2 MB per 5k-SKU org, which is about 1 GB for 500 active orgs. The upgrade path is in [03-architecture.md](03-architecture.md#3-deployment-cheap-and-reliable).

## Quality gates (all passing)
| Gate | Command | Result |
|---|---|---|
| Type check | `npm run typecheck` | Clean |
| Unit and integration | `npm test` | **74 tests passing** (engine, money, CSV, HTML escaping, auth, refunds, tenant isolation, CSRF, lifecycle, caching) |
| End to end and accessibility | `npm run e2e` | **6 Playwright specs passing** on desktop and mobile viewports, with automatic accessibility and overflow audits on 15+ pages |
| Load | `npm run stress` | 0 errors and 0 timeouts at 50 concurrent connections |
| CI | `.github/workflows/ci.yml` | Runs all of the above on every push and pull request |

## Production polish
- `Dockerfile` (multi-stage, non-root user, health check), `fly.toml`, Litestream continuous backup to S3 or R2 (`litestream.yml`, `deploy/start.sh`).
- Security headers: strict CSP with no inline scripts, HSTS in production, `X-Frame-Options: DENY`, `nosniff`, a permissions policy.
- Graceful shutdown on SIGTERM; hourly expired-session purge; styled 404 and 500 pages; `robots.txt` blocks `/app` and `/n/`.
