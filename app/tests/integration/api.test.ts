import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, Client } from './helpers.js';
import { Versioning } from '../../src/api/versions.js';
import { ROUTES } from '../../src/api/routes.js';
import * as S from '../../src/api/schemas.js';
import { z } from 'zod';

let app: FastifyInstance;
afterEach(async () => {
  await app?.close();
});

/** A signed-up workspace with the sample catalog and API keys of both kinds. */
async function setup(opts: Parameters<typeof makeApp>[0] = {}) {
  app = await makeApp(opts);
  const c = new Client(app);
  await c.signup();
  await c.post('/app/sample');
  const make = async (name: string, scope: 'read' | 'write') => {
    const r = await c.post('/app/developers/keys', { name, scope });
    expect(r.statusCode).toBe(200);
    return /id="new-key" readonly value="(pl_live_[\w-]+)"/.exec(r.body)![1]!;
  };
  return { c, write: await make('ERP sync', 'write'), read: await make('BI export', 'read') };
}

const call = (method: string, url: string, key: string | null, opts: { body?: unknown; headers?: Record<string, string>; csv?: string } = {}) =>
  app.inject({
    method: method as 'GET',
    url,
    headers: {
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(opts.csv !== undefined ? { 'content-type': 'text/csv' } : {}),
      ...opts.headers,
    },
    payload: opts.csv ?? (opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)),
  });

const errorOf = (r: { json: () => unknown }) => S.errorResource.parse(r.json()).error;
const sku = (over: Record<string, unknown> = {}) => ({ sku: 'NEW-1', hts: '7318.15.2065', origin: 'CN', unit_value_cents: 900, unit_price_cents: 2450, annual_units: 1200, ...over });

describe('authentication and access', () => {
  it('requires a key, rejects bad or revoked keys, and ignores session cookies', async () => {
    const { c, read } = await setup();
    let r = await call('GET', '/api/v1/skus', null);
    expect(r.statusCode).toBe(401);
    expect(errorOf(r)).toMatchObject({ type: 'authentication_error', code: 'authentication_required' });
    expect(errorOf(r).fix).toContain('Authorization: Bearer');
    expect(r.headers['request-id']).toMatch(/^req_/);
    expect(errorOf(r).request_id).toBe(r.headers['request-id']);

    // A signed-in browser session is not an API credential (no CSRF through the API).
    r = await app.inject({ method: 'GET', url: '/api/v1/skus', cookies: c.cookies });
    expect(r.statusCode).toBe(401);

    r = await call('GET', '/api/v1/skus', 'pl_live_' + 'x'.repeat(32));
    expect(errorOf(r).code).toBe('api_key_invalid');
    r = await call('GET', '/api/v1/skus', null, { headers: { authorization: 'Token abc' } });
    expect(errorOf(r).message).toContain('Bearer');

    // HTTP Basic with the key as username.
    r = await call('GET', '/api/v1/skus?limit=1', null, { headers: { authorization: `Basic ${Buffer.from(`${read}:`).toString('base64')}` } });
    expect(r.statusCode).toBe(200);

    const page = await c.get('/app/developers');
    const id = /action="\/app\/developers\/keys\/(\d+)\/revoke"[\s\S]*?BI export|BI export[\s\S]*?action="\/app\/developers\/keys\/(\d+)\/revoke"/.exec(page.body)!;
    await c.post(`/app/developers/keys/${id[1] ?? id[2]}/revoke`);
    r = await call('GET', '/api/v1/skus', read);
    expect(errorOf(r).code).toBe('api_key_revoked');
  });

  it('shows a new key once and never again', async () => {
    const { c, read } = await setup();
    const page = await c.get('/app/developers');
    expect(page.body).toContain(read.slice(0, 12));
    expect(page.body).not.toContain(read);
    expect(page.headers['cache-control']).toBe('no-store');
  });

  it('keeps read-only keys away from writes', async () => {
    const { read } = await setup();
    const r = await call('POST', '/api/v1/skus/batch', read, { body: { skus: [sku()] } });
    expect(r.statusCode).toBe(403);
    expect(errorOf(r)).toMatchObject({ type: 'permission_error', code: 'permission_denied' });
  });

  it('scopes every key to its own workspace', async () => {
    const { write } = await setup();
    const other = new Client(app);
    await other.signup();
    const r = await other.post('/app/developers/keys', { name: 'Other', scope: 'read' });
    const otherKey = /value="(pl_live_[\w-]+)"/.exec(r.body)![1]!;
    expect((await call('GET', '/api/v1/skus/FB-HX-0516', otherKey)).statusCode).toBe(404);
    expect((await call('GET', '/api/v1/skus/FB-HX-0516', write)).statusCode).toBe(200);
  });

  it('rate-limits failed authentication by IP', async () => {
    await setup({ api: { limits: { authFailures: { max: 3, windowMs: 60_000 } } } });
    for (let i = 0; i < 3; i++) expect((await call('GET', '/api/v1/skus', 'pl_live_' + 'y'.repeat(30))).statusCode).toBe(401);
    const r = await call('GET', '/api/v1/skus', 'pl_live_' + 'y'.repeat(30));
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toBe('60');
  });
});

