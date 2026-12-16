/** Internal rows → canonical API resources. The only place API field names are decided. */
import type { Product, Schedule, ScheduleLine, MeasureRow } from '../repo/repo.js';
import type { EvaluatedProduct } from '../services/ledger.js';
import type { BasisItem } from '../domain/engine.js';
import type { FeedUpdate } from '../domain/feed.js';
import type { UpdateImpact } from '../services/feed.js';
import type { PlannedRow, ImportPlan } from '../services/catalog-import.js';

const csv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) → ISO 8601. */
export const isoTime = (s: string | null) => (s ? `${s.replace(' ', 'T')}${s.length === 19 ? 'Z' : ''}` : null);

export function skuOut(p: Product, e: EvaluatedProduct, today: string) {
  return {
    object: 'sku' as const,
    sku: p.sku,
    description: p.description,
    hts: p.hts,
    origin: p.origin,
    unit_value_cents: p.unit_value_cents,
    unit_price_cents: p.unit_price_cents,
    annual_units: p.annual_units,
    updated_at: isoTime(p.updated_at)!,
    evaluation: {
          as_of: today,
          duty_cents: e.now.duty_cents,
          justified_surcharge_cents: e.now.surcharge_cents,
          live_surcharge_cents: e.drift.live_cents,
          drift_status: e.drift.status,
          drift_delta_cents: e.drift.delta_cents,
          annual_impact_cents: e.drift.annual_impact_cents,
          measures: e.now.basis.map((b) => ({ code: b.code, name: b.name, authority: b.authority, rate_bp: b.rate_bp, duty_cents: b.duty_cents })),
          excluded: e.now.excluded,
        },
  };
}

export function measureOut(m: MeasureRow, today: string) {
  return {
    object: 'measure' as const,
    code: m.code,
    name: m.name,
    authority: m.authority,
    rate_bp: m.rate_bp,
    hts_prefixes: csv(m.hts_prefixes),
    origins: csv(m.origins),
    not_stacked_with: csv(m.excluded_by),
    effective_from: m.effective_from,
    effective_to: m.effective_to,
    refundable: !!m.refundable,
    source_url: m.source_url,
    notes: m.notes,
    source: m.feed_code ? ('feed' as const) : ('custom' as const),
    status: m.effective_from > today ? ('scheduled' as const) : m.effective_to && m.effective_to < today ? ('ended' as const) : ('in_force' as const),
  };
}

export function scheduleOut(s: Schedule & { line_count?: number }, origin: string, lineCount?: number) {
  return {
    object: 'schedule' as const,
    version: s.version,
    status: s.status,
    effective_date: s.effective_date,
    pass_through_bp: s.pass_through_bp,
    note: s.note,
    line_count: lineCount ?? s.line_count ?? 0,
    created_at: isoTime(s.created_at)!,
    published_at: isoTime(s.published_at),
    notice_url: s.public_token && s.status !== 'draft' ? `${origin}/n/${s.public_token}` : null,
  };
}

export function lineOut(l: ScheduleLine, version: number) {
  const basis = JSON.parse(l.basis_json) as BasisItem[];
  return {
    object: 'schedule_line' as const,
    schedule_version: version,
    sku: l.sku,
    description: l.description,
    hts: l.hts,
    origin: l.origin,
    unit_value_cents: l.unit_value_cents,
    unit_price_cents: l.unit_price_cents,
    duty_cents: l.duty_cents,
    surcharge_cents: l.surcharge_cents,
    basis: basis.map((b) => ({ code: b.code, name: b.name, authority: b.authority, rate_bp: b.rate_bp, duty_cents: b.duty_cents, source_url: b.source_url })),
  };
}

export function driftOut(e: EvaluatedProduct) {
  return {
    object: 'drift_item' as const,
    sku: e.product.sku,
    description: e.product.description,
    status: e.drift.status as 'over' | 'under' | 'unpublished',
    live_surcharge_cents: e.drift.live_cents,
    justified_surcharge_cents: e.drift.justified_cents,
    delta_cents: e.drift.delta_cents,
    annual_impact_cents: e.drift.annual_impact_cents,
  };
}

export function feedUpdateOut(u: FeedUpdate, impact: UpdateImpact | undefined) {
  return {
    object: 'feed_update' as const,
    code: u.code,
    kind: u.kind,
    revision: u.revision,
    changes: u.kind === 'changed' || u.adopts ? u.changes.map((c) => ({ field: c.field, before: c.before, after: c.after })) : [],
    impact: impact ? { as_of: impact.asOf, skus: impact.skus, annual_cents: impact.annualCents } : null,
  };
}

const MAX_LISTED_CHANGES = 1000;
export function importResultOut(plan: ImportPlan, dryRun: boolean) {
  const changed = plan.rows.filter((r): r is PlannedRow & { action: 'create' | 'update' } => r.action !== 'unchanged');
  return {
    object: 'import_result' as const,
    dry_run: dryRun,
    rows: plan.rows.length,
    created: plan.created,
    updated: plan.updated,
    unchanged: plan.unchanged,
    impact: plan.impact,
    changes: changed.slice(0, MAX_LISTED_CHANGES).map((r) => ({
      sku: r.sku,
      action: r.action,
      changed_fields: r.action === 'create' ? [] : r.changed,
      justified_surcharge_before_cents: r.surcharge_before_cents,
      justified_surcharge_after_cents: r.surcharge_after_cents,
    })),
    changes_truncated: changed.length > MAX_LISTED_CHANGES,
  };
}
