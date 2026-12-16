/**
 * Public API v1 endpoint table. Each entry is the single source for routing, validation,
 * access control and the OpenAPI reference. Handlers receive validated, canonical input and
 * return canonical resources; versioning, errors, idempotency and logging happen in plugin.ts.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ApiKey, Org } from '../repo/repo.js';
import { ApiError } from './errors.js';
import type { RequestName, ResourceName } from './versions.js';
import * as S from './schemas.js';
import { skuOut, measureOut, scheduleOut, lineOut, driftOut, feedUpdateOut, importResultOut } from './serialize.js';
import { decodeCursor, encodeCursor, page } from './pagination.js';
import { evaluateCatalog, summarize } from '../services/ledger.js';
import { planImport, applyImport } from '../services/catalog-import.js';
import { mapCatalog, type CatalogRow } from '../domain/csv.js';
import { normHts } from '../domain/engine.js';
import { sha256 } from '../auth/auth.js';

export interface Ctx {
  app: FastifyInstance;
  org: Org;
  key: ApiKey;
  query: any;
  params: any;
  body: any;
  today: string;
  /** Scheme and host, for absolute URLs. */
  origin: string;
}

export interface ApiRoute {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  operationId: string;
  tag: 'SKUs' | 'Measures' | 'Schedules' | 'Drift' | 'Rate feed';
  summary: string;
  description: string;
  scope: 'read' | 'write';
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  /** The body is CSV text instead of JSON. */
  csvBody?: boolean;
  /** Version translation name for the request body, if it has one. */
  request?: RequestName;
  /** Response resource (the item type for lists) and its schema. */
  resource: ResourceName;
  list?: boolean;
  schema: z.ZodType;
  status?: number;
  handler: (c: Ctx) => unknown;
}

const audit = (c: Ctx, action: string, detail: string) => c.app.repo.audit(c.org.id, null, action, `${detail} · API key “${c.key.name}”`);

const evaluated = (c: Ctx) => {
  const ev = evaluateCatalog(c.app.repo, c.org, c.today);
  return { ev, byId: new Map(ev.rows.map((r) => [r.product.id, r])) };
};

