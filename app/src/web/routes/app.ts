import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { checkSessionCsrf, sendHtml } from '../../app.js';
import type { Flash, Viewer } from '../html.js';
import {
  dashboardView, catalogView, productNewView, productView, productFormFrom, importView, measuresView,
  measureFormView, measureFormFrom, schedulesView, scheduleView, settingsView, feedView, developersView, importPreviewView,
  type ProductForm, type MeasureForm,
} from '../views/app.js';
import { evaluateCatalog, summarize, buildScheduleLines, diffLines, policyOf } from '../../services/ledger.js';
import { computeLine, drift, normHts } from '../../domain/engine.js';
import { mapCatalog, toCsv, type CatalogRow } from '../../domain/csv.js';
import { parseBp, parseCents, isIsoDate } from '../../domain/money.js';
import { loadSampleCatalog } from '../../db/seed.js';
import { planImport, applyImport } from '../../services/catalog-import.js';
import type { MeasureInput } from '../../repo/repo.js';
import { buildWorksheet, type HistLine } from '../../services/refunds.js';
import { refundableExposure } from '../../services/ledger.js';
import { refundsView } from '../views/app.js';
import type { BasisItem } from '../../domain/engine.js';
import { matchNotice, RELEVANT_SCORE } from '../../domain/notices.js';

const MESSAGES: Record<string, Flash> = {
  welcome: { kind: 'ok', text: 'Your workspace is ready. Load the sample catalog or import your own to begin.' },
  sample: { kind: 'ok', text: 'Sample catalog loaded. The figures below use the starter measure library.' },
  saved: { kind: 'ok', text: 'Changes saved.' },
  created: { kind: 'ok', text: 'SKU added.' },
  deleted: { kind: 'ok', text: 'Deleted.' },
  imported: { kind: 'ok', text: 'Import complete.' },
  mcreated: { kind: 'ok', text: 'Measure added. Every SKU has been re-evaluated against it.' },
  msaved: { kind: 'ok', text: 'Measure saved. Every SKU has been re-evaluated.' },
  drafted: { kind: 'info', text: 'Draft calculated. Review the changes, then publish when ready.' },
  published: { kind: 'ok', text: 'Schedule published. Share the link below with your customers.' },
  discarded: { kind: 'ok', text: 'Draft discarded.' },
  csrf: { kind: 'error', text: 'Your form expired. Reload the page and try again.' },
  fdismissed: { kind: 'ok', text: 'Update ignored. Passline will offer it again only if the feed changes it.' },
  fnone: { kind: 'info', text: 'That update is no longer pending.' },
  revoked: { kind: 'ok', text: 'Key revoked. Requests using it now fail with api_key_revoked.' },
  fskip: { kind: 'info', text: 'The feed was checked less than a minute ago. Try again shortly.' },
  nsaved: { kind: 'ok', text: 'Notification settings saved.' },
  tsent: { kind: 'ok', text: 'Test email queued. Its delivery status is listed below.' },
  tlimit: { kind: 'info', text: 'A test email was queued less than a minute ago.' },
};

function flashFrom(req: FastifyRequest): Flash | null {
  const q = req.query as Record<string, string | undefined>;
  const m = q.m ? MESSAGES[q.m] : undefined;
  if (q.m === 'imported' && q.n !== undefined) {
    const n = Number(q.n) || 0;
    const u = Number(q.u) || 0;
    return { kind: 'ok', text: `Import complete: ${n.toLocaleString('en-US')} added, ${u.toLocaleString('en-US')} updated.` };
  }
  if (q.m === 'fapplied') {
    const n = Number(q.n) || 0;
    return { kind: 'ok', text: `${n} ${n === 1 ? 'update' : 'updates'} applied. Every SKU has been re-evaluated; check the overview for drift.` };
  }
  if (q.m === 'fsynced') {
    const n = Number(q.n) || 0;
    return { kind: q.e ? 'error' : 'ok', text: q.e ? 'The feed check failed. Your measures are unchanged; see the check history below.' : n ? `Feed checked: ${n} ${n === 1 ? 'measure' : 'measures'} changed in the feed.` : 'Feed checked: no changes since the last check.' };
  }
  return m ?? null;
}

function viewer(app: FastifyInstance, req: FastifyRequest): Viewer {
  const s = req.session!;
  const org = app.repo.org(s.org_id)!;
  return { name: s.name, email: s.email, orgName: org.name, csrf: s.csrf };
}

