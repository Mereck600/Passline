/**
 * Starter measure library and sample catalog.
 * The library is a SAMPLE for demonstration: rates and scopes are simplified and
 * must be verified against CBP CSMS messages / Federal Register notices before use.
 */
import type { DB } from './db.js';

const CBP_REMEDIES = 'https://www.cbp.gov/trade/programs-administration/trade-remedies';
const USTR_301 = 'https://ustr.gov/issue-areas/enforcement/section-301-investigations';
const CBP_232 = 'https://www.cbp.gov/trade/programs-administration/entry-summary/232-tariffs-aluminum-and-steel';

export interface SeedMeasure {
  code: string;
  name: string;
  authority: string;
  rate_bp: number;
  hts_prefixes: string;
  origins: string;
  excluded_by: string;
  effective_from: string;
  effective_to: string | null;
  refundable: number;
  source_url: string;
  notes: string;
}

export const MEASURE_LIBRARY: SeedMeasure[] = [
  {
    code: 'S301-CN-L1-3', name: 'Section 301 China, Lists 1–3', authority: 'Section 301', rate_bp: 2500,
    hts_prefixes: '8471,8473,8504,8536,8544,7318,9403,3926,8481', origins: 'CN', excluded_by: '',
    effective_from: '2018-07-06', effective_to: null, refundable: 0, source_url: USTR_301,
    notes: 'Scope simplified to common heading prefixes in the sample library.',
  },
  {
    code: 'S301-CN-L4A', name: 'Section 301 China, List 4A', authority: 'Section 301', rate_bp: 750,
    hts_prefixes: '6110,6203,6402,9503,4202,8516', origins: 'CN', excluded_by: '',
    effective_from: '2020-02-14', effective_to: null, refundable: 0, source_url: USTR_301, notes: '',
  },
  {
    code: 'S232-STEEL', name: 'Section 232 steel derivatives', authority: 'Section 232', rate_bp: 5000,
    hts_prefixes: '7306,7308,7318,7326', origins: '*', excluded_by: '',
    effective_from: '2025-06-04', effective_to: null, refundable: 0, source_url: CBP_232,
    notes: 'Duty applies to steel content value; sample assumes full customs value.',
  },
  {
    code: 'S232-ALU', name: 'Section 232 aluminum derivatives', authority: 'Section 232', rate_bp: 5000,
    hts_prefixes: '7604,7610,7616', origins: '*', excluded_by: '',
    effective_from: '2025-06-04', effective_to: null, refundable: 0, source_url: CBP_232, notes: '',
  },
  {
    code: 'IEEPA-CN', name: 'IEEPA China tariff', authority: 'IEEPA', rate_bp: 1000,
    hts_prefixes: '', origins: 'CN', excluded_by: '',
    effective_from: '2025-03-04', effective_to: '2026-02-20', refundable: 1, source_url: CBP_REMEDIES,
    notes: 'Invalidated by the Supreme Court on 2026-02-20; duties refundable via CBP CAPE.',
  },
  {
    code: 'IEEPA-RECIP', name: 'IEEPA reciprocal baseline', authority: 'IEEPA', rate_bp: 1000,
    hts_prefixes: '', origins: '*', excluded_by: 'Section 232',
    effective_from: '2025-04-05', effective_to: '2026-02-20', refundable: 1, source_url: CBP_REMEDIES,
    notes: 'Invalidated by the Supreme Court on 2026-02-20; duties refundable via CBP CAPE.',
  },
  {
    code: 'S122-GLOBAL', name: 'Section 122 balance-of-payments surcharge', authority: 'Section 122', rate_bp: 1000,
    hts_prefixes: '', origins: '*', excluded_by: 'Section 232',
    effective_from: '2026-02-24', effective_to: '2026-07-24', refundable: 0, source_url: CBP_REMEDIES,
    notes: 'Statutory 150-day limit; expired 2026-07-24.',
  },
  {
    code: 'S301-FL', name: 'Section 301 forced-labor framework', authority: 'Section 301 (FL)', rate_bp: 1000,
    hts_prefixes: '', origins: 'CN,VN,KH,MY', excluded_by: 'Section 232',
    effective_from: '2026-07-25', effective_to: null, refundable: 0, source_url: USTR_301,
    notes: 'SAMPLE rate and origin list. Confirm scope and rate in the USTR notice before publishing.',
  },
  {
    code: 'SCN-EXCAP', name: 'Scenario: Section 301 excess-capacity action', authority: 'Section 301 (EC)', rate_bp: 1500,
    hts_prefixes: '84,85,73', origins: 'CN,VN,MX,IN', excluded_by: 'Section 232',
    effective_from: '2027-01-15', effective_to: null, refundable: 0, source_url: USTR_301,
    notes: 'HYPOTHETICAL planning scenario. Investigation pending; date and rate are placeholders.',
  },
];

