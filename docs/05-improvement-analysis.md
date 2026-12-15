# 05: Product analysis and improvements (implemented)

After the MVP passed its tests, I reviewed it three ways: by driving it in a real browser with Playwright and reading the screenshots, by auditing it against the vercel-labs web-interface guidelines, and by asking where the product leaves money on the table for the buyer. Everything in the "Implemented" columns below is shipped and covered by tests.

## A. Software quality

| # | Finding | How it was found | Fix (implemented) |
|---|---|---|---|
| 1 | `parseCents("1.005")` returned 100, a float error that silently loses a cent | Unit test | Exact decimal parsing on the string, rounding half-up (`money.ts`) |
| 2 | Sticky table headers covered the first row and blocked clicks on the catalog and schedule tables | Playwright click timed out; trace showed `<th> intercepts pointer events` | Sticky offset applies only when the wrapper isn't a scroll container (`app.css`) |
| 3 | SKUs broke at hyphens (`FB-` / `HX-` / `0516`) | Screenshot review | `white-space: nowrap` on code cells |
| 4 | Status chips clipped at the right edge of the drift panel | Screenshot review | Shorter column headers (Δ unit, Δ year) with `<abbr>` explanations and a tighter item column |
| 5 | Notice lines repeated the authority ("Section 232 Section 232 aluminum…") | Screenshot review | The link text is the measure name only |
| 6 | Percentages rendered as "100.0%" and "50.0%" | Screenshot review | `Intl.NumberFormat` with 0–2 fraction digits |
| 7 | Mobile top bar: the sign-out button sat next to the logo | Mobile screenshot | `.who { margin-left: auto }` |
| 8 | "Under-recovering" was misleading before anything was published | Copy review | The stat becomes "Not yet recovered" when no schedule is live |
| 9 | Login ignored `?next=`, so deep links bounced to the overview | Code review | Safe `next` redirect, restricted to `/app…` and blocking `//` and external URLs; unit and integration tested |
| 10 | The product page loaded every schedule line to find one SKU | Code review | Indexed `lineBySku` query |
| 11 | **Pages over a 5,000-SKU catalog ran at ~20 req/s with p99 up to 5 s** | Load test (see 06) | Measures compiled once per request; per-org evaluation cache invalidated by a write generation counter; immutable notices cached and pre-gzipped. **Overview runs 138× faster and catalog 120× faster** |

Guideline audit, checked automatically on every page in the e2e suite:
- Every control is labelled, and every button and link has a name.
- Each page has one `h1`, sets `lang`, and has no horizontal overflow at 390 px.
- A skip link is present, and focus is visible.

Also applied:
- `tabular-nums` on all money.
- `Intl` date and number formatting.
- Ellipsis characters in placeholders and in "Working…".
- `aria-live` on flash messages.
- `aria-invalid` and `aria-describedby` on field errors.
- A `beforeunload` guard on dirty forms.
- Confirmation before destructive actions.
- Double-submit protection.
- Focus rings using `:focus-visible`.
- `prefers-reduced-motion` respected.
- No `transition: all`.
- URL-reflected filters and pagination.
- A print stylesheet for notices.
- `translate="no"` on SKUs and company names.

## B. Market value

| # | Gap | Why it matters to buyers | Improvement (implemented) |
|---|---|---|---|
| 1 | Nothing helped with the **$166B IEEPA refund** aftermath | Distributors who passed IEEPA costs on face customer demands for credits, a live 2026 problem (MDM: "a refund shouldn't automatically trigger removing a surcharge") | **Refund pass-back worksheet** (`/app/refunds`). For every refundable measure it works out which published versions were live while the measure was in force, attributes each surcharge to the measure pro-rata, and estimates collections per version and per SKU. Exports CSV. This anchors the Growth tier |
| 2 | Customer notices showed amounts but not *why they changed* | Trust is the product's core promise, and a bare new price list invites pushback | **"What changed since version N"** block on every notice: counts of items up, down, added and removed, and which measures stopped or started applying (for example, "No longer applied: Section 122… Newly applied: Section 301 forced-labor…") |
| 3 | Over-collection stayed invisible until a customer noticed | Over-collection is a legal and relationship risk; under-recovery is margin leak | The overview ranks drift by annual dollars, and the catalog filters by drift type |
| 4 | Tariff scenarios were hard to plan for | The Section 301 excess-capacity case and Section 338 action are pending | Future-dated "scenario" measures, plus a draft schedule on any date, let users price a scenario before it happens. The 60-day "Coming up" panel flags them |
| 5 | Onboarding friction | Distributors judge value in the first session | A one-click sample catalog with 36 SKUs from 10 origins, and ERP header aliases in CSV import |

## C. Deliberately deferred (roadmap)

| Item | Why deferred |
|---|---|
| Email drift alerts and digests | Needs a transactional email provider (Postmark or SES, about $15/mo); the logic already exists in `summarize()` |
| Live rate feed from CBP CSMS and the Federal Register | Starts as a human-curated library update (a weekly ops task), then is automated once 20+ customers pay |
| QuickBooks, NetSuite and Business Central connectors | Highest-value integrations; built after design partners confirm which ERP dominates |
| Per-customer pass-through (contract tiers) | Requested by larger distributors; it is a schema change (a `customer_policies` table) |
| Team invites, SSO, password reset | Requires email; SSO is part of the Pro tier |
| Multi-process scaling | Caches are per process by design. Moving the generation counter into SQLite (or Redis) is about a day of work and only needed beyond one VM |
