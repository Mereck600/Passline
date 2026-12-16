import { html, raw, appPage, pageHead, stat, chip, field, csrfField, type Viewer, type Flash, type SafeHtml } from '../html.js';
import { fmtCents, fmtCentsWhole, fmtBp, fmtDate, fmtInt } from '../../domain/money.js';
import { isActiveOn, type Measure, type LineResult, type DriftStatus } from '../../domain/engine.js';
import type { DashboardSummary, EvaluatedProduct, LineDiff } from '../../services/ledger.js';
import type { Org, Product, Schedule, ScheduleLine, MeasureRow, FeedSync, NoticeRow, OutboxRow, ApiKey, ApiRequestLog } from '../../repo/repo.js';
import type { FeedUpdate, FeedField } from '../../domain/feed.js';
import type { UpdateImpact } from '../../services/feed.js';
import type { ImportPlan } from '../../services/catalog-import.js';
import type { CatalogRow } from '../../domain/csv.js';
import type { MeasureWorksheet } from '../../services/refunds.js';

export const fmtHts = (h: string) => h.replace(/^(\d{4})(\d{2})(\d{2})?(\d{2})?$/, (_m, a, b, c, d) => [a, b, c, d].filter(Boolean).join('.'));

const STATUS_LABEL: Record<DriftStatus, string> = {
  over: 'Over-collecting',
  under: 'Under-recovering',
  ok: 'In line',
  unpublished: 'Not on schedule',
};
export const statusChip = (s: DriftStatus) => chip(s === 'unpublished' ? 'under' : s, STATUS_LABEL[s]);

const signed = (c: number) => (c > 0 ? '+' : c < 0 ? '−' : '') + fmtCents(Math.abs(c));
const signedWhole = (c: number) => (c > 0 ? '+' : c < 0 ? '−' : '') + fmtCentsWhole(Math.abs(c));

// ── Overview ───────────────────────────────────────────────────────────
export function dashboardView(
  v: Viewer,
  sum: DashboardSummary,
  drifting: EvaluatedProduct[],
  activity: { action: string; detail: string; created_at: string; user_name: string | null }[],
  today: string,
  flash: Flash | null,
  feedPending = 0,
) {
  const feedNote = feedPending
    ? html`<div class="flash flash-info feed-banner" role="status"><span><strong>${feedPending} rate feed ${feedPending === 1 ? 'update is' : 'updates are'} waiting.</strong> A tracked measure changed. Review the effect on your catalog before accepting.</span> <a class="btn btn-sm" href="/app/feed">Review Updates</a></div>`
    : '';
  if (sum.skuCount === 0) {
    return appPage(
      v,
      '/app',
      'Overview',
      html`${pageHead('Get started', `Set up ${v.orgName}`, undefined, 'Passline needs your catalog to calculate surcharges. Explore with sample data first, or bring your own.')}
<div class="onboard">
  <form class="onboard-opt" method="post" action="/app/sample" data-submit-once>
    ${csrfField(v.csrf)}
    <h2>Explore with a sample catalog</h2>
    <p>36 SKUs from a fictional industrial supplier (fasteners, electrical, plumbing, aluminum) sourced from 10 countries. You can delete them later.</p>
    <button class="btn btn-primary" type="submit">Load Sample Catalog</button>
  </form>
  <div class="onboard-opt">
    <h2>Import your catalog</h2>
    <p>Paste or upload a CSV with SKU, HTS code, origin, unit customs value and sell price. Annual units are optional but power the dollar estimates.</p>
    <a class="btn" href="/app/catalog/import">Import CSV</a>
  </div>
</div>`,
      flash,
    );
  }

  const live = sum.live;
  const rows = drifting.map(
    (r) => html`<tr>
      <td><a class="mono" href="/app/catalog/${r.product.id}" translate="no">${r.product.sku}</a></td>
      <td class="clip">${r.product.description}</td>
      <td class="num">${r.drift.live_cents === null ? '—' : fmtCents(r.drift.live_cents)}</td>
      <td class="num">${fmtCents(r.drift.justified_cents)}</td>
      <td class="num">${signed(r.drift.delta_cents)}</td>
      <td class="num">${signedWhole(r.drift.annual_impact_cents)}</td>
      <td>${statusChip(r.drift.status)}</td>
    </tr>`,
  );

  return appPage(
    v,
    '/app',
    'Overview',
    html`${pageHead(
      `As of ${fmtDate(today)}`,
      'Overview',
      html`<a class="btn btn-primary" href="/app/schedules#new">Draft New Schedule</a>`,
    )}
${feedNote}
<section class="stats" aria-label="Key figures">
  ${stat('Annual tariff exposure', fmtCentsWhole(sum.annualDutyCents), `Additional duty across ${fmtInt(sum.skuCount)} SKUs at today’s rates`)}
  ${stat('Recovered by live schedule', fmtCentsWhole(sum.annualRecoveryCents), live ? `${fmtBp(sum.recoveryRateBp)} of exposure` : 'No schedule published yet')}
  ${stat('Over-collecting', signedWhole(sum.over.annualCents).replace('+', ''), `${fmtInt(sum.over.count)} SKUs above what current measures justify`, sum.over.count ? 'over' : undefined)}
  ${live
    ? stat('Under-recovering', fmtCentsWhole(sum.under.annualCents), `${fmtInt(sum.under.count)} SKUs below what current measures justify`, sum.under.count ? 'under' : undefined)
    : stat('Not yet recovered', fmtCentsWhole(sum.under.annualCents), `${fmtInt(sum.under.count)} SKUs carry duty with no published surcharge`, sum.under.count ? 'under' : undefined)}
</section>

<div class="grid-2">
  <section class="panel">
    <div class="panel-head">
      <h2>Drift on the live schedule</h2>
      ${live ? html`<p class="muted">Live: <a href="/app/schedules/${live.id}">version ${live.version}</a>, effective ${fmtDate(live.effective_date)}</p>` : ''}
    </div>
    ${!live
      ? html`<div class="empty"><p>Nothing is published yet, so every SKU with a duty is unrecovered. Draft a schedule to start recovering ${fmtCentsWhole(sum.annualDutyCents)} a year.</p><a class="btn btn-primary" href="/app/schedules#new">Draft First Schedule</a></div>`
      : drifting.length === 0
        ? html`<div class="empty"><p>Every surcharge on version ${live.version} matches the measures in force today. Passline checks again whenever a measure changes.</p></div>`
        : html`<div class="table-scroll"><table class="ledger">
          <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col" class="num">Live</th><th scope="col" class="num">Justified</th><th scope="col" class="num"><abbr title="Difference per unit">Δ unit</abbr></th><th scope="col" class="num"><abbr title="Difference per year at current volumes">Δ year</abbr></th><th scope="col">Status</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
          <p class="panel-foot"><a href="/app/catalog?status=drift">See all drifting SKUs</a> · <a href="/app/schedules#new">Draft a corrected schedule</a></p>`}
  </section>

  <aside class="side">
    <section class="panel">
      <h2>Coming up in 60 days</h2>
      ${sum.upcoming.length
        ? html`<ul class="timeline">${sum.upcoming.map(
            (u) => html`<li><p class="tl-date num">${fmtDate(u.date)}</p><p><a href="/app/measures/${u.measure.id}">${u.measure.name}</a> ${u.kind === 'starts' ? 'starts' : 'expires'} (${fmtBp(u.measure.rate_bp)})</p></li>`,
          )}</ul>`
        : html`<p class="muted">No tracked measures start or expire before ${fmtDate(addDaysIso(today, 60))}.</p>`}
    </section>
    ${sum.refundableCents > 0
      ? html`<section class="panel">
      <h2>Refundable duties</h2>
      <p class="stat-value num">${fmtCentsWhole(sum.refundableCents)}</p>
      <p class="muted">Estimated duties paid under measures since invalidated (such as IEEPA), at current volumes. If you passed these on, decide now what to credit back to customers. Confirm the amounts against your ACE entry data.</p>
      <p><a href="/app/refunds">Open the pass-back worksheet</a></p>
    </section>`
      : ''}
    <section class="panel">
      <h2>Recent activity</h2>
      ${activity.length
        ? html`<ul class="activity">${activity.map((a) => html`<li><span>${describeAction(a.action)}</span> <span class="muted">${a.detail}</span><br><span class="muted small">${a.user_name ?? 'System'} · ${fmtDate(a.created_at.slice(0, 10))}</span></li>`)}</ul>`
        : html`<p class="muted">No activity yet.</p>`}
    </section>
  </aside>
</div>`,
    flash,
  );
}