describe('reading data', () => {
  it('pages through the whole catalog with cursors, without gaps or repeats', async () => {
    const { read } = await setup();
    const seen: string[] = [];
    let cursor = '';
    for (let i = 0; i < 20; i++) {
      const r = await call('GET', `/api/v1/skus?limit=7${cursor ? `&cursor=${cursor}` : ''}`, read);
      expect(r.statusCode).toBe(200);
      const body = S.listOf(S.skuResource).parse(r.json());
      seen.push(...body.data.map((s) => s.sku));
      if (!body.has_more) break;
      cursor = body.next_cursor!;
    }
    expect(seen).toHaveLength(36);
    expect(new Set(seen).size).toBe(36);
    expect([...seen]).toEqual([...seen].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  });

  it('returns each SKU with its evaluation, matching the app', async () => {
    const { read } = await setup();
    const r = await call('GET', '/api/v1/skus/fb-hx-0516', read);
    const s = S.skuResource.parse(r.json());
    expect(s).toMatchObject({ sku: 'FB-HX-0516', unit_value_cents: 640 });
    expect(s.evaluation.duty_cents).toBe(480); // Section 232 $3.20 + Section 301 $1.60
    expect(s.evaluation.measures.map((m) => m.code).sort()).toEqual(['S232-STEEL', 'S301-CN-L1-3']);
    expect(s.evaluation.excluded).toEqual([{ code: 'S301-FL', reason: 'Not stacked with Section 232' }]);
    expect(r.headers['passline-version']).toBe('2026-12-16');
    expect(r.headers['ratelimit-limit']).toBe('300');
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('filters by updated_since for incremental sync', async () => {
    const { read, write } = await setup();
    const future = new Date(Date.now() + 3600_000).toISOString();
    let r = await call('GET', `/api/v1/skus?updated_since=${encodeURIComponent(future)}`, read);
    expect(r.json().data).toEqual([]);
    const before = new Date(Date.now() - 2000).toISOString();
    app.repo.db.prepare(`UPDATE products SET updated_at = '2026-01-01 00:00:00'`).run();
    await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] } });
    r = await call('GET', `/api/v1/skus?updated_since=${encodeURIComponent(before)}`, read);
    expect(r.json().data.map((s: { sku: string }) => s.sku)).toEqual(['NEW-1']);
    expect(errorOf(await call('GET', '/api/v1/skus?updated_since=yesterday', read))).toMatchObject({ code: 'parameter_invalid', param: 'updated_since' });
  });

  it('serves measures, schedules, lines, drift and summary in their documented shapes', async () => {
    const { c, read } = await setup();
    await c.post('/app/schedules/draft', { effective_date: '2026-06-01', pass_through: '100', note: '' });
    const id = /\/app\/schedules\/(\d+)/.exec((await c.get('/app/schedules')).body)![1];
    await c.post(`/app/schedules/${id}/publish`);

    S.listOf(S.measureResource).parse((await call('GET', '/api/v1/measures', read)).json());
    const schedules = S.listOf(S.scheduleResource).parse((await call('GET', '/api/v1/schedules', read)).json());
    expect(schedules.data[0]).toMatchObject({ version: 1, status: 'published' });
    expect(schedules.data[0]!.notice_url).toMatch(/\/n\/[\w-]+$/);
    const live = S.scheduleResource.parse((await call('GET', '/api/v1/schedules/live', read)).json());
    expect(live.line_count).toBe(36);
    const lines = S.listOf(S.scheduleLineResource).parse((await call('GET', '/api/v1/schedules/live/lines?limit=500', read)).json());
    expect(lines.data).toHaveLength(36);
    expect(lines.has_more).toBe(false);

    // The June schedule still carries Section 122, which expired in July: over-collection.
    const drift = S.listOf(S.driftItemResource).parse((await call('GET', '/api/v1/drift?status=over', read)).json());
    expect(drift.data.length).toBeGreaterThan(0);
    const impacts = drift.data.map((d) => Math.abs(d.annual_impact_cents));
    expect(impacts).toEqual([...impacts].sort((a, b) => b - a));
    const summary = S.summaryResource.parse((await call('GET', '/api/v1/summary', read)).json());
    expect(summary).toMatchObject({ sku_count: 36, live_schedule_version: 1 });
    expect(summary.over.count).toBe(drift.data.length);

    expect(errorOf(await call('GET', '/api/v1/schedules/99', read))).toMatchObject({ code: 'resource_missing', param: 'version' });
  });

  it('expires drift cursors when the data changes mid-way', async () => {
    const { read, write } = await setup();
    const first = (await call('GET', '/api/v1/drift?limit=2', read)).json();
    expect(first.has_more).toBe(true);
    await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] } });
    const r = await call('GET', `/api/v1/drift?limit=2&cursor=${first.next_cursor}`, read);
    expect(errorOf(r)).toMatchObject({ code: 'cursor_expired', param: 'cursor' });
  });

  it('rejects malformed and cross-list cursors', async () => {
    const { read } = await setup();
    const measuresPage = (await call('GET', '/api/v1/measures?limit=1', read)).json();
    expect(errorOf(await call('GET', `/api/v1/skus?cursor=${measuresPage.next_cursor}`, read)).code).toBe('cursor_invalid');
    expect(errorOf(await call('GET', '/api/v1/skus?cursor=%%%', read)).code).toBe('cursor_invalid');
  });
});

