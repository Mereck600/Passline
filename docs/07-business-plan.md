# 07: Passline business plan and investor strategy

_Version 1.0, 2026-12-15. Figures marked "est." are planning assumptions to validate with design partners._

## 1. Executive summary

**Problem.** US tariffs changed at least six times in Q1 2026 alone:
- The Supreme Court struck down the IEEPA tariffs on Feb 20, 2026.
- A Section 122 "bridge" surcharge ran from Feb 24 and expired on Jul 24, 2026.
- Section 301 forced-labor tariffs replaced it.
- A Section 301 excess-capacity case and Section 338 action are still pending.

B2B distributors must pass these costs on to their customers to protect margins. Today they do it in spreadsheets or bury it in list prices. In one survey of 128 distributors, only **5%** show a tariff surcharge on the invoice. As MDM put it: *"Your costs changed in 3 places during 2Q26. Your pricing changed once."* The result is either margin leak (surcharges set too low) or over-collection after a tariff ends, which damages customer trust and creates refund exposure. The roughly **$166B IEEPA refund** process makes the second problem urgent.

**Solution.** Passline is a tariff surcharge ledger:
- It calculates a defensible per-SKU surcharge from the measures actually in force, applying effective dates and stacking rules.
- It publishes a dated customer notice that cites the legal basis and explains what changed.
- It flags drift in dollars per year the day a measure starts or expires.
- It estimates what to credit back when duties are refunded.

**Status.** The MVP is complete and tested:
- 74 automated tests, 6 browser end-to-end specs, and accessibility audits.
- It serves more than 2,000 req/s on a 5,000-SKU workspace from a single $7/mo server.

**Business model.** SaaS at $79, $249 and $599 per month, with a broker and white-label channel. Blended ARPA is about $2,400 a year (est.) and gross margin about 90%.

**Ask.** A **$900k pre-seed** on a post-money SAFE, which buys 18 months of runway. Milestone: $1M+ ARR run-rate, or 300 paying customers, with a repeatable broker channel, positioning a seed round.

## 2. Market

### Why now
| Forcing event | Date | Effect on distributors |
|---|---|---|
| Supreme Court invalidates IEEPA tariffs | 2026-02-20 | Surcharges based on IEEPA must be unwound; refund pass-back questions |
| Section 122 10% surcharge (150-day limit) | 2026-02-24 to 07-24 | Every price list had to change twice in 5 months |
| Section 301 forced-labor framework | from 2026-07-25 | New scope by origin; excluded for Section 232 goods |
| Section 301 excess-capacity case (16 countries), Section 338 action on Canada | pending | Planning under uncertainty; scenario pricing |
| CBP CAPE refund phases | 2026 | About $166B in refunds to 333k+ importers of record |

### Sizing (bottom-up)
| Layer | Count | Basis |
|---|---|---|
| US wholesale trade firms | ~337k | Census SUSB (2005: 336,736; refresh with the latest SUSB release) |
| …with 20+ employees (a real pricing function) | ~48k | 14.2% of firms (SUSB) |
| Small-business importers of record | ~236k | Center for American Progress, 2026 |
| **Beachhead (SAM):** tariff-exposed B2B distributors and importer-resellers with 20–500 employees | ~25k (est.) | About half of 20+ employee wholesalers import directly or resell exposed goods |
| **SAM value** | ~$60M ARR | 25k × $2.4k ARPA |
| **TAM:** all tariff and cost-pass-through B2B SMBs (distributors, light manufacturers, importers), plus modules | ~$400M+ ARR (est.) | ~150k firms × $2.4–3k |

The product generalizes beyond tariffs. The same ledger handles **fuel surcharges, metals-index escalators (copper, steel), and freight surcharges**: any cost index that B2B sellers pass through. That expansion roughly triples the TAM and removes dependence on tariff policy (see Risks).

