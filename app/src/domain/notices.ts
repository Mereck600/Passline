/**
 * Federal Register notice analysis: relevance to tariff surcharges, and which countries and
 * HTS codes a notice mentions so it can be matched to a workspace's catalog. Pure functions.
 */

export const NOTICE_ANALYSIS_VERSION = '1';
/** Notices scoring below this are hidden by default. */
export const RELEVANT_SCORE = 3;

export interface NoticeAnalysis {
  score: number;
  relevant: boolean;
  /** Short labels such as "Section 301". */
  topics: string[];
  /** ISO 3166 alpha-2 codes. */
  countries: string[];
  /** HTS digits (4 to 10), excluding chapter 99 tariff lines. */
  hts: string[];
}

const SIGNALS: [RegExp, number, string?][] = [
  [/\bsection\s*301\b/i, 3, 'Section 301'],
  [/\bsection\s*232\b/i, 3, 'Section 232'],
  [/\badjusting imports of\b/i, 4, 'Section 232'],
  [/\bacts,? policies,? and practices\b/i, 3, 'Section 301'],
  [/\bsection\s*122\b/i, 3, 'Section 122'],
  [/\bsection\s*201\b|\bsafeguard\b/i, 3, 'Safeguard'],
  [/\bIEEPA\b|international emergency economic powers/i, 3, 'IEEPA'],
  [/\breciprocal tariffs?\b/i, 3, 'Reciprocal tariffs'],
  [/\b9903\.\d{2}/, 3],
  [/\badditional (?:ad valorem )?(?:dut(?:y|ies)|tariffs?)\b/i, 3],
  [/\btariff (?:rates?|increases?|actions?|modifications?|adjustments?)\b/i, 2],
  [/\b(?:modif(?:y|ies|ication)|increas(?:e|es|ing)|impos(?:e|es|ing)|suspend(?:s|ing)?|terminat(?:e|es|ing)|extend(?:s|ing)?)\b[^.]{0,60}\b(?:tariffs?|duties)\b/i, 2],
  [/\bexclusions?\b/i, 1],
  [/\bantidumping|countervailing\b/i, 1, 'AD/CVD'],
  [/\bharmonized tariff schedule\b|\bHTSUS\b/i, 1],
  [/\btariff-rate quotas?\b/i, 1, 'Tariff-rate quota'],
  [/\bproclamation\b/i, 1],
  [/\btariffs?\b|\bduty\b|\bduties\b/i, 1],
];

const NOISE: RegExp[] = [
  /\binformation collection\b/i,
  /\bpaperwork reduction\b/i,
  /\blicense examination\b/i,
  /\bbroker'?s'? licen[cs]e\b/i,
  /\bsystem of records\b|\bprivacy act\b/i,
  /\b(?:advisory committee|public) meeting\b|\bsunshine act\b/i,
  /\bcustoms user fees?\b/i,
  /\bdelegation of authority\b/i,
];