describe('validation errors explain what to fix', () => {
  it('rejects unknown and invalid query parameters', async () => {
    const { read } = await setup();
    let e = errorOf(await call('GET', '/api/v1/skus?limt=5', read));
    expect(e).toMatchObject({ code: 'parameter_unknown', param: 'limt', message: 'Unknown query parameter: limt.' });
    e = errorOf(await call('GET', '/api/v1/skus?limit=5000', read));
    expect(e).toMatchObject({ code: 'parameter_invalid', param: 'limit' });
    expect(e.doc_url).toMatch(/\/docs\/api#error-parameter-invalid$/);
    e = errorOf(await call('GET', '/api/v1/summary?x=1', read));
    expect(e.code).toBe('parameter_unknown');
  });

  it('lists every invalid upload row and saves nothing', async () => {
    const { write } = await setup();
    const r = await call('POST', '/api/v1/skus/batch', write, {
      body: { skus: [sku(), sku({ sku: 'B', hts: '12' }), sku({ sku: 'C', origin: 'China', unit_value_cents: 6.4 }), sku({ sku: 'nEw-1' })] },
    });
    expect(r.statusCode).toBe(422);
    const e = errorOf(r);
    expect(e.code).toBe('import_invalid');
    expect(e.errors!.map((x) => x.param)).toEqual(['skus[1].hts', 'skus[2].origin', 'skus[2].unit_value_cents']);
    expect(e.errors![2]!.message).toContain('640 for $6.40');
    expect(e.message).toMatch(/^2 uploaded rows are invalid\. Nothing was saved\./);
    // Duplicates are caught after field checks pass.
    const dup = errorOf(await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku(), sku({ sku: 'nEw-1' })] } }));
    expect(dup.errors).toEqual([{ param: 'skus[1].sku', message: 'duplicates skus[0].sku ("nEw-1"); send each SKU once' }]);
    expect((await call('GET', '/api/v1/skus/NEW-1', write)).statusCode).toBe(404);
  });

  it('reports bad JSON, wrong content types, unknown fields, bodies where none belong and unknown routes', async () => {
    const { write, read } = await setup();
    expect(errorOf(await call('POST', '/api/v1/skus/batch', write, { body: '{"skus": [' })).code).toBe('body_invalid_json');
    expect(errorOf(await call('POST', '/api/v1/skus/batch', write, { csv: 'a,b' })).code).toBe('unsupported_media_type');
    expect(errorOf(await call('POST', '/api/v1/skus/import', write, { body: {} })).code).toBe('unsupported_media_type');
    expect(errorOf(await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku({ colour: 'red' })] } }))).toMatchObject({ code: 'parameter_unknown', param: 'skus[0].colour' });
    expect(errorOf(await call('DELETE', '/api/v1/skus/FB-HX-0516', write, { body: { x: 1 } })).code).toBe('parameter_unknown');
    const r = await call('GET', '/api/v1/skuz', read);
    expect(r.statusCode).toBe(404);
    expect(errorOf(r).code).toBe('route_not_found');
  });

  it('never leaks internals on unexpected errors', async () => {
    const { read } = await setup();
    app.repo.productsPage = () => {
      throw new Error('SQLITE_CORRUPT: secret path /data/passline.db');
    };
    const r = await call('GET', '/api/v1/skus', read);
    expect(r.statusCode).toBe(500);
    expect(errorOf(r).code).toBe('internal_error');
    expect(r.body).not.toContain('SQLITE');
    expect(r.body).not.toContain('passline.db');
  });
});

