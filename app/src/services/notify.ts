/**
 * Rate feed email digests. After each feed check, every workspace with something new gets one email
 * per opted-in user: updates waiting for review (with catalog impact), updates applied automatically,
 * and new Federal Register notices that mention the workspace's products.
 *
 * An identical digest is never sent twice: the dedupe key is a hash of what it reports.
 */
import type { Repo, Org, NoticeRow } from '../repo/repo.js';
import type { FeedService, UpdateImpact } from './feed.js';
import { describeChanges } from './feed.js';
import type { Mailer } from './email.js';
import type { FeedUpdate } from '../domain/feed.js';
import { matchNotice, RELEVANT_SCORE } from '../domain/notices.js';
import { sha256 } from '../auth/auth.js';
import { fmtBp, fmtCentsWhole, fmtDate, fmtInt, addDays } from '../domain/money.js';
import { html, type SafeHtml } from '../web/html.js';

export interface DigestInput {
  org: Pick<Org, 'id' | 'name'>;
  recipient: { id: number; name: string; email: string };
  updates: FeedUpdate[];
  impacts: Map<string, UpdateImpact>;
  autoApplied: number;
  notices: { notice: NoticeRow; skus: number }[];
  baseUrl: string;
  unsubscribeUrl: string;
}

const signed = (c: number) => (c > 0 ? '+' : c < 0 ? '−' : '') + fmtCentsWhole(Math.abs(c));
const KIND = { new: 'New measure', changed: 'Changed', withdrawn: 'Withdrawn' } as const;

function updateSummary(u: FeedUpdate): string {
  if (u.kind === 'changed') return describeChanges(u.changes);
  if (u.kind === 'withdrawn') return 'removed from the feed';
  const f = u.after!;
  return `${fmtBp(f.rate_bp)} from ${fmtDate(f.effective_from)}${f.origins === '*' ? '' : `, origins ${f.origins.split(',').join(', ')}`}`;
}

function impactSummary(i: UpdateImpact | undefined): string {
  if (!i) return '';
  if (i.skus === 0) return 'No SKUs affected.';
  return `${fmtInt(i.skus)} ${i.skus === 1 ? 'SKU' : 'SKUs'}, ${signed(i.annualCents)} a year in justified surcharges.`;
}

export function digestSubject(d: Pick<DigestInput, 'org' | 'updates' | 'autoApplied' | 'notices'>): string {
  const parts: string[] = [];
  if (d.updates.length) parts.push(`${d.updates.length} rate ${d.updates.length === 1 ? 'update' : 'updates'} to review`);
  if (d.autoApplied) parts.push(`${d.autoApplied} applied automatically`);
  if (d.notices.length) parts.push(`${d.notices.length} new ${d.notices.length === 1 ? 'notice mentions' : 'notices mention'} your products`);
  const s = parts.join(', ');
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} · ${d.org.name}`;
}

export function renderDigest(d: DigestInput): { subject: string; text: string; html: string } {
  const feedUrl = `${d.baseUrl}/app/feed`;
  const settingsUrl = `${d.baseUrl}/app/settings#notifications`;
  const first = d.recipient.name.split(/\s+/)[0] || 'there';

  const text: string[] = [`Hi ${first},`, ''];
  if (d.updates.length) {
    text.push(`The Passline rate feed changed measures that affect ${d.org.name}. Nothing changes in your workspace until you accept an update.`, '', 'Waiting for review:');
    for (const u of d.updates) {
      text.push(`- ${u.code} ${u.after?.name ?? u.before?.name ?? ''} (${KIND[u.kind]}): ${updateSummary(u)}. ${impactSummary(d.impacts.get(u.code))}`.trimEnd());
    }
    text.push('');
  }
  if (d.autoApplied) {
    text.push(`${d.autoApplied} ${d.autoApplied === 1 ? 'update was' : 'updates were'} applied automatically. Check the overview for drift before your next schedule.`, '');
  }
  if (d.notices.length) {
    text.push('New Federal Register notices that mention your products:');
    for (const { notice: n, skus } of d.notices) text.push(`- ${fmtDate(n.published_on)}: ${n.title} (${fmtInt(skus)} of your SKUs)`, `  ${n.url}`);
    text.push('');
  }
  text.push(`Review in Passline: ${feedUrl}`, '', '--', `You get this email because rate feed notifications are on for ${d.recipient.email} in ${d.org.name}.`, `Change it in settings: ${settingsUrl}`, `Unsubscribe: ${d.unsubscribeUrl}`);

  const p = 'margin:0 0 12px;';
  const li = 'margin:0 0 10px;';
  const muted = 'color:#64666c;font-size:13px;';
  const body: SafeHtml = html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${digestSubject(d)}</title></head>