function addDaysIso(iso: string, n: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const ACTIONS: Record<string, string> = {
  'org.created': 'Workspace created',
  'catalog.sample': 'Sample catalog loaded',
  'catalog.import': 'Catalog imported',
  'product.created': 'SKU added',
  'product.updated': 'SKU updated',
  'product.deleted': 'SKU deleted',
  'measure.created': 'Measure added',
  'measure.updated': 'Measure updated',
  'measure.deleted': 'Measure deleted',
  'schedule.drafted': 'Schedule drafted',
  'schedule.published': 'Schedule published',
  'schedule.discarded': 'Draft discarded',
  'settings.updated': 'Settings updated',
  'feed.applied': 'Rate feed change accepted',
  'feed.added': 'Measure added from rate feed',
  'feed.removed': 'Withdrawn measure removed',
  'feed.dismissed': 'Rate feed update ignored',
  'notify.subscribed': 'Email notifications turned on',
  'notify.unsubscribed': 'Email notifications turned off',
  'api.key_created': 'API key created',
  'api.key_revoked': 'API key revoked',
};
export const describeAction = (a: string) => ACTIONS[a] ?? a;

// ── Catalog ────────────────────────────────────────────────────────────
export const PAGE_SIZE = 100;

export function catalogView(
  v: Viewer,
  rows: EvaluatedProduct[],
  total: number,
  q: { q: string; status: string; page: number },
  hasLive: boolean,
  flash: Flash | null,
) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, q.page), pages);
  const slice = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const qs = (p: number) => `?${new URLSearchParams({ ...(q.q ? { q: q.q } : {}), ...(q.status ? { status: q.status } : {}), page: String(p) })}`;
  const body = slice.map(
    (r) => html`<tr>
    <td><a class="mono" href="/app/catalog/${r.product.id}" translate="no">${r.product.sku}</a></td>
    <td class="clip">${r.product.description}</td>
    <td class="mono">${fmtHts(r.product.hts)}</td>
    <td class="mono">${r.product.origin}</td>
    <td class="num">${fmtCents(r.product.unit_value_cents)}</td>
    <td class="num">${fmtCents(r.now.duty_cents)}</td>
    <td class="num">${r.live ? fmtCents(r.live.surcharge_cents) : '—'}</td>
    <td class="num">${fmtCents(r.now.surcharge_cents)}</td>
    <td>${statusChip(r.drift.status)}</td>
  </tr>`,
  );
  return appPage(
    v,
    '/app/catalog',
    'Catalog',
    html`${pageHead(
      'Catalog',
      `${fmtInt(total)} SKUs`,
      html`<a class="btn" href="/app/catalog/import">Import CSV</a><a class="btn" href="/app/catalog/export.csv">Export CSV</a><a class="btn btn-primary" href="/app/catalog/new">Add SKU</a>`,
    )}
<form class="filters" method="get" action="/app/catalog" role="search">
  <div class="field inline">
    <label for="f-q">Search</label>
    <input id="f-q" name="q" type="search" value="${q.q}" placeholder="SKU, item, HTS or origin…" autocomplete="off" spellcheck="false">
  </div>
  <div class="field inline">
    <label for="f-status">Status</label>
    <select id="f-status" name="status">
      ${[
        ['', 'All SKUs'],
        ['drift', 'Any drift'],
        ['over', 'Over-collecting'],
        ['under', 'Under-recovering'],
        ['unpublished', 'Not on schedule'],
        ['ok', 'In line'],
        ['dutiable', 'Has additional duty'],
      ].map(([val, label]) => html`<option value="${val!}" ${q.status === val ? raw('selected') : ''}>${label!}</option>`)}
    </select>
  </div>
  <button class="btn" type="submit">Apply Filters</button>
  ${q.q || q.status ? html`<a class="linkish" href="/app/catalog">Clear</a>` : ''}
</form>
${total === 0
  ? html`<div class="empty"><p>No SKUs yet. Import a CSV or add one by hand.</p><a class="btn btn-primary" href="/app/catalog/import">Import CSV</a></div>`
  : rows.length === 0
    ? html`<div class="empty"><p>No SKUs match these filters.</p><a href="/app/catalog">Show all SKUs</a></div>`
    : html`<p class="muted small" aria-live="polite">Showing ${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt((page - 1) * PAGE_SIZE + slice.length)} of ${fmtInt(rows.length)}${hasLive ? '' : '. No schedule is live, so nothing is being recovered yet'}.</p>
<div class="table-scroll"><table class="ledger sticky">
  <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col">HTS</th><th scope="col">Origin</th><th scope="col" class="num">Unit value</th><th scope="col" class="num">Duty / unit</th><th scope="col" class="num">Live surcharge</th><th scope="col" class="num">Justified</th><th scope="col">Status</th></tr></thead>
  <tbody>${body}</tbody>
</table></div>
${pages > 1
  ? html`<nav class="pager" aria-label="Pagination">
  ${page > 1 ? html`<a class="btn btn-sm" href="${qs(page - 1)}" rel="prev">Previous</a>` : ''}
  <span class="muted">Page ${page} of ${pages}</span>
  ${page < pages ? html`<a class="btn btn-sm" href="${qs(page + 1)}" rel="next">Next</a>` : ''}
</nav>`
  : ''}`}`,
    flash,
  );
}

export type ProductForm = Record<keyof CatalogRow, string>;

export const productFormFrom = (p?: Product): ProductForm => ({
  sku: p?.sku ?? '',
  description: p?.description ?? '',
  hts: p ? fmtHts(p.hts) : '',
  origin: p?.origin ?? '',
  unit_value_cents: p ? (p.unit_value_cents / 100).toFixed(2) : '',
  unit_price_cents: p ? (p.unit_price_cents / 100).toFixed(2) : '',
  annual_units: p ? String(p.annual_units) : '',
});

function productFields(f: ProductForm, e: Record<string, string>) {
  return html`<div class="form-grid">
  ${field('SKU', 'sku', f.sku, { required: true, error: e.sku, spellcheck: false, maxlength: 64 })}
  ${field('Description', 'description', f.description, { error: e.description, maxlength: 200 })}
  ${field('HTS code', 'hts', f.hts, { required: true, error: e.hts, hint: '6–10 digits; dots optional.', spellcheck: false, inputmode: 'numeric', placeholder: '7318.15.2065' })}
  ${field('Country of origin', 'origin', f.origin, { required: true, error: e.origin, hint: 'Two-letter ISO code, such as CN or MX.', spellcheck: false, maxlength: 2 })}
  ${field('Unit customs value (USD)', 'unit_value_cents', f.unit_value_cents, { required: true, error: e.unit_value_cents, inputmode: 'decimal', hint: 'Entered value per unit, the base for ad valorem duty.' })}
  ${field('Unit sell price (USD)', 'unit_price_cents', f.unit_price_cents, { required: true, error: e.unit_price_cents, inputmode: 'decimal' })}
  ${field('Annual units', 'annual_units', f.annual_units, { error: e.annual_units, inputmode: 'numeric', hint: 'Used for yearly dollar estimates.' })}
</div>`;
}

export function productNewView(v: Viewer, f: ProductForm, e: Record<string, string>) {
  return appPage(
    v,
    '/app/catalog',
    'Add SKU',
    html`${pageHead('Catalog', 'Add a SKU')}
<form class="panel form" method="post" action="/app/catalog/new" novalidate data-submit-once data-dirty-guard>
  ${csrfField(v.csrf)}
  ${productFields(f, e)}
  <div class="form-actions"><button class="btn btn-primary" type="submit">Save SKU</button><a class="btn" href="/app/catalog">Cancel</a></div>
</form>`,
  );
}