describe('uploads', () => {
  it('previews with dry_run, then applies the same plan; unchanged rows are not rewritten', async () => {
    const { write, read } = await setup();
    const body = { skus: [sku(), sku({ sku: 'fb-hx-0516', description: 'Hex bolt, grade 8, 5/16" × 1", box of 100', hts: '7318152065', unit_value_cents: 640, unit_price_cents: 1990, annual_units: 4200 })] };
    const dry = S.importResultResource.parse((await call('POST', '/api/v1/skus/batch', write, { body: { ...body, dry_run: true } })).json());
    expect(dry).toMatchObject({ dry_run: true, created: 1, updated: 1, unchanged: 0 });
    expect(dry.changes.find((x) => x.action === 'update')!.changed_fields).toEqual(['sku', 'unit_price_cents']);
    expect(dry.changes.find((x) => x.action === 'create')).toMatchObject({ justified_surcharge_after_cents: 675, justified_surcharge_before_cents: null });
    expect(dry.impact.annual_justified_delta_cents).toBe(675 * 1200);
    expect((await call('GET', '/api/v1/skus/NEW-1', read)).statusCode).toBe(404);

    const real = S.importResultResource.parse((await call('POST', '/api/v1/skus/batch', write, { body })).json());
    expect({ ...real, dry_run: true }).toEqual(dry);
    expect((await call('GET', '/api/v1/skus/NEW-1', read)).statusCode).toBe(200);
    const again = (await call('POST', '/api/v1/skus/batch', write, { body })).json();
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 2, changes: [] });
  });

  it('imports CSV with line-numbered errors', async () => {
    const { write } = await setup();
    const csv = 'sku,hts,origin,unit value,unit price\nCSV-1,8536.20.0040,CN,5,12\nCSV-2,12,China,x,1\n';
    const bad = errorOf(await call('POST', '/api/v1/skus/import', write, { csv }));
    expect(bad).toMatchObject({ code: 'import_invalid', errors: [{ param: 'line 3' }] });
    const ok = (await call('POST', '/api/v1/skus/import?dry_run=true', write, { csv: csv.split('\n').slice(0, 2).join('\n') })).json();
    expect(ok).toMatchObject({ object: 'import_result', dry_run: true, created: 1 });
  });

  it('deletes SKUs and records API writes in the activity log', async () => {
    const { c, write } = await setup();
    const r = await call('DELETE', '/api/v1/skus/fb-hx-0516', write);
    expect(r.json()).toEqual({ object: 'sku', sku: 'FB-HX-0516', deleted: true });
    expect(errorOf(await call('DELETE', '/api/v1/skus/fb-hx-0516', write)).code).toBe('resource_missing');
    expect((await c.get('/app/settings')).body).toContain('FB-HX-0516 · API key “ERP sync”');
  });
});