### Competition
| Segment | Players | Why they don't solve this for SMB distributors |
|---|---|---|
| Enterprise pricing | PROS, Pricefx, Zilliant, Enable | Six-figure contracts and long implementations; no customer-facing basis or unwind tracking |
| ERP add-ons | Business Central tariff modules, NetSuite custom lines | Mechanical surcharge lines; no measure library, drift or notices |
| Trade compliance | Thomson Reuters ONESOURCE, Descartes, E2open, Flexport audit | Built for import entries and refunds, not downstream B2B pricing |
| DTC tariff apps | TariffShield, MarginGuard, DutyLookout | Shopify-only retail margins; no B2B invoicing or customer documentation |
| Status quo | Excel plus email | Most common, error-prone and unauditable; the real competitor |

**Moats as we grow:**
1. A curated, dated measure library with stacking rules (operational know-how).
2. Customer-facing notices, where every notice carries "Prepared with Passline", so distributors' customers see it. That creates a viral loop to other distributors those customers buy from.
3. The broker channel.
4. ERP connectors that make switching costly.

## 3. Product
- **MVP (shipped):** catalog import, a measure library with stacking, a duty engine, versioned schedules, public notices with change summaries, a drift monitor, a refund pass-back worksheet, an audit log, and CSV for ERP.
- **Next 6 months:**
  1. Email drift alerts and a weekly digest.
  2. A rate-library update service (an analyst curates CSMS and Federal Register notices weekly; customers accept updates with one click).
  3. A QuickBooks Online and NetSuite price-list sync.
  4. Per-customer pass-through tiers.
  5. Team invites and SSO.
- **6–18 months:** Business Central and Epicor Prophet 21 connectors (P21 is common in distribution), a broker multi-client console, fuel and metals index surcharges, a sourcing-country scenario planner (idea 4 in `02`), and an API.

## 4. Business model and pricing
| Plan | Price | Target | Limits |
|---|---|---|---|
| Starter | $79/mo | Small importers and 1–2 person pricing teams | 500 SKUs, 2 seats, weekly alerts |
| Growth | $249/mo | Core: 20–200 employee distributors | 5k SKUs, 10 seats, daily alerts, refund worksheet |
| Pro | $599/mo | Multi-branch distributors and brokers | 25k SKUs, unlimited seats, multi-entity, API, SSO |
| Broker partner | 20% revenue share or wholesale pricing | Customs brokers reselling to their importer clients | — |

Annual prepay gets 2 months free. Value anchor: a Growth customer with $250k of yearly tariff exposure that leaks just 5% (a $12.5k margin loss) gets a 4× return on the subscription.

**Unit economics (targets):**
- Gross margin ≥ 88%. Infrastructure is about $11/mo total at launch; the main cost of revenue is the data analyst and support.
- Blended CAC ≤ $2,500 and payback ≤ 12 months.
- Logo churn ≤ 2% a month and net revenue retention ≥ 105% (SKU growth and module expansion).

## 5. Go-to-market

**Phase 1, months 0–3: design partners.** Recruit 10 distributors in tariff-heavy verticals: fasteners and industrial MRO, electrical, plumbing and HVAC, janitorial and safety, and furniture. Offer 50% off for 12 months in exchange for weekly feedback and a case study. Find them through:
- LinkedIn outreach to VPs of pricing and purchasing.
- Regional distributor associations.
- Founder network and customs broker introductions.

**Phase 2, months 3–9: the broker channel.** Customs brokers each serve hundreds of SMB importers and are fielding tariff and refund questions they can't bill for. Give brokers a free multi-client console plus a 20% revenue share. Target 5 signed brokers.

**Phase 3, months 6–18: scalable demand.**
- **Content:** a free public "tariff change tracker" with one page per measure, effective dates and plain-English scope (an SEO magnet); a weekly "What changed in tariffs" email; and a free one-SKU surcharge calculator that converts to a trial.
- **Events and associations:** NAW, MDM events, and vertical associations such as electrical, industrial supply and sanitation-supply groups, with sponsored webinars on unwinding surcharges after refunds.
- **ERP marketplaces:** QuickBooks App Store, NetSuite SuiteApp and AppSource listings once the connectors ship.
- **Product-led loop:** customers who receive notices discover Passline through the notice footer.