export function productView(
  v: Viewer,
  p: Product,
  f: ProductForm,
  e: Record<string, string>,
  now: LineResult,
  live: ScheduleLine | null,
  status: DriftStatus,
  today: string,
  flash: Flash | null,
) {
  return appPage(
    v,
    '/app/catalog',
    p.sku,
    html`${pageHead('SKU', p.sku, statusChip(status), p.description || undefined)}
<div class="grid-2">
  <section class="panel">
    <h2>Duty stack on ${fmtDate(today)}</h2>
    ${now.basis.length
      ? html`<table class="ledger">
        <thead><tr><th scope="col">Measure</th><th scope="col" class="num">Rate</th><th scope="col" class="num">Duty / unit</th></tr></thead>
        <tbody>${now.basis.map(
          (b) => html`<tr><td><span class="authority">${b.authority}</span> ${b.name}<br><span class="muted small">Since ${fmtDate(b.effective_from)}${b.effective_to ? `, until ${fmtDate(b.effective_to)}` : ''} · <a href="${b.source_url}" rel="noopener">Source</a></span></td><td class="num">${fmtBp(b.rate_bp)}</td><td class="num">${fmtCents(b.duty_cents)}</td></tr>`,
        )}</tbody>
        <tfoot><tr><th scope="row">Additional duty</th><td></td><td class="num">${fmtCents(now.duty_cents)}</td></tr>
        <tr><th scope="row">Justified surcharge</th><td></td><td class="num strong">${fmtCents(now.surcharge_cents)}</td></tr>
        <tr><th scope="row">Live surcharge</th><td></td><td class="num">${live ? fmtCents(live.surcharge_cents) : '—'}</td></tr></tfoot>
      </table>`
      : html`<p class="empty">No additional tariff measures apply to HTS ${fmtHts(p.hts)} from ${p.origin} today.</p>`}
    ${now.excluded.length
      ? html`<p class="muted small">Not stacked: ${now.excluded.map((x, i) => html`${i ? ', ' : ''}${x.code} (${x.reason.toLowerCase()})`)}.</p>`
      : ''}
  </section>
  <section class="panel">
    <h2>Details</h2>
    <form class="form" method="post" action="/app/catalog/${p.id}" novalidate data-submit-once data-dirty-guard>
      ${csrfField(v.csrf)}
      ${productFields(f, e)}
      <div class="form-actions"><button class="btn btn-primary" type="submit">Save Changes</button></div>
    </form>
    <form class="danger-zone" method="post" action="/app/catalog/${p.id}/delete" data-confirm="Delete ${p.sku}? Published schedules keep their copy of this line.">
      ${csrfField(v.csrf)}
      <button class="btn btn-danger" type="submit">Delete SKU</button>
    </form>
  </section>
</div>`,
    flash,
  );
}

export function importView(
  v: Viewer,
  csvText: string,
  result: { errors: { line: number; message: string }[]; ok?: number } | null,
  flash: Flash | null,
) {
  return appPage(
    v,
    '/app/catalog',
    'Import catalog',
    html`${pageHead('Catalog', 'Import a CSV', html`<a class="btn" href="/app/catalog/template.csv" download>Download Template</a>`, 'New SKUs are added; existing SKUs (matched by SKU) are updated. Nothing is deleted.')}
${result && result.errors.length
  ? html`<div class="flash flash-error" role="alert"><p><strong>${fmtInt(result.errors.length)} ${result.errors.length === 1 ? 'row needs' : 'rows need'} fixing.</strong> Nothing was imported. Fix the rows below and import again.</p>
  <ul class="errlist">${result.errors.slice(0, 50).map((e) => html`<li>Line ${e.line}: ${e.message}</li>`)}</ul>
  ${result.errors.length > 50 ? html`<p>…and ${fmtInt(result.errors.length - 50)} more.</p>` : ''}</div>`
  : ''}
<form class="panel form" method="post" action="/app/catalog/import" data-submit-once>
  ${csrfField(v.csrf)}
  <div class="field">
    <label for="f-file">CSV file</label>
    <input id="f-file" type="file" accept=".csv,text/csv" data-csv-into="f-csv">
    <p class="hint">The file is read in your browser and placed in the box below. Up to 25,000 rows.</p>
  </div>
  <div class="field">
    <label for="f-csv">CSV contents</label>
    <textarea id="f-csv" name="csv" rows="14" spellcheck="false" autocomplete="off" class="mono" placeholder="sku,description,hts,origin,unit value,unit price,annual units…">${csvText}</textarea>
    <p class="hint">Recognised headers include sku, description, hts, origin (or country of origin), unit value (or cost), unit price (or price) and annual units.</p>
  </div>
  <div class="form-actions"><button class="btn btn-primary" type="submit" name="step" value="preview">Review Import</button><a class="btn" href="/app/catalog">Cancel</a></div>
  <p class="muted small">You’ll see what changes, and how it moves your justified surcharges, before anything is saved.</p>
</form>
<p class="muted small api-hint">Importing the same file every week? Send it to the <a href="/app/developers">Passline API</a> from your ERP instead: the same checks, the same preview with <span class="mono">dry_run</span>, no copy and paste.</p>`,
    flash,
  );
}

const FIELD_LABELS: Record<string, string> = {
  sku: 'SKU', description: 'Description', hts: 'HTS', origin: 'Origin', unit_value_cents: 'Unit value', unit_price_cents: 'Unit price', annual_units: 'Annual units',
};
function fieldText(f: string, v: unknown) {
  if (f === 'unit_value_cents' || f === 'unit_price_cents') return fmtCents(Number(v));
  if (f === 'annual_units') return fmtInt(Number(v));
  if (f === 'hts') return fmtHts(String(v));
  return String(v ?? '') || '(empty)';
}

export function importPreviewView(v: Viewer, csvText: string, plan: ImportPlan) {
  const listed = plan.rows.filter((r) => r.action !== 'unchanged');
  const nothing = listed.length === 0;
  const delta = plan.impact.annual_justified_delta_cents;
  return appPage(
    v,
    '/app/catalog',
    'Review import',
    html`${pageHead('Catalog', 'Review your import', undefined, nothing ? undefined : 'Nothing has been saved yet. Check the changes, then confirm.')}
<section class="stats" aria-label="Import summary">
  ${stat('New SKUs', fmtInt(plan.created))}
  ${stat('Updated', fmtInt(plan.updated))}
  ${stat('Unchanged', fmtInt(plan.unchanged), 'Already match your catalog')}
  ${stat('Justified surcharges', `${signedWhole(delta)}/yr`, `${fmtInt(plan.impact.surcharge_changes)} SKUs change, at the uploaded volumes`, delta > 0 ? 'under' : delta < 0 ? 'ok' : undefined)}
</section>
${nothing ? html`<div class="flash flash-info" role="status">Every SKU in this file already matches your catalog. There is nothing to import.</div>` : ''}
${listed.length
  ? html`<section class="panel"><h2>Changes</h2><div class="table-scroll"><table class="ledger">
  <thead><tr><th scope="col">SKU</th><th scope="col">Change</th><th scope="col">Fields</th><th scope="col" class="num">Justified surcharge</th></tr></thead>
  <tbody>${listed.slice(0, 200).map(
    (r) => html`<tr>
    <td class="mono">${r.sku}</td>
    <td>${r.action === 'create' ? chip('under', 'New') : chip('neutral', 'Update')}</td>
    <td class="small">${r.action === 'create'
      ? html`${fmtHts(r.after.hts)} · ${r.after.origin} · value ${fmtCents(r.after.unit_value_cents)} · price ${fmtCents(r.after.unit_price_cents)}`
      : r.changed.map((f, i) => html`${i ? html`<br>` : ''}${FIELD_LABELS[f]}: ${fieldText(f, r.before![f as keyof Product])} → <strong>${fieldText(f, r.after[f as keyof CatalogRow])}</strong>`)}</td>
    <td class="num">${r.surcharge_before_cents === null ? '' : html`${fmtCents(r.surcharge_before_cents)} → `}<strong>${fmtCents(r.surcharge_after_cents)}</strong></td>
  </tr>`,
  )}</tbody></table></div>
  ${listed.length > 200 ? html`<p class="panel-foot muted small">Showing 200 of ${fmtInt(listed.length)} changes. All of them are applied when you confirm.</p>` : ''}</section>`
  : ''}
<form class="form-actions import-confirm" method="post" action="/app/catalog/import" data-submit-once>
  ${csrfField(v.csrf)}
  <textarea name="csv" hidden aria-label="CSV being imported">${csvText}</textarea>
  ${nothing ? '' : html`<button class="btn btn-primary" type="submit" name="step" value="apply">Confirm Import</button>`}
  <button class="btn" type="submit" name="step" value="edit" formnovalidate>Back to Edit</button>
  <a class="btn" href="/app/catalog">Cancel</a>
</form>`,
  );
}

// ── Measures ───────────────────────────────────────────────────────────
function windowStatus(m: Measure, today: string) {
  if (isActiveOn(m, today)) return chip('ok', 'In force');
  if (m.effective_from > today) return chip('under', 'Scheduled');
  return chip('neutral', 'Ended');
}

