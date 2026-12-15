# 02: Product ideas and competitive ranking

Market: tariff and trade compliance for SMB US importers and B2B distributors (see [01-market-research.md](01-market-research.md)).

## Ideas

1. **Tariff Surcharge Ledger.** For B2B distributors. It computes a defensible per-SKU tariff surcharge from the duty stack actually in force, then publishes a versioned surcharge schedule with a customer-facing "basis" page. It watches for rate changes and measure expiries. It flags **drift**, meaning surcharges that are now too high (over-collection: customer trust and legal risk) or too low (margin leak). It also tracks refunds such as IEEPA that may need to be passed back.
2. **Entry audit and refund finder.** Upload the ACE ES-003 report to find refund-eligible IEEPA entries, stacking errors and MPF overpayments, then prepare a CAPE declaration.
3. **Shopify tariff margin monitor.** Per-SKU duty and margin alerts for DTC stores.
4. **Sourcing-country scenario planner.** Compare landed cost from China, Vietnam, Mexico and other origins, including the full duty stack and rules-of-origin warnings.
5. **AI HTS classification assistant.** Describe or photograph a product to get a 10-digit HTS code with a rationale and an audit trail.
6. **Supplier quote normalizer.** Turn messy supplier quotes (FOB, EXW, DDP, mixed currencies) into comparable landed costs.

## Competition found

| # | Idea | Competitors found | Notes |
|---|---|---|---|
| 1 | Surcharge Ledger | Enterprise pricing suites: PROS, Pricefx, Zilliant, Enable. ERP add-ons such as Willoware's Business Central tariff module and NetSuite custom lines | All are enterprise-priced or ERP-locked, with no customer-facing transparency or drift/unwind tracking. SMB distributors use spreadsheets (MDM). Only 5% put surcharges on invoices (DSG) |
| 2 | Entry audit / refunds | Flexport audit tool (free, 115+ stacking rules), Descartes batch PSC, Item IEEPA refund calculator, Avalara guides, brokers and law firms | Free strong incumbent (Flexport). The window is closing (CAPE phase 3 in Oct 2026) |
| 3 | Shopify margin monitor | TariffShield, MarginGuard, DutyLookout, DutyCalc, Cost Radar | Saturated within 6 months; $19–29/mo price ceiling |
| 4 | Sourcing scenarios | GingerControl Product Sandbox, Flexport simulator, calcmytariff, tariffstool, Cosmo Sourcing, tariffcenter.ai | Many free lead-gen tools |
| 5 | AI HTS classification | Zonos, Avalara, DutyDecoder, Quickcode.ai, Shipping Solutions, brokers | Crowded. Liability, because binding rulings come from brokers and CBP |
| 6 | Quote normalizer | Freight forwarder portals, procurement suites (no clear SMB leader) | Moderate demand; weak recurring use |

## Ranking

Each idea is scored 1–5, where 5 is best (for competition, 5 = least competition):

| Idea | Competition (less = better) | Growth potential | Cost to grow (low = better) | Novelty | Differentiation | **Total /25** |
|---|---|---|---|---|---|---|
| **1. Tariff Surcharge Ledger** | 4 | 5 | 4 | 5 | 5 | **23** |
| 6. Supplier quote normalizer | 3 | 3 | 3 | 3 | 3 | 15 |
| 4. Sourcing scenario planner | 2 | 3 | 4 | 2 | 2 | 13 |
| 2. Entry audit / refunds | 1 | 2 | 3 | 2 | 2 | 10 |
| 3. Shopify margin monitor | 1 | 3 | 4 | 1 | 1 | 10 |
| 5. AI HTS classification | 1 | 4 | 2 | 1 | 1 | 9 |

## Winner: the Tariff Surcharge Ledger (working name **Passline**)

Why it wins:
- **Recurring forcing event:** every tariff change (Section 122 to Section 301 to Section 338, plus refunds) re-opens every distributor's price list, so usage is recurring by design.
- **The distributor needs to stay trusted by its customers.** A surcharge with a published basis and an automatic unwind is easier to sell to B2B customers than an opaque price hike. MDM's "pricing hangover before 2027" is exactly this problem.
- **Cheap to build and run:** public data, no integrations needed to deliver value (CSV in, notice and CSV out), and no regulated data.
- **Expansion path:** ERP connectors (QuickBooks, NetSuite, Business Central), a broker channel, refund pass-back, and later ideas 4 and 6 as modules.

_"Passline" is a working name. Run a trademark and domain search before launch._
