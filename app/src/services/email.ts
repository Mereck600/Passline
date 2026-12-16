/**
 * Outgoing email: a durable outbox in SQLite drained by a small worker, behind a transport interface.
 *
 * Transports:
 *  - log:    development default. Writes a one-line summary to the server log; the full message stays in the outbox.
 *  - memory: tests. Keeps sent messages in an array.
 *  - ses:    Amazon SES. NOT CONNECTED YET: see SesTransport below for the remaining work.
 *  - off:    queued emails are marked skipped and never sent.
 *
 * Every message is written to the outbox first, so a crash or provider outage never loses one;
 * failed sends retry with backoff and give up after MAX_ATTEMPTS.
 */
import { createHmac } from 'node:crypto';
import type { Repo, EmailMessage, OutboxRow } from '../repo/repo.js';
import { randomToken, safeEqual } from '../auth/auth.js';

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

export interface EmailTransport {
  readonly name: string;
  /** Resolve with the provider's message id, or throw. */
  send(m: OutgoingEmail): Promise<{ id: string }>;
}

export class LogTransport implements EmailTransport {
  readonly name = 'log';
  constructor(private log: { info: (o: object, m: string) => void } = console.log.bind(console) as never) {}
  async send(m: OutgoingEmail) {
    const id = `log-${randomToken(9)}`;
    // Never log the body: it may contain catalog figures. The outbox row holds the full message.
    this.log.info({ id, to: m.to.replace(/^(.).*(@.*)$/, '$1***$2'), subject: m.subject }, 'email (log transport, not sent)');
    return { id };
  }
}

export class MemoryTransport implements EmailTransport {
  readonly name = 'memory';
  sent: OutgoingEmail[] = [];
  failNext = 0;
  async send(m: OutgoingEmail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('simulated provider failure');
    }
    this.sent.push(m);
    return { id: `mem-${this.sent.length}` };
  }
}

export class EmailNotConfiguredError extends Error {}

/**
 * Amazon SES transport. Placeholder until SES is set up.
 *
 * To finish:
 *  1. Verify the sending domain in SES (DKIM CNAMEs + a custom MAIL FROM domain), and request production access.
 *  2. `npm i @aws-sdk/client-sesv2`, then replace send() with:
 *       const out = await client.send(new SendEmailCommand({
 *         FromEmailAddress: m.from,
 *         Destination: { ToAddresses: [m.to] },
 *         ConfigurationSetName: this.cfg.configurationSet,
 *         Content: { Simple: {
 *           Subject: { Data: m.subject, Charset: 'UTF-8' },
 *           Body: { Text: { Data: m.text, Charset: 'UTF-8' }, Html: { Data: m.html, Charset: 'UTF-8' } },
 *           Headers: Object.entries(m.headers).map(([Name, Value]) => ({ Name, Value })),
 *         } },
 *       }));
 *       return { id: out.MessageId ?? '' };
 *     Credentials come from the standard AWS chain (instance role in production; never hard-code keys).
 *  3. Point an SES configuration set's bounce and complaint events (SNS) at an endpoint that turns
 *     notify_feed off for that address, so we stop mailing hard bounces and complainers.
 */
export class SesTransport implements EmailTransport {
  readonly name = 'ses';
  constructor(readonly cfg: { region?: string; configurationSet?: string } = {}) {}
  async send(_m: OutgoingEmail): Promise<{ id: string }> {
    throw new EmailNotConfiguredError('SES transport is not connected yet');
  }
}

export class DisabledTransport implements EmailTransport {
  readonly name = 'off';
  async send(): Promise<{ id: string }> {
    throw new Error('email is turned off');
  }
}

export function transportFromEnv(name: string | undefined, log: { info: (o: object, m: string) => void }): EmailTransport {
  switch ((name ?? 'log').toLowerCase()) {
    case 'ses':
      return new SesTransport({ region: process.env.SES_REGION ?? process.env.AWS_REGION, configurationSet: process.env.SES_CONFIGURATION_SET });
    case 'off':
      return new DisabledTransport();
    case 'log':
      return new LogTransport(log);
    default:
      throw new Error(`Unknown EMAIL_TRANSPORT "${name}". Use log, ses or off.`);
  }
}

