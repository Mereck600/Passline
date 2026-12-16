import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, Client } from './helpers.js';
import { MEASURE_LIBRARY } from '../../src/db/seed.js';
import { MemoryTransport, SesTransport, Mailer, MAX_ATTEMPTS } from '../../src/services/email.js';

const FEED_URL = 'https://feed.example.test/rates.json';
const raised = () => MEASURE_LIBRARY.map((m) => (m.code === 'S301-CN-L4A' ? { ...m, rate_bp: 1500 } : m));

const notice = (id: string, title: string, abstract: string, published = '2026-12-14') => ({
  document_number: id, title, abstract, publication_date: published, type: 'Notice',
  html_url: `https://www.federalregister.gov/documents/2026/12/14/${id}/x`,
});
let frResults: unknown[] = [];
let feedMeasures: unknown[] = MEASURE_LIBRARY;
const fakeFetch = async (url: string) =>
  url.startsWith('https://www.federalregister.gov/')
    ? new Response(JSON.stringify({ results: frResults }))
    : new Response(JSON.stringify({ format: 'passline-rate-feed', version: 1, measures: feedMeasures }));

let app: FastifyInstance;
let mail: MemoryTransport;
beforeEach(async () => {
  frResults = [];
  feedMeasures = MEASURE_LIBRARY;
  mail = new MemoryTransport();
  app = await makeApp({
    feed: { url: FEED_URL, fetch: fakeFetch, notices: true, manualCooldownSeconds: 0 },
    email: { transport: mail, baseUrl: 'https://passline.example' },
  });
});
afterEach(async () => {
  await app.close();
});

async function workspace(org = 'Acme Supply') {
  const c = new Client(app);
  await c.signup(undefined, org);
  await c.post('/app/sample');
  return c;
}

describe('rate feed digest emails', () => {
  it('emails each opted-in user once per new set of updates, with impact and links', async () => {
    await workspace();
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(0); // nothing new, nothing sent

    feedMeasures = raised();
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!;
    expect(m.subject).toBe('1 rate update to review · Acme Supply');
    expect(m.text).toContain('Hi Pat,');
    expect(m.text).toContain('S301-CN-L4A Section 301 China, List 4A (Changed): rate 7.5% → 15%. 1 SKU, +$1,620 a year');
    expect(m.text).toContain('https://passline.example/app/feed');
    expect(m.html).toContain('href="https://passline.example/app/feed"');
    expect(m.headers['List-Unsubscribe']).toMatch(/^<https:\/\/passline\.example\/email\/unsubscribe\?t=\d+\.[\w-]{32}>$/);
    expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    await app.feed.sync('test'); // same pending set: no repeat
    expect(mail.sent).toHaveLength(1);
  });

  it('escapes workspace data in the HTML body', async () => {
    await workspace('<b>Bold</b> & Co');
    feedMeasures = raised();
    await app.feed.sync('test');
    const m = mail.sent[0]!;
    expect(m.html).toContain('&lt;b&gt;Bold&lt;/b&gt; &amp; Co');
    expect(m.html).not.toContain('<b>Bold');
  });

  it('includes new tariff notices that mention the workspace’s products, and skips noise', async () => {
    await workspace();
    frResults = [
      notice('2026-1', 'Notice of Modification of Section 301 Action', 'Additional duties on products of China classified in heading 7318.'),
      notice('2026-2', 'Agency Information Collection Activities; Entry Summary', 'Tariff duty paperwork for China heading 7318.'),
      notice('2026-3', 'Section 232 action on Brazil', 'Additional duties on products of Brazil.'),
      notice('2026-4', 'Section 301 action on old news', 'Additional duties on products of China.', '2026-10-01'),
    ];
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!;
    expect(m.subject).toBe('1 new notice mentions your products · Acme Supply');
    expect(m.text).toContain('Notice of Modification of Section 301 Action (3 of your SKUs)');
    expect(m.text).not.toContain('Information Collection');
    expect(m.text).not.toContain('Brazil');
    expect(m.text).not.toContain('old news');
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(1);
  });

  it('reports updates applied automatically', async () => {
    const c = await workspace();
    await c.post('/app/settings', { name: 'Acme Supply', pass_through: '100', rounding: '1', threshold: '0.5', feed_mode: 'auto' });
    feedMeasures = raised();
    await app.feed.sync('test');
    expect(mail.sent[0]!.subject).toBe('1 applied automatically · Acme Supply');
    expect(mail.sent[0]!.text).toContain('1 update was applied automatically');
  });

  it('respects the settings toggle and records the change', async () => {
    const c = await workspace();
    const s = await c.get('/app/settings');
    expect(s.body).toContain('Email notifications');
    expect(s.body).toMatch(/name="notify_feed" value="1" checked/);
    expect(s.body).toContain('Email delivery isn’t connected yet');
    await c.post('/app/settings/notifications', {});
    expect((await c.get('/app/settings')).body).not.toMatch(/name="notify_feed" value="1" checked/);
    feedMeasures = raised();
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(0);
    expect((await c.get('/app/settings')).body).toContain('Email notifications turned off');
  });

  it('skips queued digests if the recipient unsubscribes before sending', async () => {
    const c = await workspace();
    feedMeasures = raised();
    mail.failNext = 1;
    await app.feed.sync('test');
    expect(mail.sent).toHaveLength(0);
    await c.post('/app/settings/notifications', {});
    await app.mailer.flush(Date.now() + 3600_000);
    expect(mail.sent).toHaveLength(0);
    expect(app.repo.allEmails()[0]).toMatchObject({ status: 'skipped', last_error: 'Recipient unsubscribed before sending.' });
  });
});

