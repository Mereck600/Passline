import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { openDb, type DB } from './db/db.js';
import { Repo, SESSION_TTL_MS } from './repo/repo.js';
import { RateLimiter, randomToken, safeEqual } from './auth/auth.js';
import { publicRoutes } from './web/routes/public.js';
import { appRoutes } from './web/routes/app.js';
import { docsRoutes } from './web/routes/docs.js';
import { plainPage, html } from './web/html.js';
import { todayIso } from './domain/money.js';
import { FeedService, type FeedConfig } from './services/feed.js';
import { Mailer, LogTransport, type MailerOptions } from './services/email.js';
import { queueFeedDigests } from './services/notify.js';
import { emailRoutes } from './web/routes/email.js';
import { apiPlugin, IDEMPOTENCY_TTL_MS, type ApiOptions } from './api/plugin.js';
import { API_VERSIONS, type Versioning } from './api/versions.js';

export interface AppOptions {
  dbFile?: string;
  db?: DB;
  logger?: boolean;
  secureCookies?: boolean;
  /** Override "today" (ISO date) for deterministic tests. */
  today?: () => string;
  loginLimit?: { max: number; windowMs: number };
  /** Live rate feed. Defaults to the built-in library with no scheduler and no network access. */
  feed?: FeedConfig;
  /** Outgoing email. Defaults to the log transport with no background worker. */
  email?: Partial<MailerOptions>;
  /** Public API settings; `versions` replaces the version history (tests). */
  api?: ApiOptions & { versions?: Versioning };
}

export interface SessionInfo {
  user_id: number;
  org_id: number;
  email: string;
  name: string;
  role: string;
  csrf: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    repo: Repo;
    today: () => string;
    loginLimiter: RateLimiter;
    secureCookies: boolean;
    feed: FeedService;
    mailer: Mailer;
    apiVersions: Versioning;
  }
  interface FastifyRequest {
    session: SessionInfo | null;
  }
}

export const SESSION_COOKIE = 'pl_s';
export const PRE_CSRF_COOKIE = 'pl_c';

const MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

function loadStatic() {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = join(here, 'static');
  const files = new Map<string, { body: Buffer; type: string; etag: string }>();
  if (!existsSync(dir)) return files;
  for (const f of readdirSync(dir)) {
    const body = readFileSync(join(dir, f));
    files.set(f, {
      body,
      type: MIME[extname(f)] ?? 'application/octet-stream',
      etag: '"' + createHash('sha1').update(body).digest('base64url').slice(0, 16) + '"',
    });
  }
  return files;
}