describe('safe retries', () => {
  it('replays the original response for a repeated Idempotency-Key and refuses reuse with another request', async () => {
    const { write } = await setup();
    const h = { 'idempotency-key': 'upload-2026-12-16-0001' };
    const first = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] }, headers: h });
    expect(first.json()).toMatchObject({ created: 1 });
    const retry = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] }, headers: h });
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.json()).toEqual(first.json()); // says "created", not "unchanged": the retry changed nothing
    const reused = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku({ unit_price_cents: 1 })] }, headers: h });
    expect(reused.statusCode).toBe(422);
    expect(errorOf(reused)).toMatchObject({ type: 'idempotency_error', code: 'idempotency_key_reused' });
    // The original result is still what a true retry gets.
    expect((await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] }, headers: h })).json()).toEqual(first.json());
    expect(errorOf(await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()] }, headers: { 'idempotency-key': 'short' } })).code).toBe('idempotency_key_invalid');
  });

  it('remembers client errors but not rate limits', async () => {
    const { write } = await setup();
    const h = { 'idempotency-key': 'bad-upload-000001' };
    const a = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku({ hts: '1' })] }, headers: h });
    const b = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku({ hts: '1' })] }, headers: h });
    expect(b.headers['idempotent-replayed']).toBe('true');
    expect(b.json()).toEqual(a.json());
  });
});

describe('rate limits and timeouts', () => {
  it('limits requests per key with standard headers and a structured 429', async () => {
    const { read, write } = await setup({ api: { limits: { requests: { max: 3, windowMs: 60_000 } } } });
    for (let i = 0; i < 3; i++) expect((await call('GET', '/api/v1/summary', read)).statusCode).toBe(200);
    const r = await call('GET', '/api/v1/summary', read);
    expect(r.statusCode).toBe(429);
    expect(r.headers['ratelimit-remaining']).toBe('0');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expect(errorOf(r)).toMatchObject({ type: 'rate_limit_error', code: 'rate_limited' });
    expect((await call('GET', '/api/v1/summary', write)).statusCode).toBe(200); // per key, not global
  });

  it('limits writes separately', async () => {
    const { write } = await setup({ api: { limits: { writes: { max: 1, windowMs: 60_000 } } } });
    expect((await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()], dry_run: true } })).statusCode).toBe(200);
    const r = await call('POST', '/api/v1/skus/batch', write, { body: { skus: [sku()], dry_run: true } });
    expect(errorOf(r).fix).toContain('Batch SKU changes');
    expect((await call('GET', '/api/v1/summary', write)).statusCode).toBe(200);
  });

  it('answers with request_timeout when a handler runs too long', async () => {
    const { read } = await setup({ api: { timeoutMs: 20 } });
    const route = ROUTES.find((r) => r.operationId === 'getSummary')!;
    const original = route.handler;
    route.handler = () => new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const r = await call('GET', '/api/v1/summary', read);
      expect(r.statusCode).toBe(503);
      expect(errorOf(r).code).toBe('request_timeout');
    } finally {
      route.handler = original;
    }
  });
});