const COUNTRIES: [RegExp, string][] = [
  [/\bchina\b|\bchinese\b|\bpeople'?s republic of china\b|\bPRC\b/i, 'CN'],
  [/\bviet\s?nam\b|\bvietnamese\b/i, 'VN'],
  [/\bmexico\b|\bmexican\b/i, 'MX'],
  [/\bcanada\b|\bcanadian\b/i, 'CA'],
  [/\bindia\b|\bindian\b(?! (?:tribe|nation|affairs|health))/i, 'IN'],
  [/\btaiwan\b/i, 'TW'],
  [/\bkorea\b|\bkorean\b/i, 'KR'],
  [/\bjapan\b|\bjapanese\b/i, 'JP'],
  [/\bmalaysia\b/i, 'MY'],
  [/\bcambodia\b/i, 'KH'],
  [/\bthailand\b|\bthai\b/i, 'TH'],
  [/\bindonesia\b/i, 'ID'],
  [/\bphilippines\b/i, 'PH'],
  [/\bbangladesh\b/i, 'BD'],
  [/\bpakistan\b/i, 'PK'],
  [/\bsri lanka\b/i, 'LK'],
  [/\bbrazil\b/i, 'BR'],
  [/\bargentina\b/i, 'AR'],
  [/\bchile\b/i, 'CL'],
  [/\bperu\b/i, 'PE'],
  [/\bcolombia\b/i, 'CO'],
  [/\bcosta rica\b/i, 'CR'],
  [/\bdominican republic\b/i, 'DO'],
  [/\bel salvador\b/i, 'SV'],
  [/\bguatemala\b/i, 'GT'],
  [/\bhonduras\b/i, 'HN'],
  [/\bnicaragua\b/i, 'NI'],
  [/\bpanama\b/i, 'PA'],
  [/\bmorocco\b/i, 'MA'],
  [/\bturkey\b(?! (?:meat|products|poultry))|\btürkiye\b|\bturkiye\b/i, 'TR'],
  [/\bunited kingdom\b|\bbritain\b/i, 'GB'],
  [/\bgermany\b/i, 'DE'],
  [/\bitaly\b/i, 'IT'],
  [/\bfrance\b/i, 'FR'],
  [/\bswitzerland\b/i, 'CH'],
  [/\baustralia\b/i, 'AU'],
  [/\brussia\b|\brussian federation\b/i, 'RU'],
  [/\bsouth africa\b/i, 'ZA'],
  [/\bisrael\b/i, 'IL'],
];

export function analyzeNotice(n: { title: string; abstract: string }): NoticeAnalysis {
  const text = `${n.title}\n${n.abstract}`;
  let score = 0;
  const topics = new Set<string>();
  for (const [re, w, topic] of SIGNALS) {
    if (re.test(text)) {
      score += w;
      if (topic) topics.add(topic);
    }
  }
  // Noise in the title is decisive; in the abstract it only weighs against.
  if (NOISE.some((re) => re.test(n.title))) score -= 6;
  else if (NOISE.some((re) => re.test(n.abstract))) score -= 2;

  const countries = COUNTRIES.filter(([re]) => re.test(text)).map(([, c]) => c);
  const hts = new Set<string>();
  for (const m of text.matchAll(/\b(\d{4})\.(\d{2})(?:\.(\d{2})(?:\.?(\d{2}))?)?\b/g)) {
    const digits = (m[1]! + m[2]! + (m[3] ?? '') + (m[4] ?? ''));
    if (!digits.startsWith('99') && Number(m[1]!.slice(0, 2)) >= 1) hts.add(digits);
  }
  for (const m of text.matchAll(/\b(?:headings?|subheadings?)\s+((?:\d{4}(?:\.\d{2})?(?:,?\s*(?:and|or)?\s*)?)+)/gi)) {
    for (const h of m[1]!.matchAll(/\d{4}(?:\.\d{2})?/g)) {
      const digits = h[0].replace('.', '');
      if (!digits.startsWith('99')) hts.add(digits);
    }
  }
  return {
    score,
    relevant: score >= RELEVANT_SCORE,
    topics: [...topics],
    countries,
    hts: [...hts].slice(0, 30),
  };
}

export interface CatalogItem {
  hts: string;
  origin: string;
}

/**
 * SKUs a notice mentions. When it names both countries and HTS codes, a SKU must match both;
 * when it names only one kind, that kind decides. A notice that names neither matches nothing:
 * it may still matter, but Passline can't tell which products.
 */
export function matchNotice(a: Pick<NoticeAnalysis, 'countries' | 'hts'>, items: CatalogItem[]): number {
  if (!a.countries.length && !a.hts.length) return 0;
  const countries = new Set(a.countries);
  let n = 0;
  for (const p of items) {
    const byCountry = !a.countries.length || countries.has(p.origin.toUpperCase());
    const byHts = !a.hts.length || a.hts.some((h) => p.hts.startsWith(h) || h.startsWith(p.hts));
    if (byCountry && byHts) n++;
  }
  return n;
}