**Sales motion.** Self-serve trial (30 days, no card) with a sales assist for Growth and Pro. The first sales hire comes at about $40k MRR.

## 6. Operations and team
| Role | When | Notes |
|---|---|---|
| Founder / CEO (GTM, sales, partners) | Now | Distribution or trade background strongly preferred |
| Founder / CTO | Now | Owns product and engineering; the MVP stack is deliberately simple |
| Trade data analyst (part-time, then full-time) | Month 1 | Ideally a licensed customs broker; curates the measure library weekly |
| Full-stack engineer | Month 4 | ERP connectors |
| Account executive | At about $40k MRR | |
| Customer success | At about 150 customers | |

**Legal and compliance:**
- A Delaware C-corp, with founder IP assignment.
- Terms of service with a clear "not customs or legal advice" clause, plus E&O and cyber insurance (about $3–5k a year).
- SOC 2 Type I in year 2 (about $15–25k with an automation platform), required by larger distributors.
- A trademark search on "Passline" before launch.

## 7. Financial plan (base case, est.)

| | Year 1 | Year 2 | Year 3 |
|---|---|---|---|
| Paying customers (end of year) | 120 | 600 | 1,800 |
| Blended ARPA | $2,200 | $2,600 | $3,000 |
| **Ending ARR** | **$264k** | **$1.56M** | **$5.4M** |
| Revenue recognised | ~$120k | ~$850k | ~$3.4M |
| Gross margin | 85% | 88% | 90% |
| Headcount (end of year) | 4 | 9 | 20 |
| Operating expenses | ~$700k | ~$1.6M | ~$3.6M |
| Net burn | ~$600k | ~$850k | roughly break-even exiting the year |

Scenarios:
- **Downside:** tariffs fully de-escalate in 2027. Growth halves, but the refund unwind and the fuel, freight and metals surcharge modules keep the core use case alive.
- **Upside:** the broker channel scales and 10 brokers each bring 50 clients, adding about 500 customers in year 2.

## 8. Fundraising plan

### Raise
- **$900k pre-seed on a post-money SAFE**, with a target cap of **$8–10M**. Market context: Carta reports a median seed SaaS valuation of about $12.7M outside SF and NYC, so the pre-seed sits below that.
- **Use of funds (18 months):**
  - 55% product and engineering (connectors, alerts, data service).
  - 20% the trade data analyst and library.
  - 20% go-to-market (design partners, events, content).
  - 5% legal, insurance and SOC 2 preparation.

### Milestones to hit before pitching (8–10 weeks)
1. 10 design partners onboarded, at least 3 paying.
2. One quantified case study, for example: "found $X a year of over-collection after the Section 122 expiry; credited customers proactively."
3. One customs broker LOI for the channel program.
4. A weekly tariff-change email with 500+ subscribers, as proof of distribution.

### Who to approach
- **Angels from the industry:** former distribution executives (NAW and MDM communities), customs broker owners, and ERP VAR founders. They bring customers and credibility, and should be the first $150–300k.
- **Pre-seed funds** with vertical SaaS, supply chain, fintech/pricing or "boring business software" theses. Prioritise funds that have backed distribution, logistics or compliance software.
- **Strategic angels** from trade-compliance and freight companies. Avoid strategic equity that could block later acquirers such as ERPs, brokers or trade-compliance suites.
- Use warm introductions from design partners. A customer saying "I'd pay for this" in the intro email converts far better than cold outreach.