export function measuresView(
  v: Viewer,
  measures: MeasureRow[],
  today: string,
  flash: Flash | null,
  feed: { source: string; lastSync: string | null; pending: number } = { source: '', lastSync: null, pending: 0 },
) {
  const rows = measures.map(
    (m) => html`<tr>
    <td><a href="/app/measures/${m.id}" class="mono">${m.code}</a></td>
    <td>${m.name}<br><span class="muted small">${m.authority}${m.refundable ? ' · refundable' : ''}</span> ${m.feed_code ? chip('neutral', 'Feed') : chip('neutral', 'Custom')}</td>
    <td class="num">${fmtBp(m.rate_bp)}</td>
    <td class="small">${m.origins === '*' ? 'All origins' : m.origins.split(',').join(', ')}<br><span class="muted">${m.hts_prefixes ? `HTS ${m.hts_prefixes.split(',').slice(0, 4).join(', ')}${m.hts_prefixes.split(',').length > 4 ? '…' : ''}` : 'All HTS'}</span></td>
    <td class="small num">${fmtDate(m.effective_from)} – ${m.effective_to ? fmtDate(m.effective_to) : 'open'}</td>
    <td>${windowStatus(m, today)}</td>
  </tr>`,
  );
  return appPage(
    v,
    '/app/measures',
    'Measures',
    html`${pageHead('Measures', 'Tariff measures', html`<a class="btn btn-primary" href="/app/measures/new">Add Measure</a>`, 'The duty engine matches every SKU against these measures by date, origin and HTS prefix, then applies the stacking rules.')}
<div class="flash flash-info" role="note"><span>Measures marked <strong>Feed</strong> come from the ${feed.source || 'rate feed'}${feed.lastSync ? `, last checked ${fmtDate(feed.lastSync.slice(0, 10))}` : ''}. ${feed.pending ? html`<a href="/app/feed">${feed.pending} ${feed.pending === 1 ? 'update is' : 'updates are'} waiting for review.</a> ` : ''}${feed.source.startsWith('Built-in') ? 'The built-in library holds simplified samples. ' : ''}Check every rate, scope and date against the current CBP CSMS message or Federal Register notice, or with your customs broker, before publishing a schedule.</span></div>
${measures.length
  ? html`<div class="table-scroll"><table class="ledger">
  <thead><tr><th scope="col">Code</th><th scope="col">Measure</th><th scope="col" class="num">Rate</th><th scope="col">Scope</th><th scope="col">Window</th><th scope="col">Status</th></tr></thead>
  <tbody>${rows}</tbody></table></div>`
  : html`<div class="empty"><p>No measures yet. Add the tariff actions that affect your products.</p></div>`}`,
    flash,
  );
}

export type MeasureForm = {
  code: string;
  name: string;
  authority: string;
  rate: string;
  hts_prefixes: string;
  origins: string;
  excluded_by: string;
  effective_from: string;
  effective_to: string;
  refundable: string;
  source_url: string;
  notes: string;
};

export const measureFormFrom = (m?: Measure & { notes: string }): MeasureForm => ({
  code: m?.code ?? '',
  name: m?.name ?? '',
  authority: m?.authority ?? '',
  rate: m ? String(m.rate_bp / 100) : '',
  hts_prefixes: m?.hts_prefixes ?? '',
  origins: m?.origins ?? '*',
  excluded_by: m?.excluded_by ?? '',
  effective_from: m?.effective_from ?? '',
  effective_to: m?.effective_to ?? '',
  refundable: m?.refundable ? '1' : '',
  source_url: m?.source_url ?? '',
  notes: m?.notes ?? '',
});

export function measureFormView(v: Viewer, id: number | null, f: MeasureForm, e: Record<string, string>, flash: Flash | null = null, feedCode: string | null = null) {
  const action = id ? `/app/measures/${id}` : '/app/measures/new';
  return appPage(
    v,
    '/app/measures',
    id ? f.name : 'Add measure',
    html`${pageHead('Measures', id ? f.name || f.code : 'Add a measure')}
${feedCode ? html`<div class="flash flash-info" role="note">This measure comes from the <a href="/app/feed">rate feed</a>. Your edits are kept: the feed won’t overwrite them, and a later change in the feed shows up as an update for you to review.</div>` : ''}
<form class="panel form" method="post" action="${action}" novalidate data-submit-once data-dirty-guard>
  ${csrfField(v.csrf)}
  <div class="form-grid">
    ${field('Code', 'code', f.code, { required: true, error: e.code, spellcheck: false, maxlength: 40, placeholder: 'S301-CN-L3', hint: 'Short unique identifier.' })}
    ${field('Name', 'name', f.name, { required: true, error: e.name, maxlength: 120 })}
    ${field('Legal authority', 'authority', f.authority, { required: true, error: e.authority, maxlength: 60, placeholder: 'Section 301', hint: 'Used for stacking rules.' })}
    ${field('Rate (%)', 'rate', f.rate, { required: true, error: e.rate, inputmode: 'decimal', placeholder: '25' })}
    ${field('HTS prefixes', 'hts_prefixes', f.hts_prefixes, { error: e.hts_prefixes, spellcheck: false, hint: 'Comma-separated, like 8471, 7318.15. Leave empty for all.' })}
    ${field('Origins', 'origins', f.origins, { required: true, error: e.origins, spellcheck: false, hint: 'Comma-separated ISO codes, or * for all.' })}
    ${field('Not stacked with', 'excluded_by', f.excluded_by, { error: e.excluded_by, hint: 'Authorities that remove this measure when present, like Section 232.' })}
    ${field('Effective from', 'effective_from', f.effective_from, { type: 'date', required: true, error: e.effective_from })}
    ${field('Effective to', 'effective_to', f.effective_to, { type: 'date', error: e.effective_to, hint: 'Leave empty if open-ended.' })}
    ${field('Source URL', 'source_url', f.source_url, { type: 'url', error: e.source_url, spellcheck: false, placeholder: 'https://…' })}
  </div>
  <div class="field check">
    <input id="f-refundable" name="refundable" type="checkbox" value="1" ${f.refundable ? raw('checked') : ''}>
    <label for="f-refundable">Duties under this measure are refundable (for example, invalidated by a court)</label>
  </div>
  <div class="field">
    <label for="f-notes">Notes</label>
    <textarea id="f-notes" name="notes" rows="3" maxlength="1000">${f.notes}</textarea>
  </div>
  <div class="form-actions"><button class="btn btn-primary" type="submit">${id ? 'Save Measure' : 'Add Measure'}</button><a class="btn" href="/app/measures">Cancel</a></div>
</form>
${id
  ? html`<form class="danger-zone" method="post" action="/app/measures/${id}/delete" data-confirm="Delete this measure? Published schedules keep the basis they were built with.">
  ${csrfField(v.csrf)}<button class="btn btn-danger" type="submit">Delete Measure</button></form>`
  : ''}`,
    flash,
  );
}

// ── Schedules ──────────────────────────────────────────────────────────
const statusTone = { draft: 'under', published: 'ok', superseded: 'neutral' } as const;

export function schedulesView(
  v: Viewer,
  org: Org,
  list: Schedule[],
  today: string,
  form: { effective_date: string; pass_through: string; note: string },
  errors: Record<string, string>,
  flash: Flash | null,
) {
  return appPage(
    v,
    '/app/schedules',
    'Schedules',
    html`${pageHead('Schedules', 'Surcharge schedules', undefined, 'A schedule freezes every SKU’s surcharge and its basis on an effective date. Publishing it supersedes the previous version and gives you a link to share with customers.')}
<div class="grid-2">
  <section class="panel">
    <h2>History</h2>
    ${list.length
      ? html`<div class="table-scroll"><table class="ledger">
      <thead><tr><th scope="col">Version</th><th scope="col">Effective</th><th scope="col" class="num">Lines</th><th scope="col">Status</th><th scope="col">Published</th></tr></thead>
      <tbody>${list.map(
        (s) => html`<tr><td><a href="/app/schedules/${s.id}">Version ${s.version}</a></td><td class="num">${fmtDate(s.effective_date)}</td><td class="num">${fmtInt(s.line_count ?? 0)}</td><td>${chip(statusTone[s.status], s.status[0]!.toUpperCase() + s.status.slice(1))}</td><td class="num">${s.published_at ? fmtDate(s.published_at.slice(0, 10)) : '—'}</td></tr>`,
      )}</tbody></table></div>`
      : html`<p class="empty">No schedules yet. Draft your first one using the form.</p>`}
  </section>
  <section class="panel" id="new">
    <h2>Draft a new schedule</h2>
    <form class="form" method="post" action="/app/schedules/draft" novalidate data-submit-once>
      ${csrfField(v.csrf)}
      ${field('Effective date', 'effective_date', form.effective_date, { type: 'date', required: true, error: errors.effective_date, hint: 'Measures in force on this date are used.' })}
      ${field('Pass-through (%)', 'pass_through', form.pass_through, { required: true, inputmode: 'decimal', error: errors.pass_through, hint: `Share of the duty you recover. Workspace default: ${fmtBp(org.pass_through_bp)}.` })}
      <div class="field">
        <label for="f-note">Note to customers</label>
        <textarea id="f-note" name="note" rows="3" maxlength="600" placeholder="Updated for the expiry of the Section 122 surcharge…">${form.note}</textarea>
        <p class="hint">Optional. Shown at the top of the customer notice.</p>
      </div>
      <div class="form-actions"><button class="btn btn-primary" type="submit">Calculate Draft</button></div>
      <p class="muted small">Drafting replaces any existing unpublished draft. Nothing changes for customers until you publish.</p>
    </form>
  </section>
</div>`,
    flash,
  );
}

