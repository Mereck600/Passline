import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, Client } from './helpers.js';

let app: FastifyInstance;
beforeEach(async () => {
  app = await makeApp();
});
afterEach(async () => {
  await app.close();
});

describe('public pages', () => {
  it('serves the landing page with security headers and a computed sample table', async () => {
    const r = await app.inject('/');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.body).toContain('Tariff surcharges your customers can check');
    expect(r.body).toContain('FB-HX-0516');
    expect(r.body).not.toMatch(/<script>(?!<\/script>)/); // no inline scripts
  });

  it('serves static assets with caching and ETags', async () => {
    const r = await app.inject('/static/app.css');
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toContain('immutable');
    const again = await app.inject({ url: '/static/app.css', headers: { 'if-none-match': String(r.headers.etag) } });
    expect(again.statusCode).toBe(304);
    expect((await app.inject('/static/nope.css')).statusCode).toBe(404);
  });

  it('returns a styled 404 and a health check', async () => {
    const r = await app.inject('/does-not-exist');
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('That page doesn’t exist');
    expect((await app.inject('/healthz')).json()).toEqual({ ok: true });
  });
});

describe('signup and login', () => {
  it('creates a workspace, signs in, and seeds the measure library', async () => {
    const c = new Client(app);
    await c.signup('owner@acme.test');
    const r = await c.get('/app');
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('Set up Acme Supply');
    const m = await c.get('/app/measures');
    expect(m.body).toContain('S301-CN-L1-3');
    expect(m.body).toContain('S122-GLOBAL');
  });

  it('validates signup fields and keeps entered values', async () => {
    const c = new Client(app);
    await c.get('/signup');
    const r = await c.post('/signup', { org: 'A', name: '', email: 'bad', password: 'short' });
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain('Enter your company name.');
    expect(r.body).toContain('Enter a valid email');
    expect(r.body).toContain('Use at least 10 characters.');
    expect(r.body).toContain('value="bad"');
  });

  it('rejects duplicate emails case-insensitively', async () => {
    await new Client(app).signup('dup@acme.test');
    const c = new Client(app);
    await c.get('/signup');
    const r = await c.post('/signup', { org: 'Other', name: 'X', email: 'DUP@acme.test', password: 'a-long-password' });
    expect(r.statusCode).toBe(409);
  });

  it('rejects signup without the pre-auth CSRF token', async () => {
    const c = new Client(app);
    await c.get('/signup');
    const r = await c.post('/signup', { org: 'Acme', name: 'X', email: 'x@acme.test', password: 'a-long-password' }, { csrf: 'wrong' });
    expect(r.statusCode).toBe(403);
  });

  it('logs in with the right password only, then logs out', async () => {
    await new Client(app).signup('login@acme.test');
    const c = new Client(app);
    await c.get('/login');
    expect((await c.post('/login', { email: 'login@acme.test', password: 'nope-nope-nope' })).statusCode).toBe(401);
    expect((await c.post('/login', { email: 'nobody@acme.test', password: 'a-long-password' })).statusCode).toBe(401);
    const ok = await c.post('/login', { email: 'LOGIN@acme.test', password: 'a-long-password' });
    expect(ok.statusCode).toBe(303);
    expect((await c.get('/app')).statusCode).toBe(200);
    await c.post('/logout');
    const after = await c.get('/app');
    expect(after.statusCode).toBe(302);
    expect(after.headers.location).toContain('/login');
  });

  it('rate-limits repeated login attempts', async () => {
    const limited = await makeApp({ loginLimit: { max: 3, windowMs: 60000 } });
    const c = new Client(limited);
    await c.get('/login');
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await c.post('/login', { email: 'a@b.test', password: 'xxxxxxxxxx' })).statusCode);
    expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
    expect(codes[4]).toBe(429);
    await limited.close();
  });

  it('sets HttpOnly SameSite session cookies', async () => {
    await app.inject('/signup');
    const c = new Client(app);
    const r = await c.signup('cookie@acme.test');
    const sc = String(r.headers['set-cookie']);
    expect(sc).toMatch(/pl_s=.*HttpOnly/);
    expect(sc).toMatch(/SameSite=Lax/);
  });
});

describe('access control', () => {
  it('redirects anonymous GETs and rejects anonymous POSTs', async () => {
    const g = await app.inject('/app/catalog');
    expect(g.statusCode).toBe(302);
    const p = await app.inject({ method: 'POST', url: '/app/sample', payload: {} });
    expect(p.statusCode).toBe(401);
  });

  it('rejects state changes without a valid CSRF token', async () => {
    const c = new Client(app);
    await c.signup();
    const r = await c.post('/app/sample', {}, { csrf: 'forged' });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toContain('m=csrf');
    expect((await c.get('/app')).body).toContain('Set up'); // sample not loaded
  });

  it('blocks cross-origin POSTs', async () => {
    const c = new Client(app);
    await c.signup();
    const r = await c.post('/app/sample', {}, { headers: { origin: 'https://evil.example', host: 'localhost:80' } });
    expect(r.statusCode).toBe(403);
  });

  it('isolates tenants: one org cannot read or modify another org’s data', async () => {
    const a = new Client(app);
    await a.signup('a@a.test', 'Alpha');
    await a.post('/app/sample');
    const b = new Client(app);
    await b.signup('b@b.test', 'Beta');
    const aCatalog = await a.get('/app/catalog');
    const firstId = /\/app\/catalog\/(\d+)/.exec(aCatalog.body)![1];
    expect((await b.get(`/app/catalog/${firstId}`)).statusCode).toBe(404);
    expect((await b.post(`/app/catalog/${firstId}/delete`)).statusCode).toBe(404);
    expect((await a.get(`/app/catalog/${firstId}`)).statusCode).toBe(200);
    expect((await b.get('/app/catalog')).body).toContain('0 SKUs');
    const aMeasure = /\/app\/measures\/(\d+)/.exec((await a.get('/app/measures')).body)![1];
    expect((await b.get(`/app/measures/${aMeasure}`)).statusCode).toBe(404);
  });
});