<body style="margin:0;background:#f6f5f1;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#17181b;font-size:15px;line-height:1.5;">
<div style="max-width:600px;margin:0 auto;padding:24px;">
<p style="${p}font-weight:600;">Passline</p>
<div style="background:#ffffff;border:1px solid #e2dfd6;border-radius:8px;padding:24px;">
<p style="${p}">Hi ${first},</p>
${d.updates.length
  ? html`<p style="${p}">The Passline rate feed changed measures that affect ${d.org.name}. Nothing changes in your workspace until you accept an update.</p>
<p style="${p}font-weight:600;">Waiting for review</p>
<ul style="padding-left:20px;margin:0 0 16px;">${d.updates.map((u) => {
      const i = impactSummary(d.impacts.get(u.code));
      return html`<li style="${li}"><strong>${u.code}</strong> ${u.after?.name ?? u.before?.name ?? ''} <span style="${muted}">${KIND[u.kind]}</span><br>${updateSummary(u)}${i ? html`<br><span style="${muted}">${i}</span>` : ''}</li>`;
    })}</ul>`
  : ''}
${d.autoApplied
  ? html`<p style="${p}">${d.autoApplied} ${d.autoApplied === 1 ? 'update was' : 'updates were'} applied automatically. Check the overview for drift before your next schedule.</p>`
  : ''}
${d.notices.length
  ? html`<p style="${p}font-weight:600;">New Federal Register notices that mention your products</p>
<ul style="padding-left:20px;margin:0 0 16px;">${d.notices.map(
      ({ notice: n, skus }) => html`<li style="${li}"><a href="${n.url}" style="color:#0f5c4a;">${n.title}</a><br><span style="${muted}">${fmtDate(n.published_on)} · ${fmtInt(skus)} of your SKUs</span></li>`,
    )}</ul>`
  : ''}
<p style="margin:20px 0 0;"><a href="${feedUrl}" style="display:inline-block;background:#0f5c4a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:600;">Review in Passline</a></p>
</div>
<p style="${muted}margin:16px 0 0;">You get this email because rate feed notifications are on for ${d.recipient.email} in ${d.org.name}. <a href="${settingsUrl}" style="color:#64666c;">Change notification settings</a> or <a href="${d.unsubscribeUrl}" style="color:#64666c;">unsubscribe</a>.</p>
</div></body></html>`;

  return { subject: digestSubject(d), text: text.join('\n'), html: body.value };
}

/** Queue digests for every workspace with something new. Returns how many emails were queued. */
export function queueFeedDigests(
  repo: Repo,
  feed: FeedService,
  mailer: Mailer,
  today: string,
  autoApplied: Map<number, number> = new Map(),
): number {
  if (!mailer.enabled) return 0;
  let queued = 0;
  for (const orgId of repo.orgIds()) {
    const org = repo.org(orgId)!;
    const users = repo.usersByOrg(orgId).filter((u) => u.notify_feed);
    if (!users.length) continue;

    const updates = feed.pending(orgId);
    const mark = Number(repo.kv(`notice_mark:${orgId}`) ?? 0);
    const fresh = feed.noticesEnabled ? repo.noticesSince(mark, RELEVANT_SCORE) : [];
    const since = addDays(today, -14);
    const items = fresh.length ? repo.products(orgId) : [];
    const notices = fresh
      .filter((n) => n.published_on >= since)
      .map((n) => ({ notice: n, skus: matchNotice({ countries: list(n.countries), hts: list(n.hts) }, items) }))
      .filter((x) => x.skus > 0);
    if (fresh.length) repo.setKv(`notice_mark:${orgId}`, String(Math.max(...fresh.map((n) => n.id))));
    const auto = autoApplied.get(orgId) ?? 0;
    if (!updates.length && !notices.length && !auto) continue;

    const impacts = updates.length ? feed.impacts(org, updates, today) : new Map<string, UpdateImpact>();
    const fingerprint = sha256(
      JSON.stringify([updates.map((u) => `${u.code}:${u.revision}:${u.kind}`), notices.map((n) => n.notice.id), auto ? `auto:${today}:${auto}` : '']),
    ).slice(0, 24);
    for (const u of users) {
      const msg = renderDigest({
        org,
        recipient: u,
        updates,
        impacts,
        autoApplied: auto,
        notices,
        baseUrl: mailer.baseUrl,
        unsubscribeUrl: mailer.unsubscribeUrl(u.id),
      });
      if (
        mailer.enqueue({
          org_id: orgId,
          user_id: u.id,
          kind: 'feed-digest',
          to_addr: u.email,
          subject: msg.subject,
          text_body: msg.text,
          html_body: msg.html,
          headers_json: JSON.stringify(mailer.listUnsubscribeHeaders(u.id)),
          dedupe_key: `feed-digest:${u.id}:${fingerprint}`,
        })
      )
        queued++;
    }
  }
  return queued;
}

const list = (s: string) => s.split(',').filter(Boolean);
