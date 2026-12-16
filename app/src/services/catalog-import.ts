/**
 * Catalog upload planning, shared by the website import and the public API.
 * A plan says, for every row, whether it creates, updates or leaves a SKU unchanged, which fields
 * change, and how justified surcharges move as a result. Applying a plan writes only real changes,
 * so `updated_at` (and the API's `updated_since` filter) reflects actual edits.
 */
import type { Repo, Org, Product } from '../repo/repo.js';
import type { CatalogRow } from '../domain/csv.js';
import { computeLine } from '../domain/engine.js';
import { policyOf } from './ledger.js';

export type ImportAction = 'create' | 'update' | 'unchanged';
export const CATALOG_FIELDS = ['description', 'hts', 'origin', 'unit_value_cents', 'unit_price_cents', 'annual_units'] as const;
export type CatalogField = (typeof CATALOG_FIELDS)[number] | 'sku';

export interface PlannedRow {
  sku: string;
  action: ImportAction;
  changed: CatalogField[];
  before: Product | null;
  after: CatalogRow;
  /** Justified surcharge per unit today, before and after (before is null for new SKUs). */
  surcharge_before_cents: number | null;
  surcharge_after_cents: number;
}

export interface ImportPlan {
  rows: PlannedRow[];
  created: number;
  updated: number;
  unchanged: number;
  impact: {
    /** Rows whose justified surcharge per unit changes, or new SKUs that carry one. */
    surcharge_changes: number;
    /** Change in justified surcharge per year at the uploaded volumes. */
    annual_justified_delta_cents: number;
  };
}

export function planImport(repo: Repo, org: Org, rows: CatalogRow[], today: string): ImportPlan {
  const measures = repo.measures(org.id);
  const policy = policyOf(org);
  const existing = new Map(repo.products(org.id).map((p) => [p.sku.toLowerCase(), p]));
  const plan: ImportPlan = { rows: [], created: 0, updated: 0, unchanged: 0, impact: { surcharge_changes: 0, annual_justified_delta_cents: 0 } };
  for (const r of rows) {
    const before = existing.get(r.sku.toLowerCase()) ?? null;
    const changed: CatalogField[] = before ? CATALOG_FIELDS.filter((f) => before[f] !== r[f]) : [];
    // A change in the SKU's capitalisation is an update too.
    if (before && before.sku !== r.sku) changed.unshift('sku');
    const action: ImportAction = !before ? 'create' : changed.length ? 'update' : 'unchanged';
    const after = computeLine(r, measures, today, policy).surcharge_cents;
    const prior = before ? (action === 'unchanged' ? after : computeLine(before, measures, today, policy).surcharge_cents) : null;
    if (action !== 'unchanged') {
      const delta = after * r.annual_units - (prior ?? 0) * (before?.annual_units ?? 0);
      plan.impact.annual_justified_delta_cents += delta;
      if (prior === null ? after > 0 : prior !== after) plan.impact.surcharge_changes++;
    }
    plan[action === 'create' ? 'created' : action === 'update' ? 'updated' : 'unchanged']++;
    plan.rows.push({ sku: r.sku, action, changed: action === 'update' ? changed : [], before, after: r, surcharge_before_cents: prior, surcharge_after_cents: after });
  }
  return plan;
}

/** Write a plan's creates and updates in one transaction. */
export function applyImport(repo: Repo, orgId: number, plan: ImportPlan): { created: number; updated: number } {
  repo.db.transaction(() => {
    for (const r of plan.rows) {
      if (r.action === 'create') repo.createProduct(orgId, r.after);
      else if (r.action === 'update') repo.updateProduct(orgId, r.before!.id, r.after);
    }
  })();
  return { created: plan.created, updated: plan.updated };
}
