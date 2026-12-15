import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authView, landingView, noticeView, noticeChanges, centerMessage, type SampleRow } from '../views/public.js';
import { checkPreAuthCsrf, preAuthCsrf, sendHtml, setSessionCookie, SESSION_COOKIE, checkSessionCsrf } from '../../app.js';
import { hashPassword, verifyPassword } from '../../auth/auth.js';
import { MEASURE_LIBRARY, SAMPLE_CATALOG } from '../../db/seed.js';
import { computeLine, type Measure } from '../../domain/engine.js';
import { fmtBp } from '../../domain/money.js';
import { toCsv } from '../../domain/csv.js';
import { gzipSync } from 'node:zlib';

const signupSchema = z.object({
  org: z.string().trim().min(2, 'Enter your company name.').max(120),
  name: z.string().trim().min(1, 'Enter your name.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email, like you@company.com.').max(254),
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(200),
});

function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = String(i.path[0] ?? '');
    if (!out[k]) out[k] = i.message;
  }
  return out;
}

/** Only same-site app paths are allowed as post-login destinations. */
export function safeNext(n: unknown): string {
  return typeof n === 'string' && /^\/app(\/[A-Za-z0-9\-_/.?=&%]*)?$/.test(n) && !n.includes('//') ? n : '';
}

// Dummy hash so login timing doesn't reveal whether an email exists.
let dummyHash: Promise<string> | null = null;

