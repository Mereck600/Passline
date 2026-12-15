# Passline: tariff surcharge ledger for B2B distributors

Passline calculates a per-SKU tariff surcharge from the duties actually in force and publishes a dated customer notice that cites the legal basis. It flags **drift**, meaning surcharges now too high (over-collection) or too low (margin leak), the day a measure starts, ends or changes. It also estimates what to credit back when a tariff is refunded.

## Documents
| Step | Document |
|---|---|
| 1. Market research and selection | [docs/01-market-research.md](docs/01-market-research.md) |
| 2. Product ideas and competitive ranking | [docs/02-product-ideas.md](docs/02-product-ideas.md) |
| 3. Architecture and stack | [docs/03-architecture.md](docs/03-architecture.md) |
| 4. MVP | [app/](app/) and design system [app/DESIGN.md](app/DESIGN.md) |
| 5. Analysis and improvements | [docs/05-improvement-analysis.md](docs/05-improvement-analysis.md) |
| 6. Stress test and polish | [docs/06-stress-test.md](docs/06-stress-test.md) |
| 7. Business plan and investor strategy | [docs/07-business-plan.md](docs/07-business-plan.md) |
| Screenshots | [docs/screenshots/](docs/screenshots/) |

## Run it
Requires Node.js 20.17 or later (22 LTS recommended).

```bash
cd app
npm install
npx playwright install chromium   # first time only, for e2e tests
npm run dev                       # http://localhost:3000
```

Sign up, click **Load Sample Catalog**, then draft a schedule dated `2026-06-01` and publish it. The overview then shows over-collection caused by the July 24, 2026 expiry of the Section 122 surcharge.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with reload (SQLite at `app/data/passline.db`) |
| `npm test` | 74 unit and integration tests (Vitest) |
| `npm run e2e` | Playwright end-to-end, accessibility and mobile checks (writes screenshots) |
| `npm run build && npm start` | Production build and run |
| `npm run stress` | Load test against the production build with a 5,000-SKU catalog |
| `npm run bench` | Micro-benchmark of uncached catalog evaluation |
| `npm run check` | Typecheck, tests and e2e: the merge gate |

## Deploy
`fly launch --copy-config`, create the `passline_data` volume, then set `LITESTREAM_BUCKET`, `LITESTREAM_ENDPOINT`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for continuous backups. Any Docker host works the same way.

## Important
The starter tariff library is a **simplified sample** with cited sources. Rates, scopes and dates must be verified against current CBP CSMS messages or Federal Register notices before real use. Passline documents pricing decisions; it is not legal or customs-brokerage advice.
