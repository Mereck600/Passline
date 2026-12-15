# 01: Market research and selection

_Prepared 2026-12-15. Sources are listed at the end. Market sizes from paid research firms vary widely, so treat them as directional._

## Method

I scanned 2026 publications from the major consulting firms and adjacent research bodies (McKinsey, Bain, Deloitte, KPMG, EY, Oliver Wyman, IEA, NFIB, NAW/MDM, Thomson Reuters). For each, I looked for markets being disrupted right now, where a small software team could make a dent.

Each candidate is scored 1–5 on four criteria (5 = best for us):

| Criterion | What a 5 means |
|---|---|
| **Cost of entry** | Cheap to enter: public data, no certifications, no hardware, short sales cycle |
| **Growth potential** | Fast-growing demand, with a forcing event |
| **Competition** | Few credible competitors in the segment we would target |
| **Ability to make an impact** | A small team can ship something that visibly changes outcomes (dollars saved, hours removed) |

Weights: Growth 30%, Impact 25%, Competition 25%, Cost of entry 20%.

## Candidate markets

### A. Trade compliance and tariff management for small and mid-size US importers and distributors
- **Disruption:** The Supreme Court struck down the IEEPA tariffs on 2026-02-20. A 10% Section 122 "bridge" tariff ran from 2026-02-24 until it expired on 2026-07-24. Section 301 forced-labor tariffs then replaced it, and a 16-country Section 301 excess-capacity case and Section 338 tariffs on Canada are still pending. One vendor counted 6+ tariff policy changes in Q1 2026 alone.
- **Pain:** About 236,000 small-business importers paid roughly $306k more in tariffs each over 12 months (Center for American Progress). 78% of firms report higher COGS (KPMG Tariff 3.0 survey). About $166B in IEEPA duties is being refunded through CBP's CAPE process, and small firms are often not the importer of record.
- **Pricing lag:** MDM research, "Your costs changed in 3 places during 2Q26. Your pricing changed once." Only 5% of distributors show a tariff surcharge on the invoice; 31% fold the tariff into landed cost (DSG survey of 128 distributors).
- **Tooling gap:** Thomson Reuters ONESOURCE, Descartes, E2open, PROS, Pricefx and Zilliant serve the enterprise. SMBs use spreadsheets ("for distributors without dedicated software… make pricing decisions manually", MDM).
- **Data cost:** The HTS is free as JSON and a REST API from USITC. CBP CSMS notices and Federal Register notices are free.

### B. Healthcare administration and prior authorization AI for independent practices
- McKinsey and Oliver Wyman: administrative spend could exceed $2T by 2035, and prior auth is still largely manual. New CMS rules took effect in 2026.
- PHTI (April 2026): AI lowers cost per organization, but AI-to-AI exchanges inflate volume, with no system-level savings so far.
- Entry is costly: HIPAA, BAAs, payer integrations, long sales cycles. The space is crowded with funded players (Cohere Health, Infinitus, Availity and EHR vendors).

### C. AI governance and EU AI Act compliance for SMBs
- Mordor: about 30% CAGR in services. Only 12% of EU organizations using AI have dedicated tools (Gartner, via a vendor).
- The Digital Omnibus (Reg. 2026/1744) moved standalone high-risk obligations to **2027-12-02**, which delays the forcing event.
- Competition is growing fast (OneTrust, Credo AI, Holistic AI, Saidot, and Vanta and Drata adding modules). Selling to EU buyers is harder from the US.

### D. Home services and skilled trades software
- 53% of contractors cite the labor shortage (ServiceTitan 2026). McKinsey says the right tools add 5%+ margin.
- The market is saturated: ServiceTitan, Jobber, Housecall Pro, FieldEdge and dozens of AI add-ons.

### E. Residential electrification and heat-pump installer tools
- IEA Heat Pump Monitor 2026: sales "stabilised" after a 2023–24 slowdown, and installer shortages are a recurring constraint. US policy support is shifting.
- Demand is uneven and policy-dependent. The niche is small and adjacent to the crowded D.

## Scoring

| Market | Cost of entry (20%) | Growth (30%) | Competition (25%) | Impact (25%) | **Weighted** |
|---|---|---|---|---|---|
| **A. SMB tariff / trade compliance** | 5 | 5 | 4 | 5 | **4.75** |
| B. Healthcare admin / prior auth | 1 | 4 | 2 | 4 | 2.90 |
| C. AI governance (EU AI Act) for SMBs | 4 | 4 | 2 | 3 | 3.25 |
| D. Home services / trades | 4 | 3 | 1 | 3 | 2.70 |
| E. Electrification installer tools | 4 | 2 | 3 | 3 | 2.85 |

How the scores were reached:
- **A:** Public data, no certifications, US-only, and buyers feel the pain monthly, so growth comes with a recurring forcing event: every tariff change. Competition is strong in the enterprise and in Shopify DTC apps, but thin for **B2B SMB distributors and importers**, which is why it scores 4 rather than 5.
- **B:** The impact is real, but HIPAA, payer integration and incumbents make entry slow and costly.
- **C:** The deadline moved to Dec 2027, and both GRC incumbents and funded startups are crowding in.
- **D:** A red ocean.
- **E:** Demand is too policy-dependent and the niche is too small.

## Decision: Market A, tariff and trade compliance for SMB importers and distributors