const idParam = (req: FastifyRequest) => {
  const n = Number((req.params as { id: string }).id);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, string | undefined>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

function parseProduct(b: Record<string, string | undefined>): { row?: CatalogRow; form: ProductForm; errors: Record<string, string> } {
  const form: ProductForm = {
    sku: str(b.sku).trim(),
    description: str(b.description).trim(),
    hts: str(b.hts).trim(),
    origin: str(b.origin).trim().toUpperCase(),
    unit_value_cents: str(b.unit_value_cents).trim(),
    unit_price_cents: str(b.unit_price_cents).trim(),
    annual_units: str(b.annual_units).trim(),
  };
  const e: Record<string, string> = {};
  if (!form.sku) e.sku = 'Enter a SKU.';
  else if (form.sku.length > 64) e.sku = 'Keep SKUs to 64 characters.';
  const hts = normHts(form.hts);
  if (hts.length < 6 || hts.length > 10) e.hts = 'Enter 6 to 10 digits, like 7318.15.2065.';
  if (!/^[A-Z]{2}$/.test(form.origin)) e.origin = 'Use a two-letter country code, like CN.';
  const value = parseCents(form.unit_value_cents);
  if (value === null || value < 0) e.unit_value_cents = 'Enter an amount, like 12.50.';
  const price = parseCents(form.unit_price_cents);
  if (price === null || price < 0) e.unit_price_cents = 'Enter an amount, like 29.00.';
  const units = form.annual_units === '' ? 0 : Number(form.annual_units.replace(/,/g, ''));
  if (!Number.isInteger(units) || units < 0) e.annual_units = 'Enter a whole number, or leave it empty.';
  if (Object.keys(e).length) return { form, errors: e };
  return {
    form,
    errors: e,
    row: {
      sku: form.sku,
      description: form.description.slice(0, 200),
      hts,
      origin: form.origin,
      unit_value_cents: value!,
      unit_price_cents: price!,
      annual_units: units,
    },
  };
}

function parseMeasure(b: Record<string, string | undefined>): { m?: MeasureInput; form: MeasureForm; errors: Record<string, string> } {
  const form: MeasureForm = {
    code: str(b.code).trim(),
    name: str(b.name).trim(),
    authority: str(b.authority).trim(),
    rate: str(b.rate).trim(),
    hts_prefixes: str(b.hts_prefixes).trim(),
    origins: str(b.origins).trim().toUpperCase() || '*',
    excluded_by: str(b.excluded_by).trim(),
    effective_from: str(b.effective_from).trim(),
    effective_to: str(b.effective_to).trim(),
    refundable: b.refundable ? '1' : '',
    source_url: str(b.source_url).trim(),
    notes: str(b.notes).trim().slice(0, 1000),
  };
  const e: Record<string, string> = {};
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(form.code)) e.code = 'Use 2–40 letters, digits, dots or dashes.';
  if (!form.name) e.name = 'Enter a name.';
  if (!form.authority) e.authority = 'Enter the legal authority, like Section 301.';
  const rate = parseBp(form.rate);
  if (rate === null || rate > 100000) e.rate = 'Enter a percentage from 0 to 1000, like 25 or 7.5.';
  const prefixes = form.hts_prefixes.split(',').map((p) => normHts(p)).filter(Boolean);
  if (form.hts_prefixes && prefixes.some((p) => p.length < 2 || p.length > 10)) e.hts_prefixes = 'Each prefix needs 2–10 digits.';
  const origins = form.origins.split(',').map((o) => o.trim()).filter(Boolean);
  if (!origins.length || origins.some((o) => o !== '*' && !/^[A-Z]{2}$/.test(o))) e.origins = 'Use two-letter codes separated by commas, or *.';
  if (!isIsoDate(form.effective_from)) e.effective_from = 'Pick a start date.';
  if (form.effective_to && !isIsoDate(form.effective_to)) e.effective_to = 'Pick a valid end date, or leave it empty.';
  else if (form.effective_to && form.effective_to < form.effective_from) e.effective_to = 'The end date must be on or after the start date.';
  if (form.source_url && !/^https?:\/\/[^\s]+$/i.test(form.source_url)) e.source_url = 'Enter a full URL starting with https://.';
  if (Object.keys(e).length) return { form, errors: e };
  return {
    form,
    errors: e,
    m: {
      code: form.code,
      name: form.name.slice(0, 120),
      authority: form.authority.slice(0, 60),
      rate_bp: rate!,
      hts_prefixes: prefixes.join(','),
      origins: origins.join(','),
      excluded_by: form.excluded_by.split(',').map((x) => x.trim()).filter(Boolean).join(','),
      effective_from: form.effective_from,
      effective_to: form.effective_to || null,
      refundable: form.refundable ? 1 : 0,
      source_url: form.source_url,
      notes: form.notes,
    },
  };
}