### Pitch deck (12 slides)
1. **Title:** "Tariff surcharges your customers can check, and that unwind on time."
2. **Problem:** six or more tariff changes per quarter; 5% invoice transparency; margin leak versus over-collection.
3. **Why now:** the timeline table (IEEPA ruling, Section 122 expiry, Section 301, $166B in refunds).
4. **Product:** a 90-second demo (sample catalog, publish, Section 122 expiry flagged as $29k a year of over-collection, a corrected schedule, the customer notice with "What changed").
5. **Who buys:** VP of pricing or the CFO at a 20–500 employee distributor; the design partner logos.
6. **Market:** the bottom-up SAM and TAM, plus surcharge generalization.
7. **Competition:** the 2×2 of enterprise versus SMB and internal versus customer-facing; Passline alone sits in the SMB, customer-facing quadrant.
8. **Business model:** tiers, ARPA, gross margin, broker channel.
9. **Traction:** design partners, paying customers, broker LOI, newsletter growth.
10. **Go-to-market:** design partners, then brokers, then content, ERP marketplaces and the notice loop.
11. **Team:** why us (trade and distribution background, plus a shipped product).
12. **Ask and milestones:** $900k for 18 months, reaching $1M ARR run-rate and seed readiness.

### Data room checklist
Deck, a 3-year model (this section, as a spreadsheet), a product demo video, the architecture document (`03`), the test and load reports (`06`), design partner references, the broker LOI, cap table, incorporation documents, IP assignments, ToS and privacy policy.

### Metrics investors will ask for
MRR and its growth, logos, ARPA, logo and net revenue retention, CAC and payback by channel, activation (percentage of trials that publish a schedule within 7 days; target 40%+), the number of customers' customers viewing notices (the viral-loop proof), and dollars of drift caught per customer.

## 9. Risks and mitigations
| Risk | Likelihood | Mitigation |
|---|---|---|
| Tariffs de-escalate and the urgency fades | Medium | Refund unwinding lasts years. Section 232 duties are durable. Generalize to fuel, metals and freight surcharges in year 2 |
| Rate-data error causes a customer loss | Medium | Cited and dated sources, a human analyst with broker review, every rate editable, disclaimers, E&O insurance, an audit log |
| ERP vendors build it natively | Low–Medium | Stay ERP-neutral and multi-ERP; the customer-facing notice and drift monitoring are outside their core; partner through marketplaces |
| Flexport or a trade-compliance vendor moves downstream | Medium | Their focus is entries and freight; Passline focuses on the distributor's pricing to its customers. Brokers prefer a neutral partner |
| Long SMB sales cycles | Medium | Self-serve trial, a sample catalog, CSV-only onboarding, a 15-minute time-to-value |
| Data security concerns (costs and margins) | Low | Notices never expose cost or margin (tested); tenant isolation tests; SOC 2 roadmap |

## 10. 12-month milestone plan
| Month | Milestone |
|---|---|
| 1 | Incorporate; trademark check; deploy to production; recruit the first 5 design partners; hire a part-time trade analyst |
| 2 | 10 design partners; email alerts; first library update cycle; start the newsletter |
| 3 | First paid conversions; case study; broker LOI; **start the pre-seed raise** |
| 4–5 | Close the pre-seed; hire an engineer; QuickBooks and NetSuite sync |
| 6 | 50 paying; broker console beta with 3 brokers |
| 9 | 90 paying; per-customer tiers; SSO; marketplace listings |
| 12 | 120+ paying, about $264k ARR; SOC 2 Type I kickoff; fuel and metals surcharge beta; seed preparation |

## Sources
Market sources are listed in [01-market-research.md](01-market-research.md). Additional sources:
- Census Bureau, [Statistics of U.S. Businesses, wholesale trade (NAICS 42), 2005](https://webarchive.library.unt.edu/eot2008/20080917233023/http:/www.census.gov/epcd/susb/latest/us/US42.HTM); [2022 Economic Census, NAICS sector 42](https://www.census.gov/data/tables/2022/econ/economic-census/naics-sector-42.html)
- Carta, [Seed-stage software valuations](https://carta.com/data/seed-valuations-saas-sf-nyc/); CRV, [Average seed round size 2026](https://www.crv.com/content/average-seed-round-size)
- Bloomberg Law, [Tariff ruling kicks off a fight over $170 billion in refunds](https://news.bloomberglaw.com/us-law-week/tariff-ruling-kicks-off-messy-fight-over-170-billion-in-refunds)