export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 3 * 1024 * 1024,
    trustProxy: true,
    // Hard limits on slow clients: the whole request must arrive within 30 s, and idle sockets close.
    requestTimeout: 30_000,
    connectionTimeout: 60_000,
    keepAliveTimeout: 10_000,
    genReqId: () => `req_${randomToken(12)}`,
  });
  const db = opts.db ?? openDb(opts.dbFile ?? ':memory:');
  app.decorate('repo', new Repo(db));
  app.decorate('today', opts.today ?? (() => todayIso()));
  app.decorate('loginLimiter', new RateLimiter(opts.loginLimit?.max ?? 10, opts.loginLimit?.windowMs ?? 15 * 60 * 1000));
  app.decorate('secureCookies', opts.secureCookies ?? false);
  app.decorate('apiVersions', opts.api?.versions ?? API_VERSIONS);
  app.decorate('feed', new FeedService(app.repo, opts.feed ?? {}, app.log));
  app.decorate('mailer', new Mailer(app.repo, { transport: new LogTransport(app.log), log: app.log, ...opts.email }));
  // After each feed check: queue digests for workspaces with something new, then send what's due.
  app.feed.onSynced = async (r) => {
    if (r.status === 'error') return;
    queueFeedDigests(app.repo, app.feed, app.mailer, app.today(), r.autoAppliedByOrg);
    await app.mailer.flush();
  };
  app.decorateRequest('session', null);

  await app.register(cookie);
  await app.register(formbody, { bodyLimit: 3 * 1024 * 1024 });

  // Security headers on every response.
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header(
      'content-security-policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'same-origin');
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    if (app.secureCookies) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    return payload;
  });

  // Resolve session from cookie.
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const s = app.repo.session(token);
    if (s) req.session = s;
  });

  // Cross-origin POST guard (defence in depth on top of CSRF tokens + SameSite).
  app.addHook('preHandler', async (req, reply) => {
    if (req.method !== 'POST') return;
    // The API authenticates with keys, never cookies, so cross-site requests can't ride a session.
    if (req.url.startsWith('/api/')) return;
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      try {
        const host = new URL(origin).host;
        if (host !== req.headers.host) return reply.code(403).type('text/plain').send('Cross-origin request blocked.');
      } catch {
        return reply.code(403).type('text/plain').send('Invalid origin.');
      }
    }
  });

  // Static assets: loaded into memory once, served with ETag + long cache.
  const assets = loadStatic();
  app.get('/static/:file', async (req, reply) => {
    const f = assets.get((req.params as { file: string }).file);
    if (!f) return reply.code(404).type('text/plain').send('Not found');
    if (req.headers['if-none-match'] === f.etag) return reply.code(304).send();
    return reply
      .header('cache-control', 'public, max-age=31536000, immutable')
      .header('etag', f.etag)
      .type(f.type)
      .send(f.body);
  });

  app.get('/healthz', async () => {
    db.prepare('SELECT 1').get();
    return { ok: true };
  });
  app.get('/robots.txt', async (_r, reply) => reply.type('text/plain').send('User-agent: *\nDisallow: /app\nDisallow: /n/\nDisallow: /api/\n'));

  await app.register(publicRoutes);
  await app.register(docsRoutes);
  await app.register(emailRoutes);
  await app.register(appRoutes, { prefix: '/app' });
  await app.register(apiPlugin, { prefix: '/api/v1', ...opts.api });

  app.setNotFoundHandler((req, reply) => {
    reply
      .code(404)
      .type('text/html; charset=utf-8')
      .send(
        plainPage(
          'Page not found · Passline',
          html`<main class="center-card" id="main"><p class="eyebrow">404</p><h1>That page doesn’t exist</h1><p>Check the address, or go to <a href="${req.session ? '/app' : '/'}">${req.session ? 'your overview' : 'the home page'}</a>.</p></main>`,
          { noindex: true },
        ),
      );
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    const code = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (code === 500) req.log.error(err);
    reply
      .code(code)
      .type('text/html; charset=utf-8')
      .send(
        plainPage(
          'Something went wrong · Passline',
          html`<main class="center-card" id="main"><p class="eyebrow">Error ${code}</p><h1>${code === 413 ? 'That file is too large' : code < 500 ? 'We couldn’t process that request' : 'Something went wrong on our side'}</h1><p>${code === 413 ? 'Split the CSV into files under 3 MB and import them one at a time.' : 'Go back and try again. If it keeps happening, email support@passline.app.'}</p></main>`,
          { noindex: true },
        ),
      );
  });

  // Hourly housekeeping.
  const timer = setInterval(() => {
    app.repo.purgeSessions();
    app.repo.purgeIdempotency(Date.now() - IDEMPOTENCY_TTL_MS);
  }, 3600_000);
  timer.unref();
  app.feed.start();
  app.mailer.start();
  app.addHook('onClose', async () => {
    clearInterval(timer);
    app.feed.stop();
    app.mailer.stop();
    if (!opts.db) db.close();
  });

  return app;
}

// ── helpers shared by route modules ──────────────────────────────────

export function setSessionCookie(app: FastifyInstance, reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: app.secureCookies,
    maxAge: SESSION_TTL_MS / 1000,
  });
}

/** Double-submit token for pre-auth forms (login / signup). */
export function preAuthCsrf(app: FastifyInstance, req: FastifyRequest, reply: FastifyReply): string {
  let t = req.cookies[PRE_CSRF_COOKIE];
  if (!t || t.length < 20) {
    t = randomToken(18);
    reply.setCookie(PRE_CSRF_COOKIE, t, { path: '/', httpOnly: true, sameSite: 'lax', secure: app.secureCookies, maxAge: 3600 * 4 });
  }
  return t;
}

export function checkPreAuthCsrf(req: FastifyRequest): boolean {
  const c = req.cookies[PRE_CSRF_COOKIE];
  const b = (req.body as Record<string, string> | undefined)?._csrf;
  return !!c && !!b && safeEqual(c, b);
}

export function checkSessionCsrf(req: FastifyRequest): boolean {
  const b = (req.body as Record<string, string> | undefined)?._csrf;
  return !!req.session && typeof b === 'string' && safeEqual(req.session.csrf, b);
}

export const sendHtml = (reply: FastifyReply, body: string, code = 200) =>
  reply.code(code).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(body);
