/**
 * Refund pass-back worksheet.
 *
 * When a measure is invalidated (e.g. IEEPA, struck down 2026-02-20) importers can recover the duty.
 * Distributors that passed it on via surcharges must decide what to credit back. This estimates, per
 * refundable measure: (a) duty paid on current volumes while it was in force, and (b) how much of the
 * published surcharges was attributable to it, for each schedule version and SKU.
 */
import type { BasisItem, Measure } from '../domain/engine.js';
import { addDays } from '../domain/money.js';

export interface HistSchedule {
  id: number;
  version: number;
  effective_date: string;
}
export interface HistLine {
  sku: string;
  description: string;
  duty_cents: number;
  surcharge_cents: number;
  basis: BasisItem[];
}
export interface Volume {
  sku: string;
  annual_units: number;
}

export interface PeriodRow {
  version: number;
  from: string;
  to: string;
  days: number;
  collected_cents: number;
}
export interface SkuRow {
  sku: string;
  description: string;
  units: number;
  collected_cents: number;
}
export interface MeasureWorksheet {
  measure: Measure;
  periods: PeriodRow[];
  skus: SkuRow[];
  collected_cents: number;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

/** Live window of each published version: its effective date until the day before the next version's. */
export function liveWindows(schedules: HistSchedule[], today: string): { s: HistSchedule; from: string; to: string }[] {
  const sorted = [...schedules].sort((a, b) => a.version - b.version);
  const out: { s: HistSchedule; from: string; to: string }[] = [];
  sorted.forEach((s, i) => {
    const next = sorted[i + 1];
    const from = s.effective_date;
    const to = next ? addDays(next.effective_date, -1) : today;
    if (to >= from) out.push({ s, from, to });
  });
  return out;
}

export function buildWorksheet(
  measure: Measure,
  schedules: HistSchedule[],
  linesBySchedule: Map<number, HistLine[]>,
  volumes: Volume[],
  today: string,
): MeasureWorksheet {
  const units = new Map(volumes.map((v) => [v.sku.toLowerCase(), v.annual_units]));
  const mFrom = measure.effective_from;
  const mTo = measure.effective_to ?? today;
  const periods: PeriodRow[] = [];
  const skuTotals = new Map<string, SkuRow>();

  for (const w of liveWindows(schedules, today)) {
    const from = w.from > mFrom ? w.from : mFrom;
    const to = w.to < mTo ? w.to : mTo;
    if (to < from) continue;
    const days = daysBetween(from, to);
    let collected = 0;
    for (const l of linesBySchedule.get(w.s.id) ?? []) {
      const b = l.basis.find((x) => x.code === measure.code);
      if (!b || l.duty_cents <= 0 || l.surcharge_cents <= 0) continue;
      const perUnit = (l.surcharge_cents * b.duty_cents) / l.duty_cents;
      const u = ((units.get(l.sku.toLowerCase()) ?? 0) * days) / 365;
      const c = Math.round(perUnit * u);
      collected += c;
      const row = skuTotals.get(l.sku) ?? { sku: l.sku, description: l.description, units: 0, collected_cents: 0 };
      row.units += u;
      row.collected_cents += c;
      skuTotals.set(l.sku, row);
    }
    periods.push({ version: w.s.version, from, to, days, collected_cents: collected });
  }
  const skus = [...skuTotals.values()]
    .map((r) => ({ ...r, units: Math.round(r.units) }))
    .sort((a, b) => b.collected_cents - a.collected_cents);
  return { measure, periods, skus, collected_cents: periods.reduce((s, p) => s + p.collected_cents, 0) };
}