export async function publicRoutes(app: FastifyInstance) {
  // Landing page sample is computed once per day from the real engine.
  let sampleCache: { day: string; rows: SampleRow[] } | null = null;
  const library: Measure[] = MEASURE_LIBRARY.map((m, i) => ({ ...m, id: i + 1 }));

  app.get('/', async (req, reply) => {
    if (req.session) return reply.redirect('/app');
    const day = app.today();
    if (sampleCache?.day !== day) {
      const pick = ['FB-HX-0516', 'EL-BR-2020', 'PL-VL-0750', 'ST-RK-4818', 'AL-LD-0008', 'SF-GL-0012', 'EL-CB-1214'];
      const rows: SampleRow[] = [];
      for (const sku of pick) {
        const p = SAMPLE_CATALOG.find((x) => x[0] === sku);
        if (!p) continue;
        const r = computeLine(
          { hts: p[2], origin: p[3], unit_value_cents: Math.round(p[4] * 100) },
          library,
          day,
          { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 50 },
        );
        rows.push({
          sku,
          description: p[1],
          hts: p[2],
          origin: p[3],
          surcharge: r.surcharge_cents,
          basis: r.basis.length ? r.basis.map((b) => `${b.authority} ${fmtBp(b.rate_bp)}`).join(' + ') : 'No additional duty',
        });
      }
      sampleCache = { day, rows };
    }
    return sendHtml(reply.header('cache-control', 'public, max-age=300'), landingView(sampleCache.rows, day));
  });

  app.get('/signup', async (req, reply) => {
    if (req.session) return reply.redirect('/app');
    return sendHtml(reply, authView('signup', preAuthCsrf(app, req, reply)));
  });

  app.post('/signup', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string>;
    const csrf = preAuthCsrf(app, req, reply);
    const values = { org: body.org ?? '', name: body.name ?? '', email: body.email ?? '' };
    if (!checkPreAuthCsrf(req)) return sendHtml(reply, authView('signup', csrf, values, {}, 'Your session expired. Submit the form again.'), 403);
    if (!app.loginLimiter.take(`signup:${req.ip}`))
      return sendHtml(reply, authView('signup', csrf, values, {}, 'Too many attempts. Wait 15 minutes and try again.'), 429);
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) return sendHtml(reply, authView('signup', csrf, values, fieldErrors(parsed.error)), 422);
    const d = parsed.data;
    if (app.repo.userByEmail(d.email))
      return sendHtml(reply, authView('signup', csrf, values, { email: 'That email already has an account. Sign in instead.' }), 409);
    const { userId } = app.repo.createOrgWithOwner(d.org, d.name, d.email, await hashPassword(d.password));
    const { token } = app.repo.createSession(userId);
    setSessionCookie(app, reply, token);
    return reply.redirect('/app?m=welcome', 303);
  });

  app.get('/login', async (req, reply) => {
    if (req.session) return reply.redirect('/app');
    const next = safeNext((req.query as Record<string, unknown>).next);
    return sendHtml(reply, authView('login', preAuthCsrf(app, req, reply), {}, {}, undefined, next));
  });

  app.post('/login', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string>;
    const csrf = preAuthCsrf(app, req, reply);
    const values = { email: body.email ?? '' };
    const next = safeNext(body.next);
    if (!checkPreAuthCsrf(req)) return sendHtml(reply, authView('login', csrf, values, {}, 'Your session expired. Submit the form again.', next), 403);
    const parsed = loginSchema.safeParse(body);
    const email = parsed.success ? parsed.data.email : '';
    if (!app.loginLimiter.take(`login:${req.ip}`) || !app.loginLimiter.take(`login:${email}`))
      return sendHtml(reply, authView('login', csrf, values, {}, 'Too many sign-in attempts. Wait 15 minutes and try again.', next), 429);
    const user = email ? app.repo.userByEmail(email) : undefined;
    dummyHash ??= hashPassword('not-a-real-password');
    const ok = await verifyPassword(parsed.success ? parsed.data.password : '', user?.password_hash ?? (await dummyHash));
    if (!user || !ok) return sendHtml(reply, authView('login', csrf, values, {}, 'That email and password don’t match. Check both and try again.', next), 401);
    app.loginLimiter.reset(`login:${email}`);
    const { token } = app.repo.createSession(user.id);
    setSessionCookie(app, reply, token);
    return reply.redirect(next || '/app', 303);
  });

  app.post('/logout', async (req, reply) => {
    if (req.session && checkSessionCsrf(req)) {
      const t = req.cookies[SESSION_COOKIE];
      if (t) app.repo.deleteSession(t);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.redirect('/', 303);
  });

  // Published schedules are immutable, so rendered notices are cached (keyed by org generation for name/status changes).
  const noticeCache = new Map<string, { html: string; gz: Buffer }>();
  const NOTICE_CACHE_MAX = 200;

  // Public customer notice.
  app.get('/n/:token', async (req, reply) => {
    const raw = (req.params as { token: string }).token;
    const isCsv = raw.endsWith('.csv');
    const token = isCsv ? raw.slice(0, -4) : raw;
    const s = /^[A-Za-z0-9_-]{20,64}$/.test(token) ? app.repo.scheduleByToken(token) : undefined;
    if (!s) return sendHtml(reply, centerMessage('Schedule not found', 'This link is invalid or has been withdrawn. Ask your supplier for the current link.'), 404);
    const cacheKey = `${token}|${s.status}|${app.repo.generation(s.org_id)}`;
    let cached = noticeCache.get(cacheKey);
    const sendNotice = (c: { html: string; gz: Buffer }) => {
      reply.header('x-robots-tag', 'noindex').header('cache-control', 'private, max-age=60').header('vary', 'accept-encoding');
      if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) reply.header('content-encoding', 'gzip').type('text/html; charset=utf-8');
      else return reply.code(200).type('text/html; charset=utf-8').send(c.html);
      return reply.code(200).send(c.gz);
    };
    if (cached && !isCsv) return sendNotice(cached);
    const org = app.repo.org(s.org_id)!;
    const lines = app.repo.lines(s.id);
    if (isCsv) {
      const csv = toCsv([
        ['sku', 'description', 'hts', 'origin', 'surcharge_per_unit', 'basis', 'effective_date', 'schedule_version'],
        ...lines
          .filter((l) => l.surcharge_cents > 0)
          .map((l) => [
            l.sku,
            l.description,
            l.hts,
            l.origin,
            (l.surcharge_cents / 100).toFixed(2),
            (JSON.parse(l.basis_json) as { authority: string; rate_bp: number }[]).map((b) => `${b.authority} ${b.rate_bp / 100}%`).join('; '),
            s.effective_date,
            s.version,
          ]),
      ]);
      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="surcharge-schedule-v${s.version}.csv"`)
        .header('x-robots-tag', 'noindex')
        .send(csv);
    }
    const prev = s.version > 1 ? app.repo.publishedVersion(org.id, s.version - 1) : undefined;
    const changes = prev ? noticeChanges(prev.version, app.repo.lines(prev.id), lines) : null;
    const page = noticeView(org, s, lines, token, changes);
    if (noticeCache.size >= NOTICE_CACHE_MAX) noticeCache.delete(noticeCache.keys().next().value!);
    noticeCache.set(cacheKey, (cached = { html: page, gz: gzipSync(page, { level: 6 }) }));
    return sendNotice(cached);
  });
}