export function scheduleView(
  v: Viewer,
  s: Schedule,
  lines: ScheduleLine[],
  diff: LineDiff[] | null,
  prevVersion: number | null,
  origin: string,
  flash: Flash | null,
) {
  const counts = { new: 0, up: 0, down: 0, same: 0 };
  for (const d of diff ?? []) counts[d.kind]++;
  const diffBySku = new Map((diff ?? []).map((d) => [d.sku, d]));
  const withSurcharge = lines.filter((l) => l.surcharge_cents > 0).length;
  const shareUrl = s.public_token ? `${origin}/n/${s.public_token}` : '';

  const rows = lines.map((l) => {
    const d = diffBySku.get(l.sku);
    return html`<tr>
      <td class="mono" translate="no">${l.sku}</td>
      <td class="clip">${l.description}</td>
      <td class="mono">${fmtHts(l.hts)}</td>
      <td class="mono">${l.origin}</td>
      <td class="num">${fmtCents(l.duty_cents)}</td>
      ${diff ? html`<td class="num">${d?.before === null || d?.before === undefined ? '—' : fmtCents(d.before)}</td>` : ''}
      <td class="num strong">${fmtCents(l.surcharge_cents)}</td>
      ${diff ? html`<td>${d ? changeChip(d.kind) : ''}</td>` : ''}
    </tr>`;
  });

  let actions: SafeHtml;
  if (s.status === 'draft') {
    actions = html`<form method="post" action="/app/schedules/${s.id}/delete" data-confirm="Discard this draft?">${csrfField(v.csrf)}<button class="btn" type="submit">Discard Draft</button></form>
<form method="post" action="/app/schedules/${s.id}/publish" data-confirm="Publish version ${s.version}? It becomes the live schedule${prevVersion ? ` and supersedes version ${prevVersion}` : ''}." data-submit-once>${csrfField(v.csrf)}<button class="btn btn-primary" type="submit">Publish Version ${s.version}</button></form>`;
  } else {
    actions = html`<a class="btn" href="/app/schedules/${s.id}/export.csv" download>Export CSV for ERP</a>${s.public_token ? html`<a class="btn" href="/n/${s.public_token}" target="_blank" rel="noopener">Open Customer Notice</a>` : ''}`;
  }

  return appPage(
    v,
    '/app/schedules',
    `Schedule v${s.version}`,
    html`${pageHead(
      `Schedule · ${s.status}`,
      `Version ${s.version}, effective ${fmtDate(s.effective_date)}`,
      actions,
      `Pass-through ${fmtBp(s.pass_through_bp)} · ${fmtInt(withSurcharge)} of ${fmtInt(lines.length)} SKUs carry a surcharge`,
    )}
${s.status === 'published' && shareUrl
  ? html`<section class="panel share">
  <h2>Share with customers</h2>
  <div class="share-row">
    <label class="sr-only" for="share-url">Customer notice link</label>
    <input id="share-url" class="mono" type="text" readonly value="${shareUrl}">
    <button class="btn" type="button" data-copy="share-url">Copy Link</button>
  </div>
  <p class="muted small">Anyone with this link can view the schedule. It shows surcharges and their legal basis, not your costs or margins.</p>
</section>`
  : ''}
${s.status === 'superseded' ? html`<div class="flash flash-info" role="status">This version has been superseded. Its customer link still works and shows a superseded notice.</div>` : ''}
${diff
  ? html`<section class="changes" aria-label="Changes from the live schedule">
  <p><strong>Compared with ${prevVersion ? `version ${prevVersion}` : 'nothing published'}:</strong>
  ${chip('over', `${fmtInt(counts.up)} up`)} ${chip('ok', `${fmtInt(counts.down)} down`)} ${chip('under', `${fmtInt(counts.new)} new`)} ${chip('neutral', `${fmtInt(counts.same)} unchanged`)}</p>
</section>`
  : ''}
${s.note ? html`<p class="notice-note">${s.note}</p>` : ''}
<div class="table-scroll"><table class="ledger sticky">
  <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col">HTS</th><th scope="col">Origin</th><th scope="col" class="num">Duty / unit</th>${diff ? html`<th scope="col" class="num">Current</th>` : ''}<th scope="col" class="num">${diff ? 'New' : 'Surcharge'}</th>${diff ? html`<th scope="col">Change</th>` : ''}</tr></thead>
  <tbody>${rows}</tbody>
</table></div>`,
    flash,
  );
}

const changeChip = (k: LineDiff['kind']) =>
  k === 'up' ? chip('over', 'Up') : k === 'down' ? chip('ok', 'Down') : k === 'new' ? chip('under', 'New') : chip('neutral', 'Same');

// ── Settings ───────────────────────────────────────────────────────────
export function settingsView(
  v: Viewer,
  org: Org,
  form: { name: string; pass_through: string; rounding: string; threshold: string; feed_mode: string },
  errors: Record<string, string>,
  users: { name: string; email: string; role: string }[],
  activity: { action: string; detail: string; created_at: string; user_name: string | null }[],
  flash: Flash | null,
  notify: { on: boolean; transport: string; emails: OutboxRow[] } = { on: true, transport: 'log', emails: [] },
) {
  return appPage(
    v,
    '/app/settings',
    'Settings',
    html`${pageHead('Settings', 'Workspace settings')}
<div class="grid-2">
  <section class="panel">
    <h2>Surcharge policy</h2>
    <form class="form" method="post" action="/app/settings" novalidate data-submit-once data-dirty-guard>
      ${csrfField(v.csrf)}
      ${field('Company name', 'name', form.name, { required: true, error: errors.name, autocomplete: 'organization', maxlength: 120 })}
      ${field('Default pass-through (%)', 'pass_through', form.pass_through, { required: true, inputmode: 'decimal', error: errors.pass_through, hint: '100% recovers the full additional duty. Values from 0 to 150% are accepted.' })}
      <div class="field">
        <label for="f-rounding">Round surcharges up to</label>
        <select id="f-rounding" name="rounding">
          ${[
            ['1', 'Nearest cent'],
            ['5', '5 cents'],
            ['10', '10 cents'],
            ['25', '25 cents'],
            ['100', 'Whole dollar'],
          ].map(([val, label]) => html`<option value="${val!}" ${form.rounding === val ? raw('selected') : ''}>${label!}</option>`)}
        </select>
      </div>
      ${field('Drift threshold (% of price)', 'threshold', form.threshold, { required: true, inputmode: 'decimal', error: errors.threshold, hint: 'Differences smaller than this share of the sell price are treated as in line.' })}
      <fieldset class="field radio-group ${errors.feed_mode ? 'has-error' : ''}" id="feed">
        <legend>Rate feed updates</legend>
        <label><input type="radio" name="feed_mode" value="review" ${form.feed_mode !== 'auto' ? raw('checked') : ''}> Review each update before it changes a measure</label>
        <label><input type="radio" name="feed_mode" value="auto" ${form.feed_mode === 'auto' ? raw('checked') : ''}> Apply new and changed measures automatically</label>
        <p class="hint">Withdrawn measures always wait for review, because accepting one deletes it. Every change is recorded in the activity log.</p>
        ${errors.feed_mode ? html`<p class="err">${errors.feed_mode}</p>` : ''}
      </fieldset>
      <div class="form-actions"><button class="btn btn-primary" type="submit">Save Settings</button></div>
    </form>
  </section>
  <aside class="side">
    <section class="panel" id="notifications" aria-labelledby="notify-h">
      <h2 id="notify-h">Email notifications</h2>
      <form class="form" method="post" action="/app/settings/notifications" data-submit-once>
        ${csrfField(v.csrf)}
        <label class="check"><input type="checkbox" name="notify_feed" value="1" ${notify.on ? raw('checked') : ''}> Email me when rate feed updates are waiting, or new notices mention our products</label>
        <p class="hint">Sent to ${v.email} at most once per feed check, and only when something is new.</p>
        <div class="form-actions"><button class="btn btn-sm" type="submit">Save</button></div>
      </form>
      ${notify.transport !== 'ses'
        ? html`<p class="muted small notify-note">${notify.transport === 'off' ? 'Email is turned off on this server.' : 'Email delivery isn’t connected yet: messages are recorded below but not delivered.'}</p>`
        : ''}
      <form method="post" action="/app/settings/test-email" data-submit-once>${csrfField(v.csrf)}<button class="btn btn-sm" type="submit">Send Test Email</button></form>
      ${notify.emails.length
        ? html`<h3 class="small-h">Recent emails to you</h3><ul class="activity">${notify.emails.map(
            (e) => html`<li><span>${e.subject}</span><br><span class="muted small">${e.created_at} UTC · ${e.status === 'sent' && e.provider_id?.startsWith('log-') ? chip('neutral', 'Logged, not delivered') : chip(EMAIL_TONE[e.status], EMAIL_LABEL[e.status])}${e.last_error ? ` ${e.last_error}` : ''}</span></li>`,
          )}</ul>`
        : ''}
    </section>
    <section class="panel">
      <h2>Team</h2>
      <ul class="people">${users.map((u) => html`<li><strong>${u.name}</strong> <span class="muted">${u.email}</span> ${chip('neutral', u.role)}</li>`)}</ul>
      <p class="muted small">Inviting teammates is available on paid plans.</p>
    </section>
    <section class="panel">
      <h2>Activity log</h2>
      <ul class="activity">${activity.map((a) => html`<li><span>${describeAction(a.action)}</span> <span class="muted">${a.detail}</span><br><span class="muted small">${a.user_name ?? 'System'} · ${a.created_at} UTC</span></li>`)}</ul>
    </section>
  </aside>
</div>`,
    flash,
  );
}

