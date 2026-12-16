import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, Client } from './helpers.js';

let app: FastifyInstance;
let c: Client;
beforeEach(async () => {
  app = await makeApp();
  c = new Client(app);
  await c.signup();
});
afterEach(async () => {
  await app.close();
});

const CSV = `SKU,Description,HTS,Origin,Unit Value,Unit Price,Annual Units
BOLT-1,"Hex bolt, steel",7318.15.2065,CN,10.00,30.00,1000
CHAIR-1,Office chair,9403.30.8015,VN,50.00,120.00,200
WIRE-1,Copper wire,8544.49.3080,CN,40.00,90.00,500
`;

describe('catalog', () => {
  it('imports a CSV, then updates on re-import instead of duplicating', async () => {
    let r = await c.post('/app/catalog/import', { csv: CSV });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toContain('n=3&u=0');
    r = await c.post('/app/catalog/import', { csv: CSV.replace('10.00,30.00', '12.00,30.00') });
    expect(r.headers.location).toContain('n=0&u=1'); // only the SKU that changed counts as updated
    const list = await c.get('/app/catalog');
    expect(list.body).toContain('3 SKUs');
    expect(list.body).toContain('$12.00');
  });

  it('shows import errors and imports nothing when any row is invalid', async () => {
    const r = await c.post('/app/catalog/import', { csv: CSV + 'BAD,,12,CHINA,x,1,1\n' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('Line 5');
    expect((await c.get('/app/catalog')).body).toContain('0 SKUs');
  });

  it('creates, edits, validates and deletes a SKU', async () => {
    let r = await c.post('/app/catalog/new', { sku: 'X-1', description: 'Thing', hts: '7318.15.2065', origin: 'cn', unit_value_cents: '8', unit_price_cents: '20', annual_units: '100' });
    expect(r.statusCode).toBe(303);
    const id = /catalog\/(\d+)/.exec(String(r.headers.location))![1];
    const page = await c.get(`/app/catalog/${id}`);
    expect(page.body).toContain('Section 232 steel derivatives');
    expect(page.body).toContain('Section 301 China, Lists 1–3');
    // S232 50% + S301 25% of $8 = $4 + $2
    expect(page.body).toContain('$6.00');

    r = await c.post('/app/catalog/new', { sku: 'x-1', hts: '731815', origin: 'CN', unit_value_cents: '1', unit_price_cents: '1' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('already exists');

    r = await c.post(`/app/catalog/${id}`, { sku: 'X-1', hts: '12', origin: 'China', unit_value_cents: 'abc', unit_price_cents: '1' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('Enter 6 to 10 digits');
    expect(r.body).toContain('two-letter country code');

    r = await c.post(`/app/catalog/${id}/delete`);
    expect(r.statusCode).toBe(303);
    expect((await c.get(`/app/catalog/${id}`)).statusCode).toBe(404);
  });

  it('filters by search text and status, and exports CSV', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    expect((await c.get('/app/catalog?q=chair')).body).toContain('Showing 1–1 of 1');
    expect((await c.get('/app/catalog?q=7318')).body).toContain('BOLT-1');
    expect((await c.get('/app/catalog?status=unpublished')).body).toContain('Showing 1–3 of 3');
    const csv = await c.get('/app/catalog/export.csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.split('\r\n')[0]).toContain('justified surcharge');
    expect(csv.body).toContain('BOLT-1');
  });
});

describe('schedules and drift', () => {
  async function publish(date: string, passThrough = '100', note = '') {
    const d = await c.post('/app/schedules/draft', { effective_date: date, pass_through: passThrough, note });
    expect(d.statusCode).toBe(303);
    const id = /schedules\/(\d+)/.exec(String(d.headers.location))![1]!;
    const p = await c.post(`/app/schedules/${id}/publish`);
    expect(p.statusCode).toBe(303);
    const page = await c.get(`/app/schedules/${id}`);
    const token = /\/n\/([A-Za-z0-9_-]+)/.exec(page.body)![1]!;
    return { id, token };
  }

  it('refuses to draft without SKUs and validates inputs', async () => {
    let r = await c.post('/app/schedules/draft', { effective_date: '2026-12-15', pass_through: '100' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('Add SKUs');
    await c.post('/app/catalog/import', { csv: CSV });
    r = await c.post('/app/schedules/draft', { effective_date: '2026-13-01', pass_through: '500' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('Pick an effective date');
    expect(r.body).toContain('from 0 to 150');
  });

  it('publishes a schedule with a public notice that shows basis but not costs', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    const { token } = await publish('2026-12-15', '100', 'Updated for Q1.');
    const n = await app.inject(`/n/${token}`);
    expect(n.statusCode).toBe(200);
    expect(n.headers['x-robots-tag']).toBe('noindex');
    expect(n.body).toContain('Acme Supply');
    expect(n.body).toContain('Updated for Q1.');
    expect(n.body).toContain('BOLT-1');
    expect(n.body).toContain('Section 232');
    expect(n.body).not.toContain('$10.00'); // unit customs value is private
    expect(n.body).not.toContain('$30.00'); // sell price is private
    const csv = await app.inject(`/n/${token}.csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('surcharge_per_unit');
    expect((await app.inject('/n/not-a-real-token-xxxxxxxxxxxx')).statusCode).toBe(404);
  });

  it('supersedes the previous version on publish and diffs drafts against the live schedule', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    const first = await publish('2026-12-15');
    const d = await c.post('/app/schedules/draft', { effective_date: '2026-12-15', pass_through: '50' });
    const draft = await c.get(String(d.headers.location));
    expect(draft.body).toContain('Compared with version 1');
    expect(draft.body).toMatch(/\d+ down/);
    const id = /schedules\/(\d+)/.exec(String(d.headers.location))![1];
    await c.post(`/app/schedules/${id}/publish`);
    const list = await c.get('/app/schedules');
    expect(list.body).toContain('Superseded');
    expect(list.body).toContain('Published');
    const old = await app.inject(`/n/${first.token}`);
    expect(old.body).toContain('has been superseded');
  });

  it('cannot publish twice or publish another org’s schedule', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    const { id } = await publish('2026-12-15');
    const again = await c.post(`/app/schedules/${id}/publish`);
    expect(again.headers.location).toBe(`/app/schedules/${id}`);
    const other = new Client(app);
    await other.signup();
    expect((await other.get(`/app/schedules/${id}`)).statusCode).toBe(404);
  });

  it('detects over-collection when a measure expires after publishing', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    // Published while Section 122 (10%, all origins, not stacked with 232) was in force.
    await publish('2026-06-01');
    const dash = await c.get('/app');
    expect(dash.body).toContain('Over-collecting');
    // CHAIR-1 from VN: S122 10% of $50 = $5 live; today S301-FL 10% applies (VN) → $5 justified (no drift).
    // WIRE-1 from CN: in June S301 25% + S122 10% = $14; today S301 25% + S301-FL 10% = $14 (no drift).
    // BOLT-1 from CN: 232 50% + 301 25% both dates; S122 & S301-FL excluded by 232 → no drift.
    // So with this catalog the expiry is fully offset; add a Mexican SKU that only S122 hit.
    await c.post('/app/catalog/new', { sku: 'MX-1', hts: '8467.29.0080', origin: 'MX', unit_value_cents: '100', unit_price_cents: '200', annual_units: '50' });
    await publish('2026-06-01');
    const cat = await c.get('/app/catalog?status=over');
    expect(cat.body).toContain('MX-1');
    expect(cat.body).toContain('Over-collecting');
    const dash2 = await c.get('/app');
    expect(dash2.body).toContain('$500'); // $10 × 50 units per year over-collected
  });

  it('re-evaluates drift immediately when a measure is edited', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    await publish('2026-12-15');
    expect((await c.get('/app/catalog?status=drift')).body).toContain('No SKUs match');
    const measures = await c.get('/app/measures');
    const id = /href="\/app\/measures\/(\d+)" class="mono">S301-CN-L1-3/.exec(measures.body)![1];
    const form = await c.get(`/app/measures/${id}`);
    expect(form.statusCode).toBe(200);
    const r = await c.post(`/app/measures/${id}`, {
      code: 'S301-CN-L1-3', name: 'Section 301 China, Lists 1–3', authority: 'Section 301', rate: '50',
      hts_prefixes: '8471,8473,8504,8536,8544,7318,9403,3926,8481', origins: 'CN', excluded_by: '',
      effective_from: '2018-07-06', effective_to: '', source_url: 'https://ustr.gov', notes: '',
    });
    expect(r.statusCode).toBe(303);
    const drift = await c.get('/app/catalog?status=under');
    expect(drift.body).toContain('WIRE-1');
    expect(drift.body).toContain('BOLT-1');
  });

  it('validates measure input', async () => {
    const r = await c.post('/app/measures/new', { code: '!', name: '', authority: '', rate: 'abc', origins: 'China', effective_from: '', effective_to: '2020-01-01', source_url: 'javascript:alert(1)' });
    expect(r.statusCode).toBe(422);
    for (const msg of ['Use 2–40 letters', 'Enter a name', 'legal authority', 'percentage from 0', 'two-letter codes', 'Pick a start date', 'full URL']) {
      expect(r.body).toContain(msg);
    }
  });

  it('updates settings and applies the new default to drafts', async () => {
    let r = await c.post('/app/settings', { name: 'Acme Industrial', pass_through: '80', rounding: '25', threshold: '1' });
    expect(r.statusCode).toBe(303);
    const page = await c.get('/app/schedules');
    expect(page.body).toContain('value="80"');
    r = await c.post('/app/settings', { name: 'A', pass_through: '200', rounding: '3', threshold: '99' });
    expect(r.statusCode).toBe(422);
    const s = await c.get('/app/settings');
    expect(s.body).toContain('Settings updated');
  });

  it('records an audit trail for key actions', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    await publish('2026-12-15');
    const s = await c.get('/app/settings');
    for (const a of ['Workspace created', 'Catalog imported', 'Schedule drafted', 'Schedule published']) expect(s.body).toContain(a);
  });
});

describe('refunds and change summaries', () => {
  async function publishOn(date: string) {
    const d = await c.post('/app/schedules/draft', { effective_date: date, pass_through: '100' });
    const id = /schedules\/(\d+)/.exec(String(d.headers.location))![1]!;
    await c.post(`/app/schedules/${id}/publish`);
    const page = await c.get(`/app/schedules/${id}`);
    return /\/n\/([A-Za-z0-9_-]+)/.exec(page.body)![1]!;
  }

  it('estimates surcharges collected under refundable IEEPA duties', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    let r = await c.get('/app/refunds');
    expect(r.body).toContain('IEEPA China tariff');
    expect(r.body).toContain('No published schedule was live');
    await publishOn('2025-12-01');
    await publishOn('2026-03-01');
    r = await c.get('/app/refunds');
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('Version 1');
    expect(r.body).toMatch(/Dec 1, 2025 – Feb 20, 2026/);
    const csv = await c.get('/app/refunds/export.csv');
    expect(csv.body).toContain('IEEPA-CN,BOLT-1');
  });

  it('explains what changed on the customer notice', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    await publishOn('2026-06-01');
    const token = await publishOn('2026-12-15');
    const n = await app.inject(`/n/${token}`);
    expect(n.body).toContain('What changed since version 1');
    expect(n.body).toContain('No longer applied:');
    expect(n.body).toContain('Section 122 balance-of-payments surcharge');
    expect(n.body).toContain('Newly applied:');
    expect(n.body).toContain('Section 301 forced-labor framework');
  });

  it('returns to the requested page after signing in', async () => {
    const r = await app.inject('/app/catalog?status=over');
    expect(r.headers.location).toBe('/login?next=%2Fapp%2Fcatalog%3Fstatus%3Dover');
    const fresh = new Client(app);
    await fresh.get('/login?next=%2Fapp%2Fcatalog%3Fstatus%3Dover');
    const email = 'next@acme.test';
    const s = new Client(app);
    await s.signup(email);
    const login = await fresh.post('/login', { email, password: 'a-long-password', next: '/app/catalog?status=over' });
    expect(login.headers.location).toBe('/app/catalog?status=over');
    const evil = new Client(app);
    await evil.get('/login');
    const e = await evil.post('/login', { email, password: 'a-long-password', next: 'https://evil.example' });
    expect(e.headers.location).toBe('/app');
  });
});

describe('notice delivery', () => {
  it('serves a gzip-compressed, cached notice that matches the uncompressed one', async () => {
    await c.post('/app/catalog/import', { csv: CSV });
    const d = await c.post('/app/schedules/draft', { effective_date: '2026-12-15', pass_through: '100' });
    const id = /schedules\/(\d+)/.exec(String(d.headers.location))![1];
    await c.post(`/app/schedules/${id}/publish`);
    const token = /\/n\/([A-Za-z0-9_-]+)/.exec((await c.get(`/app/schedules/${id}`)).body)![1];
    const plain = await app.inject(`/n/${token}`);
    const gz = await app.inject({ url: `/n/${token}`, headers: { 'accept-encoding': 'gzip, br' } });
    expect(gz.headers['content-encoding']).toBe('gzip');
    const { gunzipSync } = await import('node:zlib');
    expect(gunzipSync(gz.rawPayload).toString()).toBe(plain.body);
    // Renaming the company invalidates the cached notice.
    await c.post('/app/settings', { name: 'Renamed Supply Co', pass_through: '100', rounding: '1', threshold: '0.5' });
    expect((await app.inject(`/n/${token}`)).body).toContain('Renamed Supply Co');
  });
});