export interface MailerOptions {
  transport: EmailTransport;
  from?: string;
  /** Public base URL for links in emails, without a trailing slash. */
  baseUrl?: string;
  /** Milliseconds between outbox flushes; 0 disables the background worker. */
  flushIntervalMs?: number;
  log?: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };
}

export const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000];

export class Mailer {
  readonly transport: EmailTransport;
  readonly from: string;
  readonly baseUrl: string;
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<number> | null = null;
  private log: NonNullable<MailerOptions['log']>;

  constructor(private repo: Repo, private opts: MailerOptions) {
    this.transport = opts.transport;
    this.from = opts.from ?? 'Passline <notifications@passline.app>';
    this.baseUrl = (opts.baseUrl ?? 'http://localhost:3000').replace(/\/+$/, '');
    this.log = opts.log ?? { info() {}, warn() {} };
  }

  get enabled() {
    return this.transport.name !== 'off';
  }

  /** Queue a message. Returns false when the dedupe key was already used. */
  enqueue(m: EmailMessage): boolean {
    return this.repo.enqueueEmail(m);
  }

  start() {
    const every = this.opts.flushIntervalMs ?? 0;
    if (!every || this.timer) return;
    this.timer = setInterval(() => void this.flush().catch((e) => this.log.warn({ err: e }, 'email flush failed')), every);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Send everything due. Concurrent callers share one run. Returns how many were sent. */
  flush(now = Date.now()): Promise<number> {
    this.flushing ??= this.drain(now).finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async drain(now: number): Promise<number> {
    let sent = 0;
    for (const row of this.repo.dueEmails(now, 50)) {
      if (!this.enabled) {
        this.repo.markEmailSkipped(row.id, 'Email is turned off on this server.');
        continue;
      }
      if (row.user_id) {
        const u = this.repo.userById(row.user_id);
        if (!u || (row.kind === 'feed-digest' && !u.notify_feed)) {
          this.repo.markEmailSkipped(row.id, 'Recipient unsubscribed before sending.');
          continue;
        }
      }
      try {
        const { id } = await this.transport.send(this.toOutgoing(row));
        this.repo.markEmailSent(row.id, id);
        sent++;
      } catch (e) {
        const attempts = row.attempts + 1;
        const final = attempts >= MAX_ATTEMPTS;
        const msg = e instanceof Error ? e.message : String(e);
        this.repo.markEmailRetry(row.id, final ? 'failed' : 'queued', now + (BACKOFF_MS[attempts - 1] ?? BACKOFF_MS.at(-1)!), msg);
        this.log.warn({ id: row.id, attempts, final, err: msg }, 'email send failed');
      }
    }
    return sent;
  }

  private toOutgoing(row: OutboxRow): OutgoingEmail {
    return {
      from: this.from,
      to: row.to_addr,
      subject: row.subject,
      text: row.text_body,
      html: row.html_body,
      headers: JSON.parse(row.headers_json || '{}') as Record<string, string>,
    };
  }

  // ── unsubscribe tokens ───────────────────────────────────────────

  private secret(): string {
    let s = this.repo.kv('email_secret');
    if (!s) {
      s = randomToken(32);
      this.repo.setKv('email_secret', s);
    }
    return s;
  }

  unsubscribeToken(userId: number): string {
    const sig = createHmac('sha256', this.secret()).update(`unsub:feed:${userId}`).digest('base64url').slice(0, 32);
    return `${userId}.${sig}`;
  }

  /** The user id a token belongs to, or null if it is forged or malformed. */
  verifyUnsubscribeToken(token: string): number | null {
    const m = /^(\d{1,12})\.([\w-]{32})$/.exec(token);
    if (!m) return null;
    const id = Number(m[1]);
    return safeEqual(this.unsubscribeToken(id), token) ? id : null;
  }

  unsubscribeUrl(userId: number) {
    return `${this.baseUrl}/email/unsubscribe?t=${encodeURIComponent(this.unsubscribeToken(userId))}`;
  }

  /** RFC 8058 one-click unsubscribe headers. */
  listUnsubscribeHeaders(userId: number): Record<string, string> {
    return {
      'List-Unsubscribe': `<${this.unsubscribeUrl(userId)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  }
}