export function copyLibraryToOrg(db: DB, orgId: number): void {
  const ins = db.prepare(`INSERT INTO measures
    (org_id, code, name, authority, rate_bp, hts_prefixes, origins, excluded_by, effective_from, effective_to, refundable, source_url, notes)
    VALUES (@org_id, @code, @name, @authority, @rate_bp, @hts_prefixes, @origins, @excluded_by, @effective_from, @effective_to, @refundable, @source_url, @notes)`);
  db.transaction(() => {
    for (const m of MEASURE_LIBRARY) ins.run({ ...m, org_id: orgId });
  })();
}

/** [sku, description, hts, origin, unit value $, unit price $, annual units] */
export const SAMPLE_CATALOG: [string, string, string, string, number, number, number][] = [
  ['FB-HX-0516', 'Hex bolt, grade 8, 5/16" × 1", box of 100', '7318.15.2065', 'CN', 6.4, 18.9, 4200],
  ['FB-HX-0375', 'Hex bolt, grade 5, 3/8" × 2", box of 50', '7318.15.2065', 'TW', 5.1, 14.5, 3100],
  ['FB-AN-0250', 'Wedge anchor, zinc, 1/4" × 2-1/4", box of 100', '7318.15.5090', 'CN', 7.8, 21.0, 2600],
  ['FB-WS-0500', 'Flat washer, SAE, 1/2", box of 250', '7318.22.0000', 'IN', 4.2, 11.75, 3800],
  ['FB-NT-0438', 'Nylon insert lock nut, 7/16", box of 100', '7318.16.0085', 'CN', 3.9, 10.4, 5100],
  ['EL-CB-1214', 'THHN wire, 12 AWG, 500 ft spool', '8544.49.3080', 'MX', 48.0, 96.0, 1400],
  ['EL-CB-1012', 'MC cable, 10/2, 250 ft', '8544.49.3080', 'CN', 112.0, 219.0, 620],
  ['EL-BR-2020', 'Circuit breaker, 20A single-pole', '8536.20.0040', 'CN', 6.2, 15.9, 7300],
  ['EL-RC-1520', 'Tamper-resistant receptacle, 15A, 10-pack', '8536.69.8000', 'VN', 9.5, 24.5, 4100],
  ['EL-SW-1530', 'Smart switch, 3-way, Wi-Fi', '8536.50.9065', 'CN', 14.0, 39.0, 2200],
  ['EL-TR-0750', 'Control transformer, 75 VA', '8504.31.4035', 'CN', 21.5, 58.0, 900],
  ['EL-LT-4000', 'LED shop light, 4 ft, 4000 lm', '9405.11.4010', 'CN', 18.0, 44.0, 3300],
  ['PL-VL-0750', 'Ball valve, brass, 3/4" NPT', '8481.80.1095', 'CN', 7.4, 19.5, 5600],
  ['PL-VL-1000', 'Ball valve, stainless, 1" NPT', '8481.80.5090', 'IN', 16.8, 42.0, 1800],
  ['PL-PP-0200', 'Galvanized pipe, 2" × 10 ft', '7306.30.5055', 'KR', 38.0, 79.0, 700],
  ['PL-FT-0050', 'PEX crimp fitting kit, 50 pc', '3917.40.0095', 'US', 11.0, 27.0, 2100],
  ['ST-RK-4818', 'Steel shelving unit, 48" × 18" × 72"', '9403.20.0090', 'CN', 54.0, 129.0, 850],
  ['ST-RK-3612', 'Wire shelving unit, 36" × 12"', '9403.20.0090', 'VN', 31.0, 74.0, 1200],
  ['ST-BN-0010', 'Stackable plastic bin, 10 qt, 12-pack', '3926.90.9985', 'CN', 13.0, 34.0, 2900],
  ['ST-CB-2610', 'Rolling tool cabinet, 26", 10-drawer', '9403.20.0050', 'TW', 145.0, 329.0, 300],
  ['HT-DR-2000', 'Cordless drill kit, 20 V', '8467.21.0010', 'CN', 46.0, 119.0, 1500],
  ['HT-SW-0725', 'Circular saw, 7-1/4", 15 A', '8467.29.0080', 'MX', 52.0, 129.0, 700],
  ['HT-BT-0040', 'Lithium battery pack, 20 V 4 Ah', '8507.60.0020', 'CN', 28.0, 79.0, 2400],
  ['HT-HM-0016', 'Framing hammer, 16 oz, steel handle', '8205.20.6000', 'CN', 6.9, 19.0, 1900],
  ['HT-SK-0045', 'Socket set, 45 pc, chrome vanadium', '8204.20.0000', 'TW', 22.0, 59.0, 1100],
  ['SF-GL-0012', 'Nitrile work gloves, 12 pair', '4015.19.1010', 'MY', 9.8, 24.0, 6800],
  ['SF-VS-0100', 'Hi-vis safety vest, class 2', '6211.43.1091', 'CN', 3.1, 9.5, 5400],
  ['SF-BT-0009', 'Steel-toe work boot, size run', '6402.91.4050', 'CN', 24.0, 69.0, 900],
  ['SF-HD-0300', 'Hard hat, type I, ratchet', '6506.10.6045', 'US', 7.5, 18.0, 2000],
  ['SF-GG-0200', 'Safety glasses, anti-fog, 12-pack', '9004.90.0000', 'CN', 8.6, 23.0, 3200],
  ['AL-LD-0008', 'Aluminum step ladder, 8 ft', '7616.99.5190', 'CN', 41.0, 99.0, 650],
  ['AL-SH-0410', 'Aluminum sheet, 4 × 10 ft, .063"', '7606.12.3090', 'CA', 88.0, 169.0, 400],
  ['AL-AN-0002', 'Aluminum angle, 2" × 8 ft', '7604.29.1000', 'MX', 15.0, 34.0, 1300],
  ['JN-MP-0024', 'Commercial mop bucket, 24 qt', '3924.90.5650', 'CN', 19.0, 46.0, 800],
  ['JN-BG-0055', 'Contractor trash bags, 55 gal, 50 ct', '3923.21.0095', 'VN', 8.2, 21.0, 4400],
  ['JN-TW-0012', 'Shop towels, cotton, 12-pack', '6307.10.2005', 'PK', 4.6, 12.0, 3700],
];

export function loadSampleCatalog(db: DB, orgId: number): number {
  const ins = db.prepare(`INSERT INTO products (org_id, sku, description, hts, origin, unit_value_cents, unit_price_cents, annual_units)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING`);
  let n = 0;
  db.transaction(() => {
    for (const [sku, d, hts, o, v, p, u] of SAMPLE_CATALOG) {
      n += ins.run(orgId, sku, d, hts.replace(/\./g, ''), o, Math.round(v * 100), Math.round(p * 100), u).changes;
    }
  })();
  return n;
}
