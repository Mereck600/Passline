/** Combines repo data with the pure engine: catalog evaluation, drift, dashboard metrics. */
import type { Repo, Org, Product, ScheduleLine, Schedule } from '../repo/repo.js';
import { computeLine, drift, upcomingChanges, type Drift, type LineResult, type Measure, type Policy } from '../domain/engine.js';

export interface EvaluatedProduct {
  product: Product;
  now: LineResult;
  live: ScheduleLine | null;
  drift: Drift;
}

export const policyOf = (o: Org): Policy => ({
  pass_through_bp: o.pass_through_bp,
  rounding_cents: o.rounding_cents,
  drift_threshold_bp: o.drift_threshold_bp,
});

const evalCache = new Map<number, { key: string; value: ReturnType<typeof evaluateUncached> }>();

/** Memoised per org; invalidated by any write (repo generation) or a new day. */
export function evaluateCatalog(repo: Repo, org: Org, today: string) {
  const key = `${repo.generation(org.id)}|${today}`;
  const hit = evalCache.get(org.id);
  if (hit && hit.key === key && hit.value.repo === repo) return hit.value;
  const value = evaluateUncached(repo, org, today);
  evalCache.set(org.id, { key, value });
  if (evalCache.size > 500) evalCache.delete(evalCache.keys().next().value!);
  return value;
}

function evaluateUncached(repo: Repo, org: Org, today: string) {
  const products = repo.products(org.id);
  const measures = repo.measures(org.id);
  const live = repo.liveSchedule(org.id) ?? null;
  const liveLines = new Map<string, ScheduleLine>();
  if (live) for (const l of repo.lines(live.id)) liveLines.set(l.sku.toLowerCase(), l);
  const policy = policyOf(org);

  const rows: EvaluatedProduct[] = products.map((p) => {
    const now = computeLine(p, measures, today, policy);
    const l = liveLines.get(p.sku.toLowerCase()) ?? null;
    return {
      product: p,
      now,
      live: l,
      drift: drift(live ? (l?.surcharge_cents ?? 0) : null, now.surcharge_cents, p.unit_price_cents, p.annual_units, policy.drift_threshold_bp),
    };
  });
  return { rows, measures, live, policy, repo, summary: null as DashboardSummary | null };
}

export interface DashboardSummary {
  skuCount: number;
  annualDutyCents: number;
  annualRecoveryCents: number;
  recoveryRateBp: number;
  over: { count: number; annualCents: number };
  under: { count: number; annualCents: number };
  live: Schedule | null;
  upcoming: ReturnType<typeof upcomingChanges>;
  refundableCents: number;
}

export function summarize(evald: ReturnType<typeof evaluateCatalog>, today: string): DashboardSummary {
  return (evald.summary ??= summarizeUncached(evald, today));
}

function summarizeUncached(evald: ReturnType<typeof evaluateCatalog>, today: string): DashboardSummary {
  let annualDuty = 0;
  let annualRecovery = 0;
  const over = { count: 0, annualCents: 0 };
  const under = { count: 0, annualCents: 0 };
  for (const r of evald.rows) {
    annualDuty += r.now.duty_cents * r.product.annual_units;
    annualRecovery += (r.live?.surcharge_cents ?? 0) * r.product.annual_units;
    if (r.drift.status === 'over') {
      over.count++;
      over.annualCents += r.drift.annual_impact_cents;
    } else if (r.drift.status === 'under' || r.drift.status === 'unpublished') {
      under.count++;
      under.annualCents += -r.drift.annual_impact_cents;
    }
  }
  return {
    skuCount: evald.rows.length,
    annualDutyCents: annualDuty,
    annualRecoveryCents: annualRecovery,
    recoveryRateBp: annualDuty > 0 ? Math.round((annualRecovery * 10000) / annualDuty) : 0,
    over,
    under,
    live: evald.live,
    upcoming: upcomingChanges(evald.measures, today, 60),
    refundableCents: refundableExposure(evald.rows.map((r) => r.product), evald.measures),
  };
}

/**
 * Rough annualised duty paid under refundable measures (e.g. IEEPA) while they were in force,
 * used to prompt the user to check refund eligibility and pass-back obligations.
 */
export function refundableExposure(products: Product[], measures: Measure[]): number {
  let total = 0;
  for (const m of measures.filter((x) => x.refundable)) {
    const end = m.effective_to;
    if (!end) continue;
    const days = Math.max(0, (Date.parse(end) - Date.parse(m.effective_from)) / 86400000 + 1);
    const yearFrac = days / 365;
    for (const p of products) {
      const line = computeLine(p, [m], m.effective_from, { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 0 });
      total += Math.round(line.duty_cents * p.annual_units * yearFrac);
    }
  }
  return total;
}

/** Build schedule lines for all products as of `date`. */
export function buildScheduleLines(repo: Repo, org: Org, date: string, passThroughBp: number) {
  const measures = repo.measures(org.id);
  const policy = { ...policyOf(org), pass_through_bp: passThroughBp };
  return repo.products(org.id).map((p) => {
    const r = computeLine(p, measures, date, policy);
    return {
      product_id: p.id,
      sku: p.sku,
      description: p.description,
      hts: p.hts,
      origin: p.origin,
      unit_value_cents: p.unit_value_cents,
      unit_price_cents: p.unit_price_cents,
      duty_cents: r.duty_cents,
      surcharge_cents: r.surcharge_cents,
      basis_json: JSON.stringify(r.basis),
    };
  });
}

export interface LineDiff {
  sku: string;
  description: string;
  before: number | null;
  after: number;
  kind: 'new' | 'up' | 'down' | 'same';
}

export function diffLines(prev: ScheduleLine[] | null, next: ScheduleLine[]): LineDiff[] {
  const before = new Map((prev ?? []).map((l) => [l.sku.toLowerCase(), l.surcharge_cents]));
  return next.map((l) => {
    const b = before.get(l.sku.toLowerCase());
    const kind = b === undefined ? 'new' : l.surcharge_cents > b ? 'up' : l.surcharge_cents < b ? 'down' : 'same';
    return { sku: l.sku, description: l.description, before: b ?? null, after: l.surcharge_cents, kind };
  });
}