// ── Refund pass-back ───────────────────────────────────────────────────

export function refundsView(v: Viewer, sheets: { ws: MeasureWorksheet; dutyPaidCents: number }[], hasHistory: boolean, flash: Flash | null) {
  const total = sheets.reduce((s, x) => s + x.ws.collected_cents, 0);
  return appPage(
    v,
    '/app/refunds',
    'Refund pass-back',
    html`${pageHead('Refunds', 'Refund pass-back worksheet', sheets.some((s) => s.ws.collected_cents > 0) ? html`<a class="btn" href="/app/refunds/export.csv" download>Export Worksheet CSV</a>` : undefined, 'When a tariff is struck down, importers can recover the duty. If you passed it on through a surcharge, customers may expect a credit. This worksheet estimates what your published schedules collected under each refundable measure.')}
${!sheets.length
  ? html`<div class="empty"><p>No measures are marked refundable. Mark a measure as refundable (for example, IEEPA duties invalidated on Feb 20, 2026) to see what your surcharges collected under it.</p><a class="btn" href="/app/measures">Review Measures</a></div>`
  : html`<section class="stats stats-3" aria-label="Totals">
  ${stat('Collected under refundable measures', fmtCentsWhole(total), hasHistory ? 'Estimated from published schedules and annual volumes' : 'No published schedule overlaps these measures yet')}
  ${stat('Duty paid on current volumes', fmtCentsWhole(sheets.reduce((s, x) => s + x.dutyPaidCents, 0)), 'Estimate while the measures were in force. Confirm with ACE data')}
  ${stat('Measures marked refundable', fmtInt(sheets.length), sheets.map((s) => s.ws.measure.code).join(', '))}
</section>
${sheets.map(
  ({ ws, dutyPaidCents }) => html`<section class="panel stack">
  <div class="panel-head"><h2>${ws.measure.name}</h2><p class="muted">${fmtBp(ws.measure.rate_bp)} · in force ${fmtDate(ws.measure.effective_from)} – ${ws.measure.effective_to ? fmtDate(ws.measure.effective_to) : 'open'}</p></div>
  <p>Surcharges collected under this measure: <strong class="num">${fmtCents(ws.collected_cents)}</strong>. Duty paid on current volumes while in force: <strong class="num">${fmtCents(dutyPaidCents)}</strong>.</p>
  ${ws.periods.length
    ? html`<div class="table-scroll"><table class="ledger">
    <thead><tr><th scope="col">Schedule</th><th scope="col">Overlap</th><th scope="col" class="num">Days</th><th scope="col" class="num">Collected</th></tr></thead>
    <tbody>${ws.periods.map((p) => html`<tr><td>Version ${p.version}</td><td class="num">${fmtDate(p.from)} – ${fmtDate(p.to)}</td><td class="num">${fmtInt(p.days)}</td><td class="num">${fmtCents(p.collected_cents)}</td></tr>`)}</tbody></table></div>
    ${ws.skus.length
      ? html`<details class="more"><summary>By SKU (${fmtInt(ws.skus.length)})</summary><div class="table-scroll"><table class="ledger compact">
      <thead><tr><th scope="col">SKU</th><th scope="col">Item</th><th scope="col" class="num">Est. units</th><th scope="col" class="num">Collected</th></tr></thead>
      <tbody>${ws.skus.map((s) => html`<tr><td class="mono">${s.sku}</td><td class="clip">${s.description}</td><td class="num">${fmtInt(s.units)}</td><td class="num">${fmtCents(s.collected_cents)}</td></tr>`)}</tbody></table></div></details>`
      : ''}`
    : html`<p class="muted">No published schedule was live while this measure was in force, so no surcharge was collected under it.</p>`}
</section>`,
)}
<p class="muted small">Estimates use each SKU’s current annual units spread evenly over the year. For credit memos, replace them with invoiced quantities from your ERP.</p>`}`,
    flash,
  );
}

// ── Rate feed ──────────────────────────────────────────────────────────

const EMAIL_TONE = { queued: 'neutral', sent: 'ok', failed: 'over', skipped: 'neutral' } as const;
const EMAIL_LABEL = { queued: 'Queued', sent: 'Sent', failed: 'Failed', skipped: 'Skipped' } as const;

const KIND_CHIP = {
  new: () => chip('under', 'New measure'),
  changed: () => chip('over', 'Changed'),
  withdrawn: () => chip('neutral', 'Withdrawn'),
} as const;

const FIELD_NAMES: Record<FeedField, string> = {
  name: 'Name', authority: 'Legal authority', rate_bp: 'Rate', hts_prefixes: 'HTS scope', origins: 'Origins',
  excluded_by: 'Not stacked with', effective_from: 'Effective from', effective_to: 'Effective to',
  refundable: 'Refundable', source_url: 'Source', notes: 'Notes',
};

function fieldValue(f: FeedField, v: string | number | null): SafeHtml | string {
  if (f === 'rate_bp') return fmtBp(Number(v));
  if (f === 'effective_from' || f === 'effective_to') return v ? fmtDate(String(v)) : 'Open-ended';
  if (f === 'refundable') return v ? 'Yes' : 'No';
  if (f === 'origins') return v === '*' ? 'All origins' : String(v).split(',').join(', ');
  if (f === 'hts_prefixes') return v ? String(v).split(',').join(', ') : 'All HTS codes';
  if (f === 'excluded_by') return v ? String(v).split(',').join(', ') : 'None';
  if (f === 'source_url') return v ? html`<a href="${String(v)}" rel="noopener noreferrer" target="_blank">${hostOf(String(v))}</a>` : 'None';
  return v === null || v === '' ? '—' : String(v);
}

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

const fmtStamp = (s: string | null) => (s ? `${fmtDate(s.slice(0, 10))}, ${s.slice(11, 16)} UTC` : 'Never');

function impactLine(i: UpdateImpact | undefined, today: string) {
  if (!i) return '';
  const when = i.asOf === today ? 'today' : `on ${fmtDate(i.asOf)}`;
  if (i.skus === 0) return html`<p class="feed-impact muted">No SKUs in your catalog change ${when}.</p>`;
  return html`<p class="feed-impact"><strong>${fmtInt(i.skus)} ${i.skus === 1 ? 'SKU' : 'SKUs'}</strong> ${i.skus === 1 ? 'changes' : 'change'} ${when}: justified surcharges move <strong class="num">${signedWhole(i.annualCents)}</strong> a year at current volumes.</p>`;
}

