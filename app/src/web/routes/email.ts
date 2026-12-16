/**
 * Email unsubscribe. Links in emails carry a signed token instead of requiring sign-in.
 * GET only shows a confirmation (mail scanners prefetch links); POST does the change and
 * also serves RFC 8058 one-click requests from mail clients (token in the query string).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sendHtml } from '../../app.js';
import { html, plainPage } from '../html.js';
import { centerMessage } from '../views/public.js';

const tokenOf = (req: FastifyRequest) => {
  const q = (req.query ?? {}) as Record<string, unknown>;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const t = typeof b.t === 'string' ? b.t : typeof q.t === 'string' ? q.t : '';
  return t.slice(0, 64);
};

const invalid = () =>
  centerMessage('This link isn’t valid', html`The unsubscribe link is incomplete or has been changed. Sign in and turn notifications off in <a href="/app/settings#notifications">Settings</a> instead.`);

export async function emailRoutes(app: FastifyInstance) {
  app.get('/email/unsubscribe', async (req, reply) => {
    const t = tokenOf(req);
    const userId = app.mailer.verifyUnsubscribeToken(t);
    if (!userId || !app.repo.userById(userId)) return sendHtml(reply, invalid(), 400);
    return sendHtml(
      reply,
      plainPage(
        'Unsubscribe · Passline',
        html`<main class="center-card" id="main"><h1>Stop rate feed emails?</h1>
<p>You’ll stop getting emails about rate feed updates and Federal Register notices. Updates still appear on the Rate Feed page when you sign in.</p>
<form method="post" action="/email/unsubscribe"><input type="hidden" name="t" value="${t}"><button class="btn btn-primary" type="submit">Unsubscribe</button></form></main>`,
        { noindex: true },
      ),
    );
  });

  app.post('/email/unsubscribe', async (req, reply) => {
    const userId = app.mailer.verifyUnsubscribeToken(tokenOf(req));
    if (!userId || !app.repo.userById(userId)) return sendHtml(reply, invalid(), 400);
    const u = app.repo.userById(userId)!;
    if (app.repo.setNotifyFeed(userId, false)) app.repo.audit(u.org_id, userId, 'notify.unsubscribed', 'rate feed emails, from email link');
    return sendHtml(
      reply,
      centerMessage('You’re unsubscribed', html`You won’t get rate feed emails any more. To turn them back on, sign in and open <a href="/app/settings#notifications">Settings</a>.`),
    );
  });
}