describe('unsubscribe links', () => {
  it('confirms on GET, unsubscribes on POST, and rejects forged tokens', async () => {
    const c = await workspace();
    const userId = app.repo.session(c.cookies.pl_s!)!.user_id;
    const t = app.mailer.unsubscribeToken(userId);

    const get = await app.inject(`/email/unsubscribe?t=${encodeURIComponent(t)}`);
    expect(get.statusCode).toBe(200);
    expect(get.body).toContain('Stop rate feed emails?');
    expect(app.repo.userById(userId)!.notify_feed).toBe(1); // GET changes nothing

    const post = await app.inject({ method: 'POST', url: '/email/unsubscribe', payload: { t } });
    expect(post.statusCode).toBe(200);
    expect(post.body).toContain('You’re unsubscribed');
    expect(app.repo.userById(userId)!.notify_feed).toBe(0);

    const forged = `${userId}.${'A'.repeat(32)}`;
    expect((await app.inject(`/email/unsubscribe?t=${forged}`)).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/email/unsubscribe', payload: { t: `${userId + 1}.${t.split('.')[1]}` } })).statusCode).toBe(400);
    expect((await app.inject('/email/unsubscribe')).statusCode).toBe(400);
  });

  it('supports RFC 8058 one-click POSTs with the token in the URL', async () => {
    const c = await workspace();
    const userId = app.repo.session(c.cookies.pl_s!)!.user_id;
    const r = await app.inject({
      method: 'POST',
      url: `/email/unsubscribe?t=${encodeURIComponent(app.mailer.unsubscribeToken(userId))}`,
      payload: 'List-Unsubscribe=One-Click',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(r.statusCode).toBe(200);
    expect(app.repo.userById(userId)!.notify_feed).toBe(0);
  });
});

describe('outbox delivery', () => {
  it('retries with backoff and gives up after the attempt limit', async () => {
    const c = await workspace();
    mail.failNext = 99;
    let r = await c.post('/app/settings/test-email');
    expect(r.headers.location).toBe('/app/settings?m=tsent#notifications');
    let now = Date.now();
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      expect(app.repo.allEmails()[0]).toMatchObject({ status: 'queued', attempts: i });
      await app.mailer.flush(now); // not due yet: backoff
      expect(app.repo.allEmails()[0]!.attempts).toBe(i);
      now += 3 * 3600_000;
      await app.mailer.flush(now);
    }
    expect(app.repo.allEmails()[0]).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS, last_error: 'simulated provider failure' });
    expect((await c.get('/app/settings')).body).toContain('Failed');

    r = await c.post('/app/settings/test-email'); // same minute: throttled
    expect(r.headers.location).toBe('/app/settings?m=tlimit#notifications');
  });

  it('sends test emails and shows them in settings', async () => {
    const c = await workspace();
    await c.post('/app/settings/test-email');
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.subject).toBe('Passline test email');
    const s = await c.get('/app/settings');
    expect(s.body).toContain('Passline test email');
    expect(s.body).toContain('Sent');
  });

  it('the SES placeholder fails clearly until it is connected', async () => {
    const mailer = new Mailer(app.repo, { transport: new SesTransport() });
    app.repo.enqueueEmail({ org_id: null, user_id: null, kind: 'test', to_addr: 'x@example.com', subject: 's', text_body: 't', html_body: 'h' });
    expect(await mailer.flush()).toBe(0);
    expect(app.repo.allEmails()[0]).toMatchObject({ status: 'queued', attempts: 1, last_error: 'SES transport is not connected yet' });
  });
});

describe('notice filters on the rate feed page', () => {
  it('shows tariff actions by default, with SKU matches, and can show all or only mine', async () => {
    const c = await workspace();
    frResults = [
      notice('2026-1', 'Notice of Modification of Section 301 Action', 'Additional duties on products of China classified in heading 7318.'),
      notice('2026-2', 'Agency Information Collection Activities; Entry Summary', ''),
      notice('2026-3', 'Section 232 action on Brazil', 'Additional duties on products of Brazil.'),
    ];
    await app.feed.sync('test');
    const relevant = await c.get('/app/feed');
    expect(relevant.body).toContain('Section 232 action on Brazil');
    expect(relevant.body).not.toContain('Entry Summary');
    expect(relevant.body).toContain('3 of your SKUs · CN');
    expect(relevant.body).toMatch(/Tariff actions <span class="muted">2<\/span>/);
    const mine = await c.get('/app/feed?notices=mine');
    expect(mine.body).toContain('Notice of Modification of Section 301 Action');
    expect(mine.body).not.toContain('Section 232 action on Brazil');
    expect((await c.get('/app/feed?notices=all')).body).toContain('Entry Summary');
  });
});