Within A, the most underserved segment is **B2B wholesale distributors and small importers that resell to business customers**. They must decide *how much tariff cost to pass on, prove it to customers, and unwind it when rates change*. Enterprise pricing suites are too expensive for them, and the DTC Shopify apps don't fit B2B invoicing.

## Sources
- McKinsey, [Business value and disruption from AI](https://www.mckinsey.com/mgi/our-research/business-value-and-disruption-from-ai); [State of AI 2026](https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai); [Future of US healthcare](https://www.mckinsey.com/industries/healthcare/our-insights/future-of-us-healthcare-gathering-storm-2-point-0-or-a-golden-age); [Navigating an ever-evolving trade environment](https://www.mckinsey.com/industries/industrials/our-insights/distribution-blog/navigating-an-ever-evolving-trade-environment)
- Bain, [Technology Report 2026: $100B SaaS opportunity in cross-system labor](https://www.bain.com/insights/100-billion-saas-opportunity-hiding-in-cross-system-labor/)
- Deloitte, [Software industry outlook](https://www.deloitte.com/us/en/insights/industry/technology/technology-media-telecom-outlooks/software-industry-outlook.html); [TMT Predictions 2026](https://www.deloitte.com/global/en/insights/industry/technology/technology-media-and-telecom-predictions/2026.html)
- KPMG, [Tariff survey one year later](https://kpmg.com/kpmg-us/content/dam/kpmg/pdf/2026/tariff-survey-one-year-later.pdf); [Global trade outlook 2026](https://kpmg.com/us/en/articles/2026/global-trade-outlook-2026.html); [CBP automated tool for IEEPA refunds](https://kpmg.com/us/en/taxnewsflash/news/2026/04/us-cbp-automated-tool-ieepa-duty-refunds.html)
- EY, [Global trade insights](https://www.ey.com/en_sg/insights/global-trade)
- Thomson Reuters, [2026 Global Trade Report](https://www.thomsonreuters.com/en-us/posts/wp-content/uploads/sites/20/2025/11/2026-Global-Trade-Report.pdf)
- Oliver Wyman, [Administrative costs are too high](https://www.oliverwyman.com/our-expertise/insights/2025/jan/how-to-reduce-administrative-costs-healthcare.html); PHTI via [Fierce Healthcare](https://fiercehealthcare.com/ai-and-machine-learning/ai-speeding-prior-authorizations-while-driving-higher-costs-health-systems)
- Center for American Progress, [Tariffs cost small-business importers $306,000 on average](https://www.americanprogress.org/article/in-the-first-year-president-trumps-tariffs-have-cost-small-business-importers-306000-on-average/); NFIB, [2026 Tariff and Trade Policy Report](https://www.nfib.com/wp-content/uploads/2026/04/2026-NFIB-Tariff-and-Trade-Policy-Report.pdf)
- Norton Rose Fulbright, [Supreme Court overturns IEEPA tariffs](https://www.nortonrosefulbright.com/en-us/knowledge/publications/20f2de87/potential-refunds-us-supreme-court-overturns-ieepa-tariffs); Bloomberg Law, [$170B refund fight](https://news.bloomberglaw.com/us-law-week/tariff-ruling-kicks-off-messy-fight-over-170-billion-in-refunds); Flexport, [CAPE for IEEPA refunds](https://flexport.com/blog/cbp-launches-cape-for-ieepa-tariff-refunds/)
- Kroll, [A tale of tariff substitution](https://www.kroll.com/en/publications/a-tale-of-tariff-substitution); TT News, [Section 122 tariffs expire July 24](https://www.ttnews.com/articles/trump-tariffs-expire-july-24); S&P Global, [Temporary tariffs, enduring leverage](https://www.spglobal.com/market-intelligence/en/news-insights/research/2026/07/picture-this-us-trade-policy-shifting-temporary-tariffs-enduring-leverage)
- MDM, [Your costs changed in 3 places during 2Q26. Your pricing changed once.](https://www.mdm.com/article/featured/featured-main/research-your-costs-changed-in-3-places-during-2q26-your-pricing-changed-once/); [The tariff pricing hangover distributors must fix before 2027](https://www.mdm.com/?p=437053); [NAW/MDM research](https://www.mdm.com/news/research/economic-trends/new-naw-mdm-research-shows-tariffs-growing-impact-on-supply-chain/); DSG survey via [Distributors say tariffs are pushing costs](https://www.supplychain247.com/article/tariffs-increase-distributors-naw-mdm-survey/erp); Proton via [Industrial Distribution](https://www.inddist.com/operations/news/22942657/more-than-40-of-distributors-continue-to-wait-and-see-on-tariffs-survey-shows)
- Mordor Intelligence, [EU AI Act compliance software market](https://www.mordorintelligence.com/industry-reports/eu-ai-act-compliance-software-market); European Parliament, [Digital Omnibus on AI](https://www.europarl.europa.eu/legislative-train/package-digital-package/file-digital-omnibus-on-ai)
- ServiceTitan, [State of the Trades 2026](https://www.servicetitan.com/toolbox/state-of-the-trades/trends/skilled-labor-data-in-2026); CompanyCam, [McKinsey home services takeaways](https://companycam.com/resources/blog/4-takeaways-from-mckinseys-us-home-services-report)
- IEA, [Heat Pump Monitor 2026](https://www.iea.org/reports/heat-pump-monitor-2026)
- USITC, [HTS data on data.gov](https://catalog-beta.data.gov/dataset/harmonized-tariff-schedule-of-the-united-states-2025)
