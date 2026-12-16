import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { gunzipSync } from 'node:zlib';
import { makeApp, Client } from './helpers.js';
import { DOCS } from '../../src/web/views/docs-content.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});

describe('public documentation', () => {
  it('serves the docs home without signing in, linking every article', async () => {
    const r = await app.inject({ method: 'GET', url: '/docs' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.headers['cache-control']).toBe('public, max-age=300');
    expect(r.body).toContain('<h1>Passline documentation</h1>');
    expect(r.body).not.toContain('noindex');
    for (const d of DOCS) expect(r.body).toContain(`href="/docs/${d.slug}"`);
  });

  it('serves every article with its sections, one h1 and no inline scripts', async () => {
    for (const d of DOCS) {
      const r = await app.inject({ method: 'GET', url: `/docs/${d.slug}` });
      expect(r.statusCode, d.slug).toBe(200);
      expect(r.body.match(/<h1[ >]/g)).toHaveLength(1);
      expect(r.body).toContain('aria-current="page">' + d.title.replace(/&/g, '&amp;'));
      for (const s of d.sections) expect(r.body, `${d.slug}#${s.id}`).toContain(`id="${s.id}"`);
      expect(r.body).not.toMatch(/<script(?![^>]*\bsrc=)/);
    }
  });

  it('sends gzip when the client accepts it', async () => {
    const r = await app.inject({ method: 'GET', url: '/docs/getting-started', headers: { 'accept-encoding': 'gzip, br' } });
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(r.rawPayload).toString('utf8')).toContain('Quick start');
  });

  it('returns 404 for unknown pages', async () => {
    const r = await app.inject({ method: 'GET', url: '/docs/not-a-page' });
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('href="/docs"');
  });

  it('searches and escapes the query', async () => {
    const r = await app.inject({ method: 'GET', url: '/docs/search?q=rounding' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('href="/docs/calculations#');
    expect(r.body).toContain('<mark>');
    const x = await app.inject({ method: 'GET', url: `/docs/search?q=${encodeURIComponent('"><script>alert(1)</script>')}` });
    expect(x.statusCode).toBe(200);
    expect(x.body).not.toContain('<script>alert(1)');
    expect(x.body).toContain('No sections match');
    const empty = await app.inject({ method: 'GET', url: '/docs/search' });
    expect(empty.statusCode).toBe(200);
  });

  it('is linked from the marketing site and from inside the app', async () => {
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(home.body).toContain('href="/docs"');
    const c = new Client(app);
    await c.signup();
    const r = await c.get('/app');
    expect(r.body).toContain('class="who-help" href="/docs"');
    // Signed-in users can read the docs too.
    expect((await c.get('/docs/drift')).statusCode).toBe(200);
  });

  it('shows sign-in links to visitors and a way back to the dashboard to signed-in users', async () => {
    const out = await app.inject({ method: 'GET', url: '/docs/drift' });
    expect(out.body).toContain('href="/login"');
    expect(out.body).toContain('Start Free Trial');
    expect(out.body).not.toContain('Back to Dashboard');
    expect(out.headers.vary).toContain('cookie');

    const c = new Client(app);
    await c.signup();
    for (const url of ['/docs', '/docs/drift', '/docs/search?q=drift']) {
      const r = await c.get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).toContain('<a class="btn btn-primary btn-sm" href="/app">Back to Dashboard</a>');
      expect(r.body, url).not.toContain('href="/login"');
      expect(r.body, url).not.toContain('Start Free Trial');
      expect(r.headers['cache-control'], url).toBe('private, no-cache');
      expect(r.headers.vary, url).toContain('cookie');
    }

    // After signing out, the public header comes back.
    await c.post('/logout');
    const after = await c.get('/docs/drift');
    expect(after.body).toContain('href="/login"');
    expect(after.body).not.toContain('Back to Dashboard');
  });

  it('is not blocked by robots.txt', async () => {
    const r = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(r.body).not.toMatch(/Disallow: \/docs/);
  });
});