describe('versioning', () => {
  // A hypothetical future version that renames unit_price_cents to price_cents.
  const future = () =>
    new Versioning({ version: '2026-12-16', description: 'First version.' }, [
      {
        version: '2027-03-01',
        description: 'unit_price_cents is renamed price_cents.',
        responses: {
          sku: ({ price_cents, ...rest }) => ({ ...rest, unit_price_cents: price_cents }),
        },
        requests: {
          sku_upload: (b) => ({ ...b, skus: (b.skus as Record<string, unknown>[]).map(({ unit_price_cents, ...r }) => ({ ...r, price_cents: unit_price_cents })) }),
        },
      },
    ]);

  it('translates requests and responses for clients pinned to older versions', () => {
    const v = future();
    expect(v.latest).toBe('2027-03-01');
    const canonical = { object: 'sku', sku: 'A', price_cents: 100 };
    expect(v.toVersion('sku', canonical, '2026-12-16')).toEqual({ object: 'sku', sku: 'A', unit_price_cents: 100 });
    expect(v.toVersion('sku', canonical, '2027-03-01')).toBe(canonical);
    expect(v.fromVersion('sku_upload', { skus: [{ sku: 'A', unit_price_cents: 5 }] }, '2026-12-16')).toEqual({ skus: [{ sku: 'A', price_cents: 5 }] });
    expect(canonical).toEqual({ object: 'sku', sku: 'A', price_cents: 100 }); // inputs are never mutated
    expect(v.changelog().map((c) => c.version)).toEqual(['2027-03-01', '2026-12-16']);
    expect(() => new Versioning({ version: '2026-12-16', description: '' }, [{ version: '2026-01-01', description: '' }])).toThrow();
  });

  it('pins keys to their version and honours the Passline-Version header', async () => {
    const { read } = await setup({ api: { versions: new Versioning({ version: '2026-12-16', description: 'First.' }) } });
    let r = await call('GET', '/api/v1/skus?limit=1', read, { headers: { 'passline-version': '2026-12-16' } });
    expect(r.headers['passline-version']).toBe('2026-12-16');
    r = await call('GET', '/api/v1/skus?limit=1', read, { headers: { 'passline-version': '2030-01-01' } });
    expect(errorOf(r)).toMatchObject({ code: 'version_unknown' });
    expect(errorOf(r).message).toContain('Supported versions: 2026-12-16');
  });
});

describe('request log and docs', () => {
  it('logs requests for the developers page, with errors filterable', async () => {
    const { c, read } = await setup();
    await call('GET', '/api/v1/skus?limit=1', read);
    await call('GET', '/api/v1/skus/NOPE', read);
    const page = await c.get('/app/developers');
    expect(page.body).toContain('GET /api/v1/skus/NOPE');
    expect(page.body).toContain('resource_missing');
    const errorsOnly = await c.get('/app/developers?log=errors');
    expect(errorsOnly.body).toContain('/api/v1/skus/NOPE');
    expect(errorsOnly.body).not.toMatch(/GET \/api\/v1\/skus<\/td>/);
  });

  it('publishes an OpenAPI document covering every route, publicly', async () => {
    await setup();
    const r = await app.inject('/api/v1/openapi.json');
    expect(r.statusCode).toBe(200);
    const spec = r.json();
    expect(spec.openapi).toBe('3.1.0');
    for (const route of ROUTES) {
      const op = spec.paths[`/api/v1${route.path.replace(/:(\w+)/g, '{$1}')}`][route.method.toLowerCase()];
      expect(op.operationId).toBe(route.operationId);
      expect(op.responses['429']).toBeDefined();
    }
    expect(spec['x-error-codes'].import_invalid.status).toBe(422);
  });

  it('every resource schema in the table is a zod schema the docs can render', () => {
    for (const r of ROUTES) expect(() => z.toJSONSchema(r.schema)).not.toThrow();
  });
});
