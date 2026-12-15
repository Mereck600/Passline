/**
 * Duty and surcharge engine. Pure functions: no I/O, no clock reads.
 * Money is integer cents; rates are integer basis points (1% = 100 bp).
 */
import { ceilTo, roundHalfUp, addDays } from './money.js';

export interface Measure {
  id: number;
  code: string;
  name: string;
  authority: string;
  rate_bp: number;
  /** Comma-separated HTS prefixes (digits only, dots ignored). Empty = all. */
  hts_prefixes: string;
  /** Comma-separated ISO-3166 alpha-2 codes, or "*" for all origins. */
  origins: string;
  /** Comma-separated authorities whose presence on the same line removes this measure. */
  excluded_by: string;
  effective_from: string;
  effective_to: string | null;
  refundable: number;
  source_url: string;
}

export interface ProductInput {
  hts: string;
  origin: string;
  unit_value_cents: number;
}

export interface Policy {
  pass_through_bp: number;
  rounding_cents: number;
  drift_threshold_bp: number;
}

export interface BasisItem {
  code: string;
  name: string;
  authority: string;
  rate_bp: number;
  duty_cents: number;
  source_url: string;
  effective_from: string;
  effective_to: string | null;
}

export interface LineResult {
  duty_cents: number;
  surcharge_cents: number;
  basis: BasisItem[];
  excluded: { code: string; reason: string }[];
}

export const normHts = (hts: string) => hts.replace(/[^0-9]/g, '');

const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

interface Compiled {
  prefixes: string[];
  origins: Set<string>;
  allOrigins: boolean;
  excludedBy: string[];
  authority: string;
}
const compiled = new WeakMap<object, Compiled>();
/** Parse a measure's scope strings once per measure object (hot path: called per SKU). */
function compile(m: Partial<Pick<Measure, 'hts_prefixes' | 'origins' | 'excluded_by' | 'authority'>>): Compiled {
  let c = compiled.get(m);
  if (!c) {
    const o = list(m.origins ?? '*').map((x) => x.toUpperCase());
    c = {
      prefixes: list(m.hts_prefixes ?? '').map(normHts).filter(Boolean),
      origins: new Set(o),
      allOrigins: o.includes('*'),
      excludedBy: list(m.excluded_by ?? '').map((x) => x.toLowerCase()),
      authority: (m.authority ?? '').toLowerCase(),
    };
    compiled.set(m, c);
  }
  return c;
}

export function isActiveOn(m: Pick<Measure, 'effective_from' | 'effective_to'>, date: string): boolean {
  return m.effective_from <= date && (m.effective_to === null || date <= m.effective_to);
}

export function originMatches(m: Pick<Measure, 'origins'>, origin: string): boolean {
  const c = compile(m);
  return c.allOrigins || c.origins.has(origin.toUpperCase());
}

export function htsMatches(m: Pick<Measure, 'hts_prefixes'>, hts: string): boolean {
  const { prefixes } = compile(m);
  if (prefixes.length === 0) return true;
  const h = /^\d+$/.test(hts) ? hts : normHts(hts);
  return prefixes.some((p) => h.startsWith(p));
}

/** Measures that apply to a product on a date, after stacking exclusions. */
export function applicableMeasures(
  product: ProductInput,
  measures: Measure[],
  date: string,
): { applied: Measure[]; excluded: { code: string; reason: string }[] } {
  const matched = measures.filter(
    (m) => isActiveOn(m, date) && originMatches(m, product.origin) && htsMatches(m, product.hts),
  );
  const authorities = new Set(matched.map((m) => compile(m).authority));
  const applied: Measure[] = [];
  const excluded: { code: string; reason: string }[] = [];
  for (const m of matched) {
    const c = compile(m);
    const blocker = c.excludedBy.find((a) => a !== c.authority && authorities.has(a));
    if (blocker) {
      const name = list(m.excluded_by).find((a) => a.toLowerCase() === blocker) ?? blocker;
      excluded.push({ code: m.code, reason: `Not stacked with ${name}` });
    } else applied.push(m);
  }
  applied.sort((a, b) => b.rate_bp - a.rate_bp || a.code.localeCompare(b.code));
  return { applied, excluded };
}

export function dutyFor(unitValueCents: number, rateBp: number): number {
  return roundHalfUp((unitValueCents * rateBp) / 10000);
}

export function surchargeFor(dutyCents: number, policy: Pick<Policy, 'pass_through_bp' | 'rounding_cents'>): number {
  if (dutyCents <= 0) return 0;
  const raw = (dutyCents * policy.pass_through_bp) / 10000;
  return ceilTo(Math.round(raw * 1000) / 1000, Math.max(1, policy.rounding_cents));
}

export function computeLine(product: ProductInput, measures: Measure[], date: string, policy: Policy): LineResult {
  const { applied, excluded } = applicableMeasures(product, measures, date);
  const basis: BasisItem[] = applied.map((m) => ({
    code: m.code,
    name: m.name,
    authority: m.authority,
    rate_bp: m.rate_bp,
    duty_cents: dutyFor(product.unit_value_cents, m.rate_bp),
    source_url: m.source_url,
    effective_from: m.effective_from,
    effective_to: m.effective_to,
  }));
  const duty_cents = basis.reduce((s, b) => s + b.duty_cents, 0);
  return { duty_cents, surcharge_cents: surchargeFor(duty_cents, policy), basis, excluded };
}

export type DriftStatus = 'over' | 'under' | 'ok' | 'unpublished';

export interface Drift {
  status: DriftStatus;
  live_cents: number | null;
  justified_cents: number;
  delta_cents: number;
  annual_impact_cents: number;
}

/**
 * Compare a live (published) surcharge against what today's measures justify.
 * `over`  = charging more than justified (unwind / over-collection risk).
 * `under` = charging less than justified (margin leak).
 */
export function drift(
  live: number | null,
  justified: number,
  unitPriceCents: number,
  annualUnits: number,
  thresholdBp: number,
): Drift {
  if (live === null) {
    return {
      status: justified > 0 ? 'unpublished' : 'ok',
      live_cents: null,
      justified_cents: justified,
      delta_cents: -justified,
      annual_impact_cents: -justified * annualUnits,
    };
  }
  const delta = live - justified;
  const base = Math.max(1, unitPriceCents);
  const material = delta !== 0 && (Math.abs(delta) * 10000) / base >= thresholdBp;
  return {
    status: material ? (delta > 0 ? 'over' : 'under') : 'ok',
    live_cents: live,
    justified_cents: justified,
    delta_cents: delta,
    annual_impact_cents: delta * annualUnits,
  };
}

export interface UpcomingChange {
  measure: Measure;
  kind: 'starts' | 'expires';
  date: string;
}

/** Measures that start or expire within `days` after `today` (inclusive). */
export function upcomingChanges(measures: Measure[], today: string, days: number): UpcomingChange[] {
  const horizon = addDays(today, days);
  const out: UpcomingChange[] = [];
  for (const m of measures) {
    if (m.effective_from > today && m.effective_from <= horizon) out.push({ measure: m, kind: 'starts', date: m.effective_from });
    if (m.effective_to && m.effective_to >= today && m.effective_to <= horizon)
      out.push({ measure: m, kind: 'expires', date: m.effective_to });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