function updateCard(u: FeedUpdate, impact: UpdateImpact | undefined, csrf: string, today: string) {
  const f = u.after;
  const title = f?.name ?? u.before?.name ?? u.code;
  let detail: SafeHtml;
  if (u.kind === 'withdrawn') {
    detail = html`<p>This measure was removed from the feed, usually because it was entered in error or replaced by a measure with a new code. Accepting deletes it from your workspace. Published schedules keep their history.</p>`;
  } else if (u.kind === 'changed' || u.adopts) {
    detail = html`${u.adopts ? html`<p>You already have a custom measure with code <span class="mono">${u.code}</span>. Accepting replaces its values with the feed’s and links it to the feed.</p>` : ''}
    ${u.changes.length
      ? html`<div class="table-scroll"><table class="ledger feed-diff"><thead><tr><th scope="col">Field</th><th scope="col">Your workspace</th><th scope="col">Feed</th></tr></thead>
      <tbody>${u.changes.map((c) => html`<tr><th scope="row">${FIELD_NAMES[c.field]}</th><td>${fieldValue(c.field, c.before)}</td><td><strong>${fieldValue(c.field, c.after)}</strong></td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">The values already match; accepting only links the measure.</p>`}`;
  } else {
    detail = html`<dl class="feed-facts">
      <div><dt>Rate</dt><dd>${fmtBp(f!.rate_bp)}</dd></div>
      <div><dt>Authority</dt><dd>${f!.authority}</dd></div>
      <div><dt>Origins</dt><dd>${fieldValue('origins', f!.origins)}</dd></div>
      <div><dt>HTS scope</dt><dd>${fieldValue('hts_prefixes', f!.hts_prefixes)}</dd></div>
      <div><dt>Window</dt><dd>${fmtDate(f!.effective_from)} – ${f!.effective_to ? fmtDate(f!.effective_to) : 'open'}</dd></div>
      ${f!.excluded_by ? html`<div><dt>Not stacked with</dt><dd>${fieldValue('excluded_by', f!.excluded_by)}</dd></div>` : ''}
      ${f!.source_url ? html`<div><dt>Source</dt><dd>${fieldValue('source_url', f!.source_url)}</dd></div>` : ''}
    </dl>
    ${f!.notes ? html`<p class="muted small">${f!.notes}</p>` : ''}`;
  }
  return html`<article class="feed-update" aria-labelledby="fu-${u.code}">
  <header>
    ${KIND_CHIP[u.kind]()}
    <h3 id="fu-${u.code}"><span class="mono">${u.code}</span> ${title}</h3>
  </header>
  ${detail}
  ${impactLine(impact, today)}
  <div class="feed-actions">
    <form method="post" action="/app/feed/apply" data-submit-once>${csrfField(csrf)}<input type="hidden" name="code" value="${u.code}">
      <button class="btn btn-primary btn-sm" type="submit">${u.kind === 'withdrawn' ? 'Remove Measure' : u.kind === 'new' && !u.adopts ? 'Add Measure' : 'Accept Change'}</button></form>
    <form method="post" action="/app/feed/dismiss" data-submit-once>${csrfField(csrf)}<input type="hidden" name="code" value="${u.code}">
      <button class="btn btn-sm" type="submit">Ignore</button></form>
    ${u.measureId ? html`<a class="small" href="/app/measures/${u.measureId}">Open your measure</a>` : ''}
  </div>
</article>`;
}

const SYNC_TONE = { ok: 'ok', warning: 'under', error: 'over', running: 'neutral' } as const;
const SYNC_LABEL = { ok: 'OK', warning: 'Partial', error: 'Failed', running: 'Running' } as const;

export function feedView(
  v: Viewer,
  d: {
    org: Org;
    source: string;
    intervalMinutes: number;
    noticesEnabled: boolean;
    updates: FeedUpdate[];
    impacts: Map<string, UpdateImpact>;
    syncs: FeedSync[];
    notices: { notice: NoticeRow; skus: number }[];
    noticeFilter: 'relevant' | 'mine' | 'all';
    noticeCounts: { total: number; relevant: number; mine: number };
    today: string;
  },
  flash: Flash | null,
) {
  const last = d.syncs.find((s) => s.status !== 'running') ?? null;
  const every = d.intervalMinutes ? (d.intervalMinutes % 60 === 0 ? `every ${d.intervalMinutes / 60 === 1 ? 'hour' : `${d.intervalMinutes / 60} hours`}` : `every ${d.intervalMinutes} minutes`) : 'manually only';
  return appPage(
    v,
    '/app/feed',
    'Rate feed',
    html`${pageHead(
      'Rate feed',
      'Rate feed',
      html`<form method="post" action="/app/feed/sync" data-submit-once>${csrfField(v.csrf)}<button class="btn" type="submit">Check Now</button></form>`,
      'Passline watches a feed of tariff measures. When a rate, scope or date changes, it shows up here with its effect on your catalog. Nothing in your workspace changes until you accept it.',
    )}
<section class="stats" aria-label="Feed status">
  ${stat('Source', d.source, `Checked ${every}`, undefined, { text: true })}
  ${stat('Last check', last?.finished_at ? fmtDate(last.finished_at.slice(0, 10)) : 'Never', last?.finished_at ? html`${chip(SYNC_TONE[last.status], SYNC_LABEL[last.status])} at ${last.finished_at.slice(11, 16)} UTC` : 'Use Check Now to run the first check', undefined, { text: true })}
  ${stat('Waiting for review', fmtInt(d.updates.length), d.updates.length ? 'Updates to accept or ignore' : 'Your measures match the feed', d.updates.length ? 'under' : undefined)}
  ${stat('Handling', d.org.feed_mode === 'auto' ? 'Automatic' : 'Review', html`${d.org.feed_mode === 'auto' ? 'New and changed measures apply on arrival.' : 'Each update waits for a person.'} <a href="/app/settings#feed">Change</a>`, undefined, { text: true })}
</section>

<section class="panel feed-updates" aria-labelledby="updates-h">
  <div class="panel-head">
    <h2 id="updates-h">Updates waiting for review</h2>
    ${d.updates.length > 1
      ? html`<form method="post" action="/app/feed/apply" data-submit-once data-confirm="Apply all ${d.updates.length} updates to your measures?">${csrfField(v.csrf)}<input type="hidden" name="all" value="1"><button class="btn btn-primary btn-sm" type="submit">Accept All (${d.updates.length})</button></form>`
      : ''}
  </div>
  ${d.updates.length
    ? html`<div class="feed-list">${d.updates.map((u) => updateCard(u, d.impacts.get(u.code), v.csrf, d.today))}</div>
      <p class="panel-foot muted small">Accepting re-evaluates every SKU straight away. Your published schedule doesn’t change: drift on the overview shows which surcharges to update in your next schedule.</p>`
    : html`<div class="empty"><p>Every measure from the feed matches your workspace. Measures you added yourself are never touched by the feed.</p></div>`}
</section>

<div class="grid-2">
  <section class="panel" aria-labelledby="notices-h">
    <h2 id="notices-h">Federal Register notices</h2>
    ${!d.noticesEnabled
      ? html`<p class="muted">Notice collection is turned off on this server.</p>`
      : html`<p class="muted small">Tariff documents from USTR, CBP, BIS and the White House. These are early warnings, not rates: Passline doesn’t change measures from them. If one affects your products before the feed reflects it, update the measure yourself.</p>
        <nav class="seg" aria-label="Filter notices">${(
          [
            ['relevant', 'Tariff actions', d.noticeCounts.relevant],
            ['mine', 'Mention my SKUs', d.noticeCounts.mine],
            ['all', 'All', d.noticeCounts.total],
          ] as const
        ).map(
          ([key, label, n]) =>
            html`<a href="/app/feed${key === 'relevant' ? '' : `?notices=${key}`}#notices-h" ${d.noticeFilter === key ? raw('aria-current="true"') : ''}>${label} <span class="muted">${fmtInt(n)}</span></a>`,
        )}</nav>
        ${d.notices.length
          ? html`<ul class="notice-list">${d.notices.map(({ notice: n, skus }) => {
              const topics = n.topics ? n.topics.split(',') : [];
              return html`<li>
          <p class="small muted"><span class="num">${fmtDate(n.published_on)}</span>${n.doc_type ? ` · ${n.doc_type}` : ''}${n.effective_on ? html` · effective <span class="num">${fmtDate(n.effective_on)}</span>` : ''}</p>
          <p><a href="${n.url}" rel="noopener noreferrer" target="_blank">${n.title}</a></p>
          ${topics.length || skus
            ? html`<p class="notice-tags">${topics.map((t) => chip('neutral', t))}${skus ? chip('under', `${fmtInt(skus)} of your SKUs${n.countries ? ` · ${n.countries.split(',').slice(0, 4).join(', ')}` : ''}`) : ''}</p>`
            : ''}
          ${n.agencies ? html`<p class="small muted">${n.agencies}</p>` : ''}
          ${n.abstract ? html`<details><summary class="small">Summary</summary><p class="small">${n.abstract}</p></details>` : ''}
        </li>`;
            })}</ul>`
          : html`<p class="muted">${d.noticeCounts.total === 0 ? 'No notices collected yet. They arrive with the next feed check.' : d.noticeFilter === 'mine' ? 'No recent tariff notices name both a country and a product your catalog carries.' : 'No notices match this filter.'}</p>`}`}
  </section>
  <section class="panel" aria-labelledby="syncs-h">
    <h2 id="syncs-h">Check history</h2>
    ${d.syncs.length
      ? html`<ul class="sync-list">${d.syncs.map(
        (s) => html`<li>
        <span>${fmtStamp(s.finished_at ?? s.started_at)}<br><span class="small muted">${s.trigger === 'manual' ? 'Check Now' : s.trigger === 'schedule' ? 'Scheduled' : s.trigger}</span></span>
        <span>${chip(SYNC_TONE[s.status], SYNC_LABEL[s.status])}<br><span class="small muted">${s.added + s.changed + s.withdrawn ? `${s.added} new, ${s.changed} changed, ${s.withdrawn} withdrawn` : 'No feed changes'}${s.notices ? `, ${s.notices} new ${s.notices === 1 ? 'notice' : 'notices'}` : ''}</span>${s.message ? html`<br><span class="small muted">${s.message}</span>` : ''}</span>
      </li>`,
      )}</ul>`
      : html`<p class="muted">The feed hasn’t been checked yet.</p>`}
  </section>
</div>`,
    flash,
  );
}

// ── Developers (API keys and request log) ──────────────────────────────

export function developersView(
  v: Viewer,
  d: {
    keys: ApiKey[];
    requests: ApiRequestLog[];
    errorsOnly: boolean;
    newKey: { token: string; name: string; scope: 'read' | 'write' } | null;
    origin: string;
    version: string;
    errors: Record<string, string>;
    form: { name: string; scope: string };
  },
  flash: Flash | null,
) {
  const active = d.keys.filter((k) => !k.revoked_at);
  const sample = d.newKey?.token ?? 'pl_live_YOUR_KEY';
  return appPage(
    v,
    '/app/developers',
    'API',
    html`${pageHead(
      'Developers',
      'API',
      html`<a class="btn" href="/docs/api-reference">API Reference</a>`,
      'Connect Passline to your ERP, e-commerce platform or BI tool: upload SKUs on a schedule, pull live surcharges into invoices, and get drift and rate changes without opening the site.',
    )}
${d.newKey
  ? html`<section class="panel newkey" aria-labelledby="newkey-h">
  <h2 id="newkey-h">Copy your new key now</h2>
  <p>This is the only time the full key for <strong>${d.newKey.name}</strong> is shown. Store it in your integration’s secret manager; anyone with it can ${d.newKey.scope === 'write' ? 'read and change' : 'read'} this workspace’s data.</p>
  <div class="share-row"><input id="new-key" readonly value="${d.newKey.token}" aria-label="New API key" spellcheck="false"><button class="btn btn-primary" type="button" data-copy="new-key">Copy Key</button></div>
</section>`
  : ''}
<div class="grid-2">
  <section class="panel" aria-labelledby="keys-h">
    <h2 id="keys-h">API keys</h2>
    ${d.keys.length
      ? html`<div class="table-scroll"><table class="ledger">
      <thead><tr><th scope="col">Name</th><th scope="col">Key</th><th scope="col">Access</th><th scope="col">Last used</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${d.keys.map(
        (k) => html`<tr${k.revoked_at ? raw(' class="revoked"') : ''}>
        <td>${k.name}<br><span class="muted small">Created ${k.created_at.slice(0, 10)} · version ${k.version}</span></td>
        <td class="mono small">${k.prefix}…</td>
        <td>${k.revoked_at ? chip('neutral', 'Revoked') : k.scope === 'write' ? chip('under', 'Read and write') : chip('ok', 'Read only')}</td>
        <td class="small">${k.last_used_at ? `${k.last_used_at.slice(0, 16)} UTC` : 'Never'}</td>
        <td>${k.revoked_at
          ? ''
          : html`<form method="post" action="/app/developers/keys/${k.id}/revoke" data-submit-once data-confirm="Revoke ${k.name}? Integrations using it stop working immediately.">${csrfField(v.csrf)}<button class="btn btn-sm" type="submit">Revoke</button></form>`}</td>
      </tr>`,
      )}</tbody></table></div>`
      : html`<p class="muted">No keys yet. Create one to start.</p>`}
    <form class="form newkey-form" method="post" action="/app/developers/keys" novalidate data-submit-once>
      ${csrfField(v.csrf)}
      <h3 class="small-h">Create a key</h3>
      ${field('Name', 'name', d.form.name, { required: true, maxlength: 60, error: d.errors.name, placeholder: 'NetSuite nightly sync', hint: 'Say where it’s used, so you know what breaks if you revoke it.' })}
      <fieldset class="field radio-group">
        <legend>Access</legend>
        <label><input type="radio" name="scope" value="read" ${d.form.scope !== 'write' ? raw('checked') : ''}> Read only: export SKUs, schedules, drift and measures</label>
        <label><input type="radio" name="scope" value="write" ${d.form.scope === 'write' ? raw('checked') : ''}> Read and write: also upload and delete SKUs, and act on rate feed updates</label>
      </fieldset>
      <div class="form-actions"><button class="btn btn-primary" type="submit">Create Key</button></div>
    </form>
    <p class="muted small">${fmtInt(active.length)} active ${active.length === 1 ? 'key' : 'keys'}. New keys use API version ${d.version}. A key keeps its version, so later API changes never break an integration that is already running.</p>
  </section>
  <aside class="side">
    <section class="panel" aria-labelledby="qs-h">
      <h2 id="qs-h">Quick start</h2>
      <p class="small">Pull the surcharges your live schedule charges:</p>
      <pre class="code" tabindex="0">curl ${d.origin}/api/v1/schedules/live/lines \\
  -H "Authorization: Bearer ${sample}"</pre>
      <p class="small">Preview a catalog upload without saving:</p>
      <pre class="code" tabindex="0">curl ${d.origin}/api/v1/skus/import?dry_run=true \\
  -H "Authorization: Bearer ${sample}" \\
  -H "Content-Type: text/csv" \\
  --data-binary @catalog.csv</pre>
      <p class="small"><a href="/docs/api">Read the API guide</a> or <a href="/docs/api-reference">try requests in the reference</a>.</p>
    </section>
  </aside>
</div>
<section class="panel" aria-labelledby="log-h">
  <div class="panel-head">
    <h2 id="log-h">Recent requests</h2>
    <nav class="seg" aria-label="Filter requests">
      <a href="/app/developers#log-h" ${!d.errorsOnly ? raw('aria-current="true"') : ''}>All</a>
      <a href="/app/developers?log=errors#log-h" ${d.errorsOnly ? raw('aria-current="true"') : ''}>Errors</a>
    </nav>
  </div>
  ${d.requests.length
    ? html`<div class="table-scroll"><table class="ledger compact">
    <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Request</th><th scope="col">Status</th><th scope="col" class="num">Time</th><th scope="col">Key</th><th scope="col">Request ID</th></tr></thead>
    <tbody>${d.requests.map(
      (r) => html`<tr>
      <td class="small">${r.created_at}</td>
      <td class="mono small">${r.method} ${r.path}</td>
      <td>${chip(r.status >= 500 ? 'over' : r.status >= 400 ? 'under' : 'ok', String(r.status))}${r.error_code ? html` <span class="small muted mono">${r.error_code}</span>` : ''}</td>
      <td class="num small">${fmtInt(r.duration_ms)} ms</td>
      <td class="small">${r.key_name ?? '—'}</td>
      <td class="mono small">${r.request_id}</td>
    </tr>`,
    )}</tbody></table></div>
    <p class="panel-foot muted small">Every API response carries its Request ID in a request-id header and in error bodies. Quote it when you contact support.</p>`
    : html`<div class="empty"><p>${d.errorsOnly ? 'No failed requests recently.' : 'No API requests yet. Requests made with your keys appear here with their status and timing.'}</p></div>`}
</section>`,
    flash,
  );
}
