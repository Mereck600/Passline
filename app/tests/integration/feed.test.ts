import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, Client } from './helpers.js';
import { MEASURE_LIBRARY } from '../../src/db/seed.js';
import { FeedService } from '../../src/services/feed.js';

const FEED_URL = 'https://feed.example.test/rates.json';

/** Library with: List 4A raised 7.5% → 15%, a new copper measure, and the scenario measure dropped. */
const nextLibrary = () => [
  ...MEASURE_LIBRARY.filter((m) => m.code !== 'SCN-EXCAP').map((m) => (m.code === 'S301-CN-L4A' ? { ...m, rate_bp: 1500 } : m)),
  {
    code: 'S232-COPPER', name: 'Section 232 copper', authority: 'Section 232', rate_bp: 5000, hts_prefixes: '7411,8544',
    origins: '*', excluded_by: '', effective_from: '2026-08-01', effective_to: null, refundable: 0,
    source_url: 'https://www.cbp.gov/trade', notes: '',
  },
];

const frResponse = {
  results: [
    {
      document_number: '2026-30001', title: 'Notice of Modification <script>alert(1)</script>', html_url: 'https://www.federalregister.gov/documents/2026/12/14/2026-30001/x',
      publication_date: '2026-12-14', effective_on: '2027-01-01', type: 'Notice', abstract: 'USTR modifies the Section 301 action, imposing additional duties on products of China classified in heading 7318.',
      agencies: [{ name: 'Trade Representative, Office of United States' }],
    },
    { document_number: 'bad', title: 'Bad link', html_url: 'https://evil.example/x', publication_date: '2026-12-14' },
  ],
};

let feedBody: unknown;
let feedStatus = 200;
let frCalls = 0;
const fakeFetch = async (url: string) => {
  if (url.startsWith('https://www.federalregister.gov/')) {
    frCalls++;
    return new Response(JSON.stringify(frResponse), { status: 200 });
  }
  if (url === FEED_URL) return new Response(typeof feedBody === 'string' ? feedBody : JSON.stringify(feedBody), { status: feedStatus });
  throw new Error(`unexpected fetch ${url}`);
};

let app: FastifyInstance;
beforeEach(async () => {
  feedBody = { format: 'passline-rate-feed', version: 1, measures: MEASURE_LIBRARY };
  feedStatus = 200;
  frCalls = 0;
  app = await makeApp({ feed: { url: FEED_URL, fetch: fakeFetch, notices: true, manualCooldownSeconds: 0 } });
});
afterEach(async () => {
  await app.close();
});

async function signedInWithCatalog() {
  const c = new Client(app);
  await c.signup();
  await c.post('/app/sample');
  return c;
}