export async function appRoutes(app: FastifyInstance) {
  // Auth gate + CSRF for every route in this plugin.
  app.addHook('preHandler', async (req, reply) => {
    if (!req.session) {
      if (req.method === 'GET') return reply.redirect(`/login?next=${encodeURIComponent(req.url)}`);
      return reply.code(401).type('text/plain').send('Sign in required.');
    }
    if (req.method === 'POST' && !checkSessionCsrf(req)) {
      return reply.redirect(`${req.headers.referer && new URL(req.headers.referer).host === req.headers.host ? new URL(req.headers.referer).pathname : '/app'}?m=csrf`, 303);
    }
  });

  const org = (req: FastifyRequest) => app.repo.org(req.session!.org_id)!;
  const go = (reply: FastifyReply, url: string) => reply.redirect(url, 303);

  // ── Overview ─────────────────────────────────────────────────────
  app.get('/', async (req, reply) => {
    const o = org(req);
    const today = app.today();
    const ev = evaluateCatalog(app.repo, o, today);
    const sum = summarize(ev, today);
    const drifting = ev.rows
      .filter((r) => r.drift.status !== 'ok')
      .sort((a, b) => Math.abs(b.drift.annual_impact_cents) - Math.abs(a.drift.annual_impact_cents))
      .slice(0, 10);
    return sendHtml(reply, dashboardView(viewer(app, req), sum, drifting, app.repo.auditLog(o.id, 6), today, flashFrom(req), app.feed.pending(o.id).length));
  });

  app.post('/sample', async (req, reply) => {
    const o = org(req);
    const n = loadSampleCatalog(app.repo.db, o.id);
    app.repo.bump(o.id);
    app.repo.audit(o.id, req.session!.user_id, 'catalog.sample', `${n} SKUs`);
    return go(reply, '/app?m=sample');
  });

  // ── Catalog ──────────────────────────────────────────────────────
  app.get('/catalog', async (req, reply) => {
    const o = org(req);
    const q = req.query as Record<string, string | undefined>;
    const search = str(q.q).trim().toLowerCase().slice(0, 100);
    const status = str(q.status);
    const page = Math.max(1, Number(q.page) || 1);
    const ev = evaluateCatalog(app.repo, o, app.today());
    let rows = ev.rows;
    if (search) {
      const digits = normHts(search);
      rows = rows.filter(
        (r) =>
          r.product.sku.toLowerCase().includes(search) ||
          r.product.description.toLowerCase().includes(search) ||
          r.product.origin.toLowerCase() === search ||
          (digits.length >= 4 && r.product.hts.startsWith(digits)),
      );
    }
    if (status === 'drift') rows = rows.filter((r) => r.drift.status !== 'ok');
    else if (status === 'dutiable') rows = rows.filter((r) => r.now.duty_cents > 0);
    else if (['over', 'under', 'ok', 'unpublished'].includes(status)) rows = rows.filter((r) => r.drift.status === status);
    return sendHtml(
      reply,
      catalogView(viewer(app, req), rows, ev.rows.length, { q: str(q.q).slice(0, 100), status, page }, !!ev.live, flashFrom(req)),
    );
  });

  app.get('/catalog/export.csv', async (req, reply) => {
    const o = org(req);
    const ev = evaluateCatalog(app.repo, o, app.today());
    const csv = toCsv([
      ['sku', 'description', 'hts', 'origin', 'unit value', 'unit price', 'annual units', 'duty per unit', 'justified surcharge', 'live surcharge', 'status'],
      ...ev.rows.map((r) => [
        r.product.sku,
        r.product.description,
        r.product.hts,
        r.product.origin,
        (r.product.unit_value_cents / 100).toFixed(2),
        (r.product.unit_price_cents / 100).toFixed(2),
        r.product.annual_units,
        (r.now.duty_cents / 100).toFixed(2),
        (r.now.surcharge_cents / 100).toFixed(2),
        r.live ? (r.live.surcharge_cents / 100).toFixed(2) : '',
        r.drift.status,
      ]),
    ]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="passline-catalog.csv"').send(csv);
  });

  app.get('/catalog/template.csv', async (_req, reply) =>
    reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="passline-template.csv"')
      .send(toCsv([
        ['sku', 'description', 'hts', 'origin', 'unit value', 'unit price', 'annual units'],
        ['ABC-100', 'Hex bolt, grade 8, box of 100', '7318.15.2065', 'CN', '6.40', '18.90', '4200'],
      ])),
  );

  app.get('/catalog/new', async (req, reply) => sendHtml(reply, productNewView(viewer(app, req), productFormFrom(), {})));

  app.post('/catalog/new', async (req, reply) => {
    const o = org(req);
    const { row, form, errors } = parseProduct(body(req));
    if (row && app.repo.productBySku(o.id, row.sku)) errors.sku = 'A SKU with this code already exists.';
    if (!row || Object.keys(errors).length) return sendHtml(reply, productNewView(viewer(app, req), form, errors), 422);
    const id = app.repo.createProduct(o.id, row);
    app.repo.audit(o.id, req.session!.user_id, 'product.created', row.sku);
    return go(reply, `/app/catalog/${id}?m=created`);
  });

  app.get('/catalog/import', async (req, reply) => sendHtml(reply, importView(viewer(app, req), '', null, flashFrom(req))));

  app.post('/catalog/import', async (req, reply) => {
    const o = org(req);
    const text = str(body(req).csv);
    const res = mapCatalog(text);
    if (res.errors.length || res.rows.length === 0) {
      const errs = res.errors.length ? res.errors : [{ line: 1, message: 'No SKU rows found.' }];
      return sendHtml(reply, importView(viewer(app, req), text.slice(0, 200_000), { errors: errs }, null), 422);
    }
    const step = str(body(req).step);
    if (step === 'edit') return sendHtml(reply, importView(viewer(app, req), text, null, null));
    const plan = planImport(app.repo, o, res.rows, app.today());
    // The form always reviews first; a POST without a step (older forms, scripts) imports directly.
    if (step === 'preview') return sendHtml(reply, importPreviewView(viewer(app, req), text, plan));
    const { created, updated } = applyImport(app.repo, o.id, plan);
    if (created + updated) app.repo.audit(o.id, req.session!.user_id, 'catalog.import', `${created} added, ${updated} updated`);
    return go(reply, `/app/catalog?m=imported&n=${created}&u=${updated}`);
  });

  const productPage = (req: FastifyRequest, reply: FastifyReply, id: number, form?: ProductForm, errors: Record<string, string> = {}, code = 200) => {
    const o = org(req);
    const p = app.repo.product(o.id, id);
    if (!p) return reply.callNotFound();
    const today = app.today();
    const now = computeLine(p, app.repo.measures(o.id), today, policyOf(o));
    const live = app.repo.liveSchedule(o.id);
    const line = live ? (app.repo.lineBySku(live.id, p.sku) ?? null) : null;
    const d = drift(live ? (line?.surcharge_cents ?? 0) : null, now.surcharge_cents, p.unit_price_cents, p.annual_units, o.drift_threshold_bp);
    return sendHtml(reply, productView(viewer(app, req), p, form ?? productFormFrom(p), errors, now, line, d.status, today, flashFrom(req)), code);
  };

  app.get('/catalog/:id', async (req, reply) => productPage(req, reply, idParam(req)));

  app.post('/catalog/:id', async (req, reply) => {
    const o = org(req);
    const id = idParam(req);
    if (!app.repo.product(o.id, id)) return reply.callNotFound();
    const { row, form, errors } = parseProduct(body(req));
    if (row) {
      const clash = app.repo.productBySku(o.id, row.sku);
      if (clash && clash.id !== id) errors.sku = 'Another SKU already uses this code.';
    }
    if (!row || Object.keys(errors).length) return productPage(req, reply, id, form, errors, 422);
    app.repo.updateProduct(o.id, id, row);
    app.repo.audit(o.id, req.session!.user_id, 'product.updated', row.sku);
    return go(reply, `/app/catalog/${id}?m=saved`);
  });

  app.post('/catalog/:id/delete', async (req, reply) => {
    const o = org(req);
    const p = app.repo.product(o.id, idParam(req));
    if (!p) return reply.callNotFound();
    app.repo.deleteProduct(o.id, p.id);
    app.repo.audit(o.id, req.session!.user_id, 'product.deleted', p.sku);
    return go(reply, '/app/catalog?m=deleted');
  });

  // ── Measures ─────────────────────────────────────────────────────
  app.get('/measures', async (req, reply) =>
    sendHtml(
      reply,
      measuresView(viewer(app, req), app.repo.measures(org(req).id), app.today(), flashFrom(req), {
        source: app.feed.sourceLabel,
        lastSync: app.repo.lastGoodFeedSync()?.finished_at ?? null,
        pending: app.feed.pending(org(req).id).length,
      }),
    ),
  );

  app.get('/measures/new', async (req, reply) => sendHtml(reply, measureFormView(viewer(app, req), null, measureFormFrom(), {})));

  app.post('/measures/new', async (req, reply) => {
    const o = org(req);
    const { m, form, errors } = parseMeasure(body(req));
    if (m && app.repo.measures(o.id).some((x) => x.code.toLowerCase() === m.code.toLowerCase())) errors.code = 'A measure with this code already exists.';
    if (!m || Object.keys(errors).length) return sendHtml(reply, measureFormView(viewer(app, req), null, form, errors), 422);
    app.repo.createMeasure(o.id, m);
    app.repo.audit(o.id, req.session!.user_id, 'measure.created', `${m.code} ${m.rate_bp / 100}%`);
    return go(reply, '/app/measures?m=mcreated');
  });

  app.get('/measures/:id', async (req, reply) => {
    const m = app.repo.measure(org(req).id, idParam(req));
    if (!m) return reply.callNotFound();
    return sendHtml(reply, measureFormView(viewer(app, req), m.id, measureFormFrom(m), {}, flashFrom(req), m.feed_code));
  });

  app.post('/measures/:id', async (req, reply) => {
    const o = org(req);
    const id = idParam(req);
    const existing = app.repo.measure(o.id, id);
    if (!existing) return reply.callNotFound();
    const { m, form, errors } = parseMeasure(body(req));
    if (m && app.repo.measures(o.id).some((x) => x.id !== id && x.code.toLowerCase() === m.code.toLowerCase())) errors.code = 'Another measure already uses this code.';
    if (!m || Object.keys(errors).length) return sendHtml(reply, measureFormView(viewer(app, req), id, form, errors, null, existing.feed_code), 422);
    app.repo.updateMeasure(o.id, id, m);
    app.feed.acknowledgeLocalChange(o.id, existing);
    app.repo.audit(o.id, req.session!.user_id, 'measure.updated', `${m.code}: ${existing.rate_bp / 100}% → ${m.rate_bp / 100}%, ${m.effective_from} – ${m.effective_to ?? 'open'}`);
    return go(reply, '/app/measures?m=msaved');
  });

  app.post('/measures/:id/delete', async (req, reply) => {
    const o = org(req);
    const m = app.repo.measure(o.id, idParam(req));
    if (!m) return reply.callNotFound();
    app.repo.deleteMeasure(o.id, m.id);
    app.feed.acknowledgeLocalChange(o.id, m, true);
    app.repo.audit(o.id, req.session!.user_id, 'measure.deleted', m.code);
    return go(reply, '/app/measures?m=deleted');
  });

  // ── Rate feed ────────────────────────────────────────────────────
  app.get('/feed', async (req, reply) => {
    const o = org(req);
    const today = app.today();
    const updates = app.feed.pending(o.id);
    return sendHtml(
      reply,
      feedView(viewer(app, req), {
        org: o,
        source: app.feed.sourceLabel,
        intervalMinutes: app.feed.intervalMinutes,
        noticesEnabled: app.feed.noticesEnabled,
        updates,
        impacts: app.feed.impacts(o, updates, today),
        syncs: app.repo.feedSyncs(8),
        ...noticeList(o.id, str((req.query as Record<string, string | undefined>).notices)),
        today,
      }, flashFrom(req)),
    );
  });

  /** Notices for the feed page: relevant (default), only those mentioning the workspace's SKUs, or all. */
  function noticeList(orgId: number, filter: string) {
    const noticeFilter: 'relevant' | 'mine' | 'all' = filter === 'mine' || filter === 'all' ? filter : 'relevant';
    if (!app.feed.noticesEnabled) return { notices: [], noticeFilter, noticeCounts: { total: 0, relevant: 0, mine: 0 } };
    const items = app.repo.products(orgId);
    const all = app.repo.notices(300).map((n) => ({ notice: n, skus: matchNotice({ countries: list(n.countries), hts: list(n.hts) }, items) }));
    const relevant = all.filter((x) => x.notice.relevance >= RELEVANT_SCORE);
    const mine = relevant.filter((x) => x.skus > 0);
    const shown = noticeFilter === 'all' ? all : noticeFilter === 'mine' ? mine : relevant;
    return { notices: shown.slice(0, 25), noticeFilter, noticeCounts: { total: all.length, relevant: relevant.length, mine: mine.length } };
  }
  const list = (s: string) => s.split(',').filter(Boolean);

  app.post('/feed/sync', async (_req, reply) => {
    const r = await app.feed.syncNow();
    if (r.status === 'skipped') return go(reply, '/app/feed?m=fskip');
    return go(reply, `/app/feed?m=fsynced&n=${r.added + r.changed + r.withdrawn}${r.status === 'error' ? '&e=1' : ''}`);
  });

  app.post('/feed/apply', async (req, reply) => {
    const o = org(req);
    const b = body(req);
    const codes = b.all === '1' ? 'all' : [str(b.code).slice(0, 40)].filter(Boolean);
    const n = codes.length ? app.feed.apply(o.id, req.session!.user_id, codes) : 0;
    return go(reply, n ? `/app/feed?m=fapplied&n=${n}` : '/app/feed?m=fnone');
  });

  app.post('/feed/dismiss', async (req, reply) => {
    const o = org(req);
    const ok = app.feed.dismiss(o.id, req.session!.user_id, str(body(req).code).slice(0, 40));
    return go(reply, `/app/feed?m=${ok ? 'fdismissed' : 'fnone'}`);
  });

  // ── Developers: API keys and request log ─────────────────────────
  const developersPage = (
    req: FastifyRequest,
    reply: FastifyReply,
    extra: { newKey?: { token: string; name: string; scope: 'read' | 'write' }; errors?: Record<string, string>; form?: { name: string; scope: string } } = {},
    code = 200,
  ) => {
    const o = org(req);
    const errorsOnly = str((req.query as Record<string, string | undefined>).log) === 'errors';
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
    return sendHtml(
      reply,
      developersView(viewer(app, req), {
        keys: app.repo.apiKeys(o.id),
        requests: app.repo.apiRequests(o.id, 50, errorsOnly),
        errorsOnly,
        newKey: extra.newKey ?? null,
        origin: `${proto}://${req.headers.host}`,
        version: app.apiVersions.latest,
        errors: extra.errors ?? {},
        form: extra.form ?? { name: '', scope: 'read' },
      }, flashFrom(req)),
      code,
    );
  };

  app.get('/developers', async (req, reply) => developersPage(req, reply));

  app.post('/developers/keys', async (req, reply) => {
    const s = req.session!;
    const b = body(req);
    const form = { name: str(b.name).trim().slice(0, 60), scope: str(b.scope) === 'write' ? 'write' : 'read' };
    const errors: Record<string, string> = {};
    if (!form.name) errors.name = 'Name the key after the system that will use it.';
    if (app.repo.apiKeys(s.org_id).filter((k) => !k.revoked_at).length >= 20) errors.name = 'This workspace has 20 active keys. Revoke one you no longer use first.';
    if (Object.keys(errors).length) return developersPage(req, reply, { errors, form }, 422);
    const scope = form.scope as 'read' | 'write';
    const { token } = app.repo.createApiKey(s.org_id, s.user_id, form.name, scope, app.apiVersions.latest);
    // Rendered directly (never redirected) so the key is never in a URL or history; responses are no-store.
    return developersPage(req, reply, { newKey: { token, name: form.name, scope } });
  });

  app.post('/developers/keys/:id/revoke', async (req, reply) => {
    const s = req.session!;
    app.repo.revokeApiKey(s.org_id, s.user_id, idParam(req));
    return go(reply, '/app/developers?m=revoked');
  });

  // ── Schedules ────────────────────────────────────────────────────
  const schedulesPage = (req: FastifyRequest, reply: FastifyReply, form?: { effective_date: string; pass_through: string; note: string }, errors: Record<string, string> = {}, code = 200) => {
    const o = org(req);
    const today = app.today();
    return sendHtml(
      reply,
      schedulesView(
        viewer(app, req),
        o,
        app.repo.schedules(o.id),
        today,
        form ?? { effective_date: today, pass_through: String(o.pass_through_bp / 100), note: '' },
        errors,
        flashFrom(req),
      ),
      code,
    );
  };

  app.get('/schedules', async (req, reply) => schedulesPage(req, reply));

  app.post('/schedules/draft', async (req, reply) => {
    const o = org(req);
    const b = body(req);
    const form = { effective_date: str(b.effective_date).trim(), pass_through: str(b.pass_through).trim(), note: str(b.note).trim().slice(0, 600) };
    const errors: Record<string, string> = {};
    if (!isIsoDate(form.effective_date)) errors.effective_date = 'Pick an effective date.';
    const pt = parseBp(form.pass_through);
    if (pt === null || pt > 15000) errors.pass_through = 'Enter a percentage from 0 to 150.';
    if (app.repo.productCount(o.id) === 0) errors.effective_date = 'Add SKUs to your catalog before drafting a schedule.';
    if (Object.keys(errors).length) return schedulesPage(req, reply, form, errors, 422);
    const lines = buildScheduleLines(app.repo, o, form.effective_date, pt!);
    const id = app.repo.createDraft(o.id, req.session!.user_id, form.effective_date, pt!, form.note, lines);
    return go(reply, `/app/schedules/${id}?m=drafted`);
  });

  app.get('/schedules/:id', async (req, reply) => {
    const o = org(req);
    const s = app.repo.schedule(o.id, idParam(req));
    if (!s) return reply.callNotFound();
    const lines = app.repo.lines(s.id);
    let diff = null;
    let prevVersion: number | null = null;
    if (s.status === 'draft') {
      const live = app.repo.liveSchedule(o.id);
      prevVersion = live?.version ?? null;
      diff = diffLines(live ? app.repo.lines(live.id) : null, lines);
    }
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
    return sendHtml(reply, scheduleView(viewer(app, req), s, lines, diff, prevVersion, `${proto}://${req.headers.host}`, flashFrom(req)));
  });

  app.get('/schedules/:id/export.csv', async (req, reply) => {
    const o = org(req);
    const s = app.repo.schedule(o.id, idParam(req));
    if (!s) return reply.callNotFound();
    const csv = toCsv([
      ['sku', 'description', 'hts', 'origin', 'duty_per_unit', 'surcharge_per_unit', 'effective_date', 'schedule_version'],
      ...app.repo.lines(s.id).map((l) => [l.sku, l.description, l.hts, l.origin, (l.duty_cents / 100).toFixed(2), (l.surcharge_cents / 100).toFixed(2), s.effective_date, s.version]),
    ]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="schedule-v${s.version}.csv"`).send(csv);
  });

  app.post('/schedules/:id/publish', async (req, reply) => {
    const o = org(req);
    const id = idParam(req);
    const token = app.repo.publish(o.id, req.session!.user_id, id);
    if (!token) return go(reply, `/app/schedules/${id}`);
    return go(reply, `/app/schedules/${id}?m=published`);
  });

  app.post('/schedules/:id/delete', async (req, reply) => {
    const o = org(req);
    const s = app.repo.schedule(o.id, idParam(req));
    if (s && app.repo.deleteDraft(o.id, s.id)) app.repo.audit(o.id, req.session!.user_id, 'schedule.discarded', `v${s.version}`);
    return go(reply, '/app/schedules?m=discarded');
  });

  // ── Refund pass-back ─────────────────────────────────────────────
  const worksheets = (orgId: number) => {
    const today = app.today();
    const schedules = app.repo.historicSchedules(orgId);
    const lines = new Map<number, HistLine[]>();
    for (const s of schedules)
      lines.set(s.id, app.repo.lines(s.id).map((l) => ({ ...l, basis: JSON.parse(l.basis_json) as BasisItem[] })));
    const products = app.repo.products(orgId);
    const sheets = app.repo
      .measures(orgId)
      .filter((m) => m.refundable)
      .map((m) => ({ ws: buildWorksheet(m, schedules, lines, products, today), dutyPaidCents: refundableExposure(products, [m]) }));
    return { sheets, hasHistory: schedules.length > 0 };
  };

  app.get('/refunds', async (req, reply) => {
    const { sheets, hasHistory } = worksheets(org(req).id);
    return sendHtml(reply, refundsView(viewer(app, req), sheets, hasHistory, flashFrom(req)));
  });

  app.get('/refunds/export.csv', async (req, reply) => {
    const { sheets } = worksheets(org(req).id);
    const rows: (string | number)[][] = [['measure', 'sku', 'description', 'estimated_units', 'surcharge_collected']];
    for (const { ws } of sheets) for (const s of ws.skus) rows.push([ws.measure.code, s.sku, s.description, s.units, (s.collected_cents / 100).toFixed(2)]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="refund-pass-back.csv"').send(toCsv(rows));
  });

  // ── Settings ─────────────────────────────────────────────────────
  const settingsPage = (req: FastifyRequest, reply: FastifyReply, form?: { name: string; pass_through: string; rounding: string; threshold: string; feed_mode: string }, errors: Record<string, string> = {}, code = 200) => {
    const o = org(req);
    return sendHtml(
      reply,
      settingsView(
        viewer(app, req),
        o,
        form ?? { name: o.name, pass_through: String(o.pass_through_bp / 100), rounding: String(o.rounding_cents), threshold: String(o.drift_threshold_bp / 100), feed_mode: o.feed_mode },
        errors,
        app.repo.usersByOrg(o.id),
        app.repo.auditLog(o.id, 30),
        flashFrom(req),
        {
          on: !!app.repo.userById(req.session!.user_id)?.notify_feed,
          transport: app.mailer.transport.name,
          emails: app.repo.emailsForUser(req.session!.user_id, 6),
        },
      ),
      code,
    );
  };

  app.get('/settings', async (req, reply) => settingsPage(req, reply));

  app.post('/settings/notifications', async (req, reply) => {
    const s = req.session!;
    const on = body(req).notify_feed === '1';
    app.repo.setNotifyFeed(s.user_id, on);
    app.repo.audit(s.org_id, s.user_id, on ? 'notify.subscribed' : 'notify.unsubscribed', 'rate feed emails');
    return go(reply, '/app/settings?m=nsaved#notifications');
  });

  app.post('/settings/test-email', async (req, reply) => {
    const s = req.session!;
    const minute = Math.floor(Date.now() / 60_000);
    const ok = app.mailer.enqueue({
      org_id: s.org_id,
      user_id: s.user_id,
      kind: 'test',
      to_addr: s.email,
      subject: 'Passline test email',
      text_body: `This is a test email from Passline for ${org(req).name}. If you can read it, email delivery works.`,
      html_body: `<!doctype html><p>This is a test email from Passline. If you can read it, email delivery works.</p>`,
      dedupe_key: `test:${s.user_id}:${minute}`,
    });
    if (ok) await app.mailer.flush();
    return go(reply, `/app/settings?m=${ok ? 'tsent' : 'tlimit'}#notifications`);
  });

  app.post('/settings', async (req, reply) => {
    const o = org(req);
    const b = body(req);
    const form = { name: str(b.name).trim(), pass_through: str(b.pass_through).trim(), rounding: str(b.rounding), threshold: str(b.threshold).trim(), feed_mode: str(b.feed_mode) || o.feed_mode };
    const errors: Record<string, string> = {};
    if (form.name.length < 2 || form.name.length > 120) errors.name = 'Enter your company name.';
    const pt = parseBp(form.pass_through);
    if (pt === null || pt > 15000) errors.pass_through = 'Enter a percentage from 0 to 150.';
    const rounding = Number(form.rounding);
    if (![1, 5, 10, 25, 100].includes(rounding)) errors.rounding = 'Pick a rounding option.';
    const th = parseBp(form.threshold);
    if (th === null || th > 5000) errors.threshold = 'Enter a percentage from 0 to 50.';
    if (form.feed_mode !== 'review' && form.feed_mode !== 'auto') errors.feed_mode = 'Pick how rate feed updates are handled.';
    if (Object.keys(errors).length) return settingsPage(req, reply, form, errors, 422);
    const feedMode = form.feed_mode as 'review' | 'auto';
    app.repo.updateOrg(o.id, { name: form.name, pass_through_bp: pt!, rounding_cents: rounding, drift_threshold_bp: th!, feed_mode: feedMode });
    app.repo.audit(o.id, req.session!.user_id, 'settings.updated', `pass-through ${pt! / 100}%, rounding ${rounding}¢, threshold ${th! / 100}%, feed updates ${feedMode === 'auto' ? 'applied automatically' : 'reviewed'}`);
    return go(reply, '/app/settings?m=saved');
  });
}