function toSqlTime(s: string) {
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function rowsFromUpload(skus: z.infer<typeof S.skuInput>[]): CatalogRow[] {
  const seen = new Map<string, number>();
  const errors: { param: string; message: string }[] = [];
  skus.forEach((s, i) => {
    const k = s.sku.toLowerCase();
    if (seen.has(k)) errors.push({ param: `skus[${i}].sku`, message: `duplicates skus[${seen.get(k)}].sku ("${s.sku}"); send each SKU once` });
    else seen.set(k, i);
  });
  if (errors.length) throw new ApiError('import_invalid', `${errors.length} duplicate SKU${errors.length === 1 ? '' : 's'} in the upload. Nothing was saved.`, { errors: errors.slice(0, 100) });
  return skus.map((s) => ({
    sku: s.sku,
    description: s.description,
    hts: normHts(s.hts),
    origin: s.origin.toUpperCase(),
    unit_value_cents: s.unit_value_cents,
    unit_price_cents: s.unit_price_cents,
    annual_units: s.annual_units,
  }));
}

function runUpload(c: Ctx, rows: CatalogRow[], dryRun: boolean) {
  const plan = planImport(c.app.repo, c.org, rows, c.today);
  if (!dryRun && plan.created + plan.updated > 0) {
    applyImport(c.app.repo, c.org.id, plan);
    audit(c, 'catalog.import', `${plan.created} added, ${plan.updated} updated`);
  }
  return importResultOut(plan, dryRun);
}

function scheduleFor(c: Ctx) {
  const v = c.params.version as string;
  const s = v === 'live' ? c.app.repo.liveSchedule(c.org.id) : c.app.repo.scheduleByVersion(c.org.id, Number(v));
  if (!s)
    throw new ApiError('resource_missing', v === 'live' ? 'No schedule is published yet.' : `There is no schedule version ${v}.`, {
      param: 'version',
      fix: v === 'live' ? 'Publish a schedule in Passline first, or list schedules with GET /api/v1/schedules.' : 'List schedules with GET /api/v1/schedules to see the versions that exist.',
    });
  return s;
}

function pendingUpdate(c: Ctx) {
  const code = String(c.params.code).toLowerCase();
  const u = c.app.feed.pending(c.org.id).find((x) => x.code.toLowerCase() === code);
  if (!u) throw new ApiError('resource_missing', `No rate feed update for ${c.params.code} is waiting.`, { param: 'code', fix: 'List waiting updates with GET /api/v1/feed/updates.' });
  return u;
}

export const ROUTES: ApiRoute[] = [
  // ── SKUs ─────────────────────────────────────────────────────────
  {
    method: 'GET', path: '/skus', operationId: 'listSkus', tag: 'SKUs', scope: 'read',
    summary: 'List SKUs',
    description: 'Your catalog with each SKU’s evaluation: duty, justified surcharge, live surcharge and drift. Ordered by SKU. Use `updated_since` for incremental syncs into your ERP or BI tool.',
    query: S.skuListQuery, resource: 'sku', list: true, schema: S.skuResource,
    handler: (c) => {
      const after = decodeCursor('skus', c.query.cursor);
      const since = c.query.updated_since ? toSqlTime(c.query.updated_since) : '';
      const rows = c.app.repo.productsPage(c.org.id, after ? { sku: String(after[0]), id: Number(after[1]) } : null, c.query.limit + 1, since);
      const { byId } = evaluated(c);
      const pg = page('/api/v1/skus', rows, c.query.limit, (p) => encodeCursor('skus', [p.sku, p.id]));
      return { ...pg, data: pg.data.map((p) => skuOut(p, byId.get(p.id)!, c.today)) };
    },
  },
  {
    method: 'GET', path: '/skus/:sku', operationId: 'getSku', tag: 'SKUs', scope: 'read',
    summary: 'Get a SKU', description: 'One SKU with its evaluation as of today.',
    params: S.skuParam, resource: 'sku', schema: S.skuResource,
    handler: (c) => {
      const p = c.app.repo.productBySku(c.org.id, c.params.sku);
      if (!p) throw new ApiError('resource_missing', `No SKU "${c.params.sku}" in this workspace.`, { param: 'sku' });
      return skuOut(p, evaluated(c).byId.get(p.id)!, c.today);
    },
  },
  {
    method: 'POST', path: '/skus/batch', operationId: 'uploadSkus', tag: 'SKUs', scope: 'write',
    summary: 'Upload SKUs (JSON)',
    description:
      'Create or update up to 5,000 SKUs in one all-or-nothing request, matched by SKU (case-insensitive). SKUs not in the upload are left alone; nothing is deleted. Set `dry_run` to preview exactly what would change, including the effect on justified surcharges, without saving. Send an `Idempotency-Key` so retries are safe.',
    body: S.skuUploadBody, request: 'sku_upload', resource: 'import_result', schema: S.importResultResource,
    handler: (c) => runUpload(c, rowsFromUpload(c.body.skus), c.body.dry_run),
  },
  {
    method: 'POST', path: '/skus/import', operationId: 'importSkusCsv', tag: 'SKUs', scope: 'write',
    summary: 'Upload SKUs (CSV)',
    description:
      'The same as the website import: send a CSV file as the body with `Content-Type: text/csv`, up to 25,000 rows and 3 MB. Headers are matched by name (sku, hts, origin, unit value, unit price, annual units, description, and common synonyms). Every invalid row is reported with its line number; nothing is saved unless all rows are valid.',
    query: S.dryRunQuery, csvBody: true, resource: 'import_result', schema: S.importResultResource,
    handler: (c) => {
      const res = mapCatalog(String(c.body ?? ''));
      if (res.errors.length || !res.rows.length) {
        const errs = res.errors.length ? res.errors : [{ line: 1, message: 'No SKU rows found.' }];
        throw new ApiError('import_invalid', `${errs.length} ${errs.length === 1 ? 'line needs' : 'lines need'} fixing. Nothing was saved.`, {
          errors: errs.slice(0, 100).map((e) => ({ param: `line ${e.line}`, message: e.message })),
        });
      }
      return runUpload(c, res.rows, c.query.dry_run === 'true');
    },
  },
  {
    method: 'DELETE', path: '/skus/:sku', operationId: 'deleteSku', tag: 'SKUs', scope: 'write',
    summary: 'Delete a SKU', description: 'Removes the SKU from your catalog. Published schedules keep their lines.',
    params: S.skuParam, resource: 'deleted_sku', schema: S.deletedSkuResource,
    handler: (c) => {
      const p = c.app.repo.productBySku(c.org.id, c.params.sku);
      if (!p) throw new ApiError('resource_missing', `No SKU "${c.params.sku}" in this workspace.`, { param: 'sku' });
      c.app.repo.deleteProduct(c.org.id, p.id);
      audit(c, 'product.deleted', p.sku);
      return { object: 'sku', sku: p.sku, deleted: true };
    },
  },

  // ── Measures ─────────────────────────────────────────────────────
  {
    method: 'GET', path: '/measures', operationId: 'listMeasures', tag: 'Measures', scope: 'read',
    summary: 'List measures', description: 'The tariff measures in your workspace, from the rate feed or added by you, ordered by code.',
    query: S.listQuery, resource: 'measure', list: true, schema: S.measureResource,
    handler: (c) => {
      const after = decodeCursor('measures', c.query.cursor);
      const all = c.app.repo.measures(c.org.id).sort((a, b) => a.code.localeCompare(b.code));
      const start = after ? all.findIndex((m) => m.code.localeCompare(String(after[0])) > 0) : 0;
      const slice = start < 0 ? [] : all.slice(start, start + c.query.limit + 1);
      const pg = page('/api/v1/measures', slice, c.query.limit, (m) => encodeCursor('measures', [m.code]));
      return { ...pg, data: pg.data.map((m) => measureOut(m, c.today)) };
    },
  },

  // ── Schedules ────────────────────────────────────────────────────
  {
    method: 'GET', path: '/schedules', operationId: 'listSchedules', tag: 'Schedules', scope: 'read',
    summary: 'List schedules', description: 'Every surcharge schedule, newest version first, including a draft if there is one.',
    query: S.listQuery, resource: 'schedule', list: true, schema: S.scheduleResource,
    handler: (c) => {
      const after = decodeCursor('schedules', c.query.cursor);
      const all = c.app.repo.schedules(c.org.id).filter((s) => !after || s.version < Number(after[0]));
      const pg = page('/api/v1/schedules', all.slice(0, c.query.limit + 1), c.query.limit, (s) => encodeCursor('schedules', [s.version]));
      return { ...pg, data: pg.data.map((s) => scheduleOut(s, c.origin)) };
    },
  },
  {
    method: 'GET', path: '/schedules/:version', operationId: 'getSchedule', tag: 'Schedules', scope: 'read',
    summary: 'Get a schedule', description: 'One schedule by version number, or `live` for the published one.',
    params: S.versionParam, resource: 'schedule', schema: S.scheduleResource,
    handler: (c) => {
      const s = scheduleFor(c);
      return scheduleOut(s, c.origin, c.app.repo.lines(s.id).length);
    },
  },
  {
    method: 'GET', path: '/schedules/:version/lines', operationId: 'listScheduleLines', tag: 'Schedules', scope: 'read',
    summary: 'List schedule lines',
    description: 'The per-SKU surcharges on a schedule, with the measures behind each one. Use `live` to pull the surcharges your ERP should be charging now.',
    params: S.versionParam, query: S.listQuery, resource: 'schedule_line', list: true, schema: S.scheduleLineResource,
    handler: (c) => {
      const s = scheduleFor(c);
      const after = decodeCursor(`lines:${s.id}`, c.query.cursor);
      const rows = c.app.repo.linesPage(s.id, after ? String(after[0]) : '', c.query.limit + 1);
      const pg = page(`/api/v1/schedules/${c.params.version}/lines`, rows, c.query.limit, (l) => encodeCursor(`lines:${s.id}`, [l.sku]));
      return { ...pg, data: pg.data.map((l) => lineOut(l, s.version)) };
    },
  },

  // ── Drift ────────────────────────────────────────────────────────
  {
    method: 'GET', path: '/drift', operationId: 'listDrift', tag: 'Drift', scope: 'read',
    summary: 'List drifting SKUs',
    description:
      'SKUs whose live surcharge no longer matches what today’s measures justify, largest annual impact first. Paging is tied to the data: if your catalog, measures or schedule change mid-way, the next page returns `cursor_expired` so you never mix two states.',
    query: S.driftQuery, resource: 'drift_item', list: true, schema: S.driftItemResource,
    handler: (c) => {
      const gen = sha256(`${c.app.repo.generation(c.org.id)}|${c.today}|${c.query.status ?? ''}`).slice(0, 12);
      const after = decodeCursor('drift', c.query.cursor, gen);
      const items = evaluated(c)
        .ev.rows.filter((r) => r.drift.status !== 'ok' && (!c.query.status || r.drift.status === c.query.status))
        .sort((a, b) => Math.abs(b.drift.annual_impact_cents) - Math.abs(a.drift.annual_impact_cents) || a.product.sku.localeCompare(b.product.sku));
      const start = after ? Number(after[0]) : 0;
      const slice = items.slice(start, start + c.query.limit + 1).map((r, i) => ({ r, i: start + i }));
      const pg = page('/api/v1/drift', slice, c.query.limit, (x) => encodeCursor('drift', [x.i + 1], gen));
      return { ...pg, data: pg.data.map((x) => driftOut(x.r)) };
    },
  },
  {
    method: 'GET', path: '/summary', operationId: 'getSummary', tag: 'Drift', scope: 'read',
    summary: 'Get the overview summary', description: 'The figures on the Passline overview: exposure, recovery, over- and under-collection, and upcoming measure changes.',
    resource: 'summary', schema: S.summaryResource,
    handler: (c) => {
      const s = summarize(evaluated(c).ev, c.today);
      return {
        object: 'summary',
        as_of: c.today,
        sku_count: s.skuCount,
        annual_exposure_cents: s.annualDutyCents,
        annual_recovery_cents: s.annualRecoveryCents,
        recovery_rate_bp: s.recoveryRateBp,
        over: { count: s.over.count, annual_cents: s.over.annualCents },
        under: { count: s.under.count, annual_cents: s.under.annualCents },
        live_schedule_version: s.live?.version ?? null,
        pending_feed_updates: c.app.feed.pending(c.org.id).length,
        upcoming: s.upcoming.map((u) => ({ date: u.date, kind: u.kind, measure_code: u.measure.code, rate_bp: u.measure.rate_bp })),
      };
    },
  },

  // ── Rate feed ────────────────────────────────────────────────────
  {
    method: 'GET', path: '/feed/updates', operationId: 'listFeedUpdates', tag: 'Rate feed', scope: 'read',
    summary: 'List waiting rate feed updates', description: 'Rate changes from the feed that are waiting for review, with their effect on your catalog.',
    query: S.listQuery, resource: 'feed_update', list: true, schema: S.feedUpdateResource,
    handler: (c) => {
      const after = decodeCursor('feed_updates', c.query.cursor);
      const all = c.app.feed.pending(c.org.id).sort((a, b) => a.code.localeCompare(b.code));
      const start = after ? all.findIndex((u) => u.code.localeCompare(String(after[0])) > 0) : 0;
      const slice = start < 0 ? [] : all.slice(start, start + c.query.limit + 1);
      const pg = page('/api/v1/feed/updates', slice, c.query.limit, (u) => encodeCursor('feed_updates', [u.code]));
      const impacts = c.app.feed.impacts(c.org, pg.data, c.today);
      return { ...pg, data: pg.data.map((u) => feedUpdateOut(u, impacts.get(u.code))) };
    },
  },
  {
    method: 'POST', path: '/feed/updates/:code/accept', operationId: 'acceptFeedUpdate', tag: 'Rate feed', scope: 'write',
    summary: 'Accept a rate feed update', description: 'Applies the update to your measures, exactly like Accept on the Rate Feed page. Returns the update that was applied.',
    params: S.codeParam, body: S.feedActionBody, request: 'feed_action', resource: 'feed_update', schema: S.feedUpdateResource,
    handler: (c) => {
      const u = pendingUpdate(c);
      const impact = c.app.feed.impacts(c.org, [u], c.today).get(u.code);
      c.app.feed.apply(c.org.id, null, [u.code]);
      return feedUpdateOut(u, impact);
    },
  },
  {
    method: 'POST', path: '/feed/updates/:code/ignore', operationId: 'ignoreFeedUpdate', tag: 'Rate feed', scope: 'write',
    summary: 'Ignore a rate feed update', description: 'Leaves your measure as it is. The same revision is not offered again. Returns the update that was ignored.',
    params: S.codeParam, body: S.feedActionBody, request: 'feed_action', resource: 'feed_update', schema: S.feedUpdateResource,
    handler: (c) => {
      const u = pendingUpdate(c);
      const impact = c.app.feed.impacts(c.org, [u], c.today).get(u.code);
      c.app.feed.dismiss(c.org.id, null, u.code);
      return feedUpdateOut(u, impact);
    },
  },
];