describe('rate feed sync', () => {
  it('starts with the library already in sync: nothing pending', async () => {
    const c = await signedInWithCatalog();
    const r = await app.feed.sync('test');
    expect(r).toMatchObject({ status: 'ok', added: 0, changed: 0, withdrawn: 0, notices: 1 });
    const page = await c.get('/app/feed');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Every measure from the feed matches your workspace');
    expect(page.body).toContain('Rate feed at feed.example.test');
    expect((await c.get('/app')).body).not.toContain('rate feed update');
  });

  it('turns feed changes into reviewable updates with catalog impact', async () => {
    const c = await signedInWithCatalog();
    feedBody = { format: 'passline-rate-feed', version: 1, measures: nextLibrary() };
    const r = await app.feed.sync('test');
    expect(r).toMatchObject({ status: 'ok', added: 1, changed: 1, withdrawn: 1 });

    const overview = await c.get('/app');
    expect(overview.body).toContain('3 rate feed updates are waiting.');

    const page = await c.get('/app/feed');
    expect(page.body).toContain('S301-CN-L4A');
    expect(page.body).toMatch(/7\.5%<\/td><td><strong>15%/);
    // SF-BT-0009 (CN boot, HTS 6402, $24 value, 900/yr): duty $1.80 → $3.60, so +$1,620 a year.
    expect(page.body).toContain('<strong>1 SKU</strong> changes today');
    expect(page.body).toContain('+$1,620');
    expect(page.body).toContain('S232-COPPER');
    expect(page.body).toContain('Remove Measure');
    expect(page.body).toContain('Accept All (3)');
    // Notices are escaped and unsafe links dropped.
    expect(page.body).toContain('Notice of Modification &lt;script&gt;');
    expect(page.body).not.toContain('evil.example');
  });

  it('applies, ignores and removes updates, and records each in the activity log', async () => {
    const c = await signedInWithCatalog();
    feedBody = { format: 'passline-rate-feed', version: 1, measures: nextLibrary() };
    await app.feed.sync('test');

    let r = await c.post('/app/feed/apply', { code: 'S301-CN-L4A' });
    expect(r.headers.location).toBe('/app/feed?m=fapplied&n=1');
    const measures = await c.get('/app/measures');
    expect(measures.body).toMatch(/S301-CN-L4A[\s\S]*?15%/);
    expect(measures.body).toContain('2 updates are waiting for review.');

    r = await c.post('/app/feed/dismiss', { code: 'SCN-EXCAP' });
    expect(r.headers.location).toBe('/app/feed?m=fdismissed');
    await app.feed.sync('test'); // same document again: the ignored revision is not re-offered
    expect(app.feed.pending(orgIdOf(c)).map((u) => u.code)).toEqual(['S232-COPPER']);

    r = await c.post('/app/feed/apply', { code: 'S232-COPPER' });
    expect(r.headers.location).toBe('/app/feed?m=fapplied&n=1');
    expect((await c.get('/app/feed')).body).toContain('Every measure from the feed matches');
    expect((await c.get('/app/measures')).body).toContain('S232-COPPER');

    const settings = await c.get('/app/settings');
    expect(settings.body).toContain('Rate feed change accepted');
    expect(settings.body).toContain('rate 7.5% → 15%');
    expect(settings.body).toContain('Rate feed update ignored');
    expect(settings.body).toContain('Measure added from rate feed');

    // Unknown codes are a no-op.
    expect((await c.post('/app/feed/apply', { code: 'NOPE' })).headers.location).toBe('/app/feed?m=fnone');
    expect((await c.post('/app/feed/dismiss', { code: 'NOPE' })).headers.location).toBe('/app/feed?m=fnone');
  });

  it('accept all removes withdrawn measures too', async () => {
    const c = await signedInWithCatalog();
    feedBody = { format: 'passline-rate-feed', version: 1, measures: nextLibrary() };
    await app.feed.sync('test');
    const r = await c.post('/app/feed/apply', { all: '1' });
    expect(r.headers.location).toBe('/app/feed?m=fapplied&n=3');
    const m = await c.get('/app/measures');
    expect(m.body).not.toContain('SCN-EXCAP');
    expect(m.body).toContain('S232-COPPER');
  });

  it('keeps local edits and shows them against later feed changes', async () => {
    const c = await signedInWithCatalog();
    const id = /href="\/app\/measures\/(\d+)" class="mono">S122-GLOBAL/.exec((await c.get('/app/measures')).body)![1];
    const form = await c.get(`/app/measures/${id}`);
    expect(form.body).toContain('This measure comes from the');
    const fields = Object.fromEntries([...form.body.matchAll(/name="(\w+)" type="[^"]+" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
    await c.post(`/app/measures/${id}`, { ...fields, rate: '12', notes: '' });
    await app.feed.sync('test');
    expect(app.feed.pending(orgIdOf(c))).toEqual([]); // the edit is not reverted

    feedBody = { format: 'passline-rate-feed', version: 1, measures: MEASURE_LIBRARY.map((m) => (m.code === 'S122-GLOBAL' ? { ...m, rate_bp: 1500 } : m)) };
    await app.feed.sync('test');
    const page = await c.get('/app/feed');
    expect(page.body).toMatch(/Rate<\/th><td>12%<\/td><td><strong>15%/);
  });

  it('deleting a feed measure does not bring it back as new until the feed changes it', async () => {
    const c = await signedInWithCatalog();
    const id = /href="\/app\/measures\/(\d+)" class="mono">S301-FL/.exec((await c.get('/app/measures')).body)![1];
    await c.post(`/app/measures/${id}/delete`);
    await app.feed.sync('test');
    expect(app.feed.pending(orgIdOf(c))).toEqual([]);
    feedBody = { format: 'passline-rate-feed', version: 1, measures: MEASURE_LIBRARY.map((m) => (m.code === 'S301-FL' ? { ...m, rate_bp: 2000 } : m)) };
    await app.feed.sync('test');
    expect(app.feed.pending(orgIdOf(c)).map((u) => [u.kind, u.code])).toEqual([['new', 'S301-FL']]);
  });

  it('rejects a bad feed without touching the library, and reports the failure', async () => {
    const c = await signedInWithCatalog();
    for (const [body, status, re] of [
      [{ format: 'passline-rate-feed', version: 1, measures: [{ ...MEASURE_LIBRARY[0], rate_bp: -5 }] }, 200, /Feed rejected: measures\.0\.rate_bp/],
      [{ format: 'passline-rate-feed', version: 1, measures: [] }, 200, /lists no measures/],
      ['<html>oops</html>', 200, /not valid JSON/],
      [{}, 503, /HTTP 503 from feed\.example\.test/],
    ] as const) {
      feedBody = body;
      feedStatus = status;
      const r = await app.feed.sync('test');
      expect(r.status).toBe('error');
      expect(r.message).toMatch(re);
    }
    expect(app.repo.feedMeasures().filter((m) => m.status === 'active')).toHaveLength(MEASURE_LIBRARY.length);
    expect(app.feed.pending(orgIdOf(c))).toEqual([]);
    const page = await c.get('/app/feed');
    expect(page.body).toContain('Failed');
    expect(page.body).toContain('HTTP 503');
  });

  it('auto-applies new and changed measures for opted-in workspaces, but never withdrawals', async () => {
    const c = await signedInWithCatalog();
    const s = await c.get('/app/settings');
    expect(s.body).toContain('Rate feed updates');
    const r = await c.post('/app/settings', { name: 'Acme Supply', pass_through: '100', rounding: '1', threshold: '0.5', feed_mode: 'auto' });
    expect(r.statusCode).toBe(303);
    const other = await signedInWithCatalog(); // stays on review

    feedBody = { format: 'passline-rate-feed', version: 1, measures: nextLibrary() };
    const res = await app.feed.sync('test');
    expect(res.autoApplied).toBe(2);
    expect(app.feed.pending(orgIdOf(c)).map((u) => u.kind)).toEqual(['withdrawn']);
    expect(app.feed.pending(orgIdOf(other))).toHaveLength(3);
    const log = (await c.get('/app/settings')).body;
    expect(log).toContain('Measure added from rate feed');
    expect(log).toMatch(/System ·/);

    const bad = await c.post('/app/settings', { name: 'Acme Supply', pass_through: '100', rounding: '1', threshold: '0.5', feed_mode: 'yolo' });
    expect(bad.statusCode).toBe(422);
  });

  it('gives new workspaces the current feed library', async () => {
    feedBody = { format: 'passline-rate-feed', version: 1, measures: nextLibrary() };
    await app.feed.sync('test');
    const c = new Client(app);
    await c.signup();
    expect(app.feed.pending(orgIdOf(c))).toEqual([]);
    const m = await c.get('/app/measures');
    expect(m.body).toContain('S232-COPPER');
    expect(m.body).not.toContain('SCN-EXCAP');
  });

  it('Check Now runs a sync, is throttled, and requires a signed-in user with a CSRF token', async () => {
    const c = await signedInWithCatalog();
    let r = await c.post('/app/feed/sync');
    expect(r.headers.location).toBe('/app/feed?m=fsynced&n=0');
    expect(frCalls).toBe(1);
    expect((await c.get('/app/feed?m=fsynced&n=0')).body).toContain('no changes since the last check');

    const anon = await app.inject({ method: 'POST', url: '/app/feed/sync' });
    expect(anon.statusCode).toBe(401);
    r = await c.post('/app/feed/apply', { all: '1' }, { csrf: 'wrong' });
    expect(r.headers.location).toContain('m=csrf');

    const throttled = await makeApp({ feed: { url: FEED_URL, fetch: fakeFetch } });
    try {
      expect((await throttled.feed.syncNow()).status).toBe('ok');
      expect((await throttled.feed.syncNow()).status).toBe('skipped');
    } finally {
      await throttled.close();
    }
  });

  it('shares one run between concurrent syncs', async () => {
    const [a, b] = await Promise.all([app.feed.sync('test'), app.feed.sync('test')]);
    expect(a).toBe(b);
    expect(app.repo.feedSyncs()).toHaveLength(1);
  });

  it('refuses insecure feed URLs and never exposes the token', async () => {
    expect(() => new FeedService(app.repo, { url: 'http://feed.example.test/x' })).toThrow(/https/);
    const svc = new FeedService(app.repo, { url: 'https://user:secret@feed.example.test/x?key=abc', token: 'tok' });
    expect(svc.sourceLabel).toBe('Rate feed at feed.example.test');
  });

  it('sends the bearer token and a timeout to the feed host', async () => {
    let seen: RequestInit | undefined;
    const svc = new FeedService(app.repo, {
      url: FEED_URL,
      token: 'tok-123',
      fetch: async (_u, init) => ((seen = init), new Response(JSON.stringify({ format: 'passline-rate-feed', version: 1, measures: MEASURE_LIBRARY }))),
    });
    expect((await svc.sync('test')).status).toBe('ok');
    expect((seen!.headers as Record<string, string>).authorization).toBe('Bearer tok-123');
    expect(seen!.signal).toBeInstanceOf(AbortSignal);
    expect(seen!.redirect).toBe('error');
  });
});

function orgIdOf(c: Client): number {
  const token = c.cookies.pl_s!;
  return app.repo.session(token)!.org_id;
}
