/**
 * Live rate feed service. Pulls the curated measure feed into the global feed library,
 * collects Federal Register notices, and turns feed changes into per-workspace updates.
 *
 * Safety rules:
 *  - A feed document that fails validation is rejected whole; the library keeps its last good state.
 *  - Workspaces never change silently: updates wait for review unless the workspace opted into auto-apply,
 *    and even then a withdrawal (which deletes a measure) always waits for a person.
 */
import { readFile } from 'node:fs/promises';
import type { Repo, Org } from '../repo/repo.js';
import { MEASURE_LIBRARY } from '../db/seed.js';
import {
  FEED_FORMAT, parseFeedDocument, planMerge, pendingUpdates, parseFederalRegister, federalRegisterUrl,
  type FeedUpdate, type FieldChange,
} from '../domain/feed.js';
import { computeLine, type Measure } from '../domain/engine.js';
import { policyOf } from './ledger.js';
import { fmtBp } from '../domain/money.js';

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface FeedConfig {
  /** HTTPS URL of a passline-rate-feed JSON document. */
  url?: string;
  /** Local path of a feed document (takes precedence over the built-in library, not over url). */
  file?: string;
  /** Sent as a bearer token when fetching `url`. */
  token?: string;
  /** Collect Federal Register notices. */
  notices?: boolean;
  /** Minutes between scheduled syncs; 0 or undefined disables the scheduler. */
  intervalMinutes?: number;
  /** Minimum seconds between manual "check now" syncs. */
  manualCooldownSeconds?: number;
  fetch?: FetchFn;
  timeoutMs?: number;
}

export interface SyncResult {
  status: 'ok' | 'warning' | 'error' | 'skipped';
  added: number;
  changed: number;
  withdrawn: number;
  notices: number;
  autoApplied: number;
  /** Updates applied automatically, per workspace. */
  autoAppliedByOrg?: Map<number, number>;
  message: string;
}

export interface UpdateImpact {
  /** Date the comparison is made on: today, or the measure's start if that is later. */
  asOf: string;
  skus: number;
  /** Change in justified surcharge per year at current volumes, in cents. */
  annualCents: number;
}

const MAX_BYTES = 5 * 1024 * 1024;
const IMPACT_BUDGET = 400_000; // product × update evaluations per page view

export class FeedService {
  private inflight: Promise<SyncResult> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastManual = 0;
  private fetchFn: FetchFn;
  /** Called after every completed sync (not skipped ones). Errors are logged, never thrown. */
  onSynced: ((r: SyncResult) => void | Promise<void>) | null = null;

  constructor(
    private repo: Repo,
    private cfg: FeedConfig = {},
    private log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void } = { info() {}, warn() {} },
  ) {
    this.fetchFn = cfg.fetch ?? ((u, i) => fetch(u, i));
    if (cfg.url && !/^https:\/\//i.test(cfg.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(cfg.url))
      throw new Error('RATE_FEED_URL must use https://');
  }

  /** Human-readable name of the configured source. Never includes credentials. */
  get sourceLabel(): string {
    if (this.cfg.url) {
      try {
        return `Rate feed at ${new URL(this.cfg.url).host}`;
      } catch {
        return 'Rate feed';
      }
    }
    if (this.cfg.file) return 'Rate feed file';
    return 'Built-in sample library';
  }
  get noticesEnabled() {
    return !!this.cfg.notices;
  }
  get intervalMinutes() {
    return this.cfg.intervalMinutes ?? 0;
  }

  start() {
    const mins = this.intervalMinutes;
    if (!mins || this.timer) return;
    const run = () => void this.sync('schedule').catch((e) => this.log.warn({ err: e }, 'rate feed sync failed'));
    setTimeout(run, 2000).unref();
    this.timer = setInterval(run, mins * 60_000);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Manual sync, throttled so a busy button can't hammer upstream sources. */
  async syncNow(now = Date.now()): Promise<SyncResult> {
    const cooldown = (this.cfg.manualCooldownSeconds ?? 60) * 1000;
    if (!this.inflight && now - this.lastManual < cooldown)
      return { status: 'skipped', added: 0, changed: 0, withdrawn: 0, notices: 0, autoApplied: 0, message: 'Checked less than a minute ago.' };
    this.lastManual = now;
    return this.sync('manual');
  }

  /** Run one sync. Concurrent callers share the same run. */
  sync(trigger: 'schedule' | 'manual' | 'startup' | 'test'): Promise<SyncResult> {
    this.inflight ??= this.runSync(trigger).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async runSync(trigger: string): Promise<SyncResult> {
    const id = this.repo.startFeedSync(trigger, this.sourceLabel);
    const r: SyncResult = { status: 'ok', added: 0, changed: 0, withdrawn: 0, notices: 0, autoApplied: 0, message: '' };
    const problems: string[] = [];
    try {
      const raw = await this.loadDocument();
      const parsed = parseFeedDocument(raw);
      if (!parsed.ok) throw new Error(`Feed rejected: ${parsed.error}`);
      const plan = planMerge(this.repo.feedMeasures(), parsed.doc.measures);
      this.repo.mergeFeed(plan);
      r.added = plan.insert.length;
      r.changed = plan.update.length;
      r.withdrawn = plan.withdraw.length;
    } catch (e) {
      r.status = 'error';
      problems.push(errText(e));
    }
    if (this.cfg.notices) {
      try {
        r.notices = this.repo.addNotices('federal-register', parseFederalRegister(await this.getJson(federalRegisterUrl(20))));
      } catch (e) {
        if (r.status === 'ok') r.status = 'warning';
        problems.push(`Federal Register: ${errText(e)}`);
      }
    }
    r.autoAppliedByOrg = new Map();
    if (r.status !== 'error' && r.added + r.changed + r.withdrawn > 0) {
      for (const orgId of this.repo.autoFeedOrgs()) {
        const n = this.applyAuto(orgId);
        if (n) r.autoAppliedByOrg.set(orgId, n);
        r.autoApplied += n;
      }
    }
    r.message = problems.join(' · ');
    const { autoAppliedByOrg: _omit, ...row } = r;
    this.repo.endFeedSync(id, { ...row, status: r.status as 'ok' | 'warning' | 'error' });
    this.log.info({ ...row, trigger }, 'rate feed sync finished');
    try {
      await this.onSynced?.(r);
    } catch (e) {
      this.log.warn({ err: e }, 'after-sync hook failed');
    }
    return r;
  }

  private async loadDocument(): Promise<unknown> {
    if (this.cfg.url) {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (this.cfg.token) headers.authorization = `Bearer ${this.cfg.token}`;
      return this.getJson(this.cfg.url, headers);
    }
    if (this.cfg.file) {
      const text = await readFile(this.cfg.file, 'utf8');
      if (text.length > MAX_BYTES) throw new Error('Feed file is larger than 5 MB');
      return parseJson(text);
    }
    return { format: FEED_FORMAT, version: 1, measures: MEASURE_LIBRARY };
  }

  private async getJson(url: string, headers: Record<string, string> = { accept: 'application/json' }): Promise<unknown> {
    const res = await this.fetchFn(url, {
      headers: { 'user-agent': 'Passline rate feed', ...headers },
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 15_000),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES) throw new Error('Response is larger than 5 MB');
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('Response is larger than 5 MB');
    return parseJson(text);
  }

  // ── per-workspace ────────────────────────────────────────────────

  pending(orgId: number): FeedUpdate[] {
    return pendingUpdates(this.repo.measures(orgId), this.repo.feedMeasures(), this.repo.feedDismissals(orgId));
  }

  /** Accept updates by code (or every pending update). Returns how many were applied. */
  apply(orgId: number, userId: number | null, codes: string[] | 'all', opts: { includeWithdrawals?: boolean } = {}): number {
    const want = codes === 'all' ? null : new Set(codes.map((c) => c.toLowerCase()));
    const updates = this.pending(orgId).filter(
      (u) => (want ? want.has(u.code.toLowerCase()) : true) && (u.kind !== 'withdrawn' || want || opts.includeWithdrawals !== false),
    );
    let n = 0;
    this.repo.db.transaction(() => {
      for (const u of updates) {
        if (u.kind === 'withdrawn') {
          if (u.measureId && this.repo.deleteMeasure(orgId, u.measureId)) {
            this.repo.audit(orgId, userId, 'feed.removed', `${u.code}: withdrawn from the rate feed`);
            n++;
          }
          continue;
        }
        const f = u.after!;
        this.repo.linkFeedMeasure(orgId, u.measureId, f);
        this.repo.audit(
          orgId,
          userId,
          u.kind === 'new' && !u.adopts ? 'feed.added' : 'feed.applied',
          u.kind === 'new' && !u.adopts ? `${f.code} ${fmtBp(f.rate_bp)}, from ${f.effective_from}` : `${f.code}: ${describeChanges(u.changes) || 'linked to the rate feed'}`,
        );
        n++;
      }
    })();
    return n;
  }

  /** Ignore an update. The same revision is not offered again; a later feed change is. */
  dismiss(orgId: number, userId: number | null, code: string): boolean {
    const u = this.pending(orgId).find((x) => x.code.toLowerCase() === code.toLowerCase());
    if (!u) return false;
    if (u.measureId && u.kind !== 'new') this.repo.ackFeedRevision(orgId, u.measureId, u.revision);
    else this.repo.dismissFeedCode(orgId, u.code, u.revision);
    this.repo.audit(orgId, userId, 'feed.dismissed', `${u.code} (feed revision ${u.revision})`);
    return true;
  }

  /** Called when a person edits or deletes a feed-linked measure: they have seen the current revision. */
  acknowledgeLocalChange(orgId: number, measure: { id: number; feed_code: string | null }, deleted = false) {
    if (!measure.feed_code) return;
    const f = this.repo.feedMeasures().find((x) => x.code.toLowerCase() === measure.feed_code!.toLowerCase());
    if (!f) return;
    if (deleted) this.repo.dismissFeedCode(orgId, f.code, f.revision);
    else this.repo.ackFeedRevision(orgId, measure.id, f.revision);
  }

  private applyAuto(orgId: number): number {
    return this.apply(orgId, null, 'all', { includeWithdrawals: false });
  }

  /** Estimated effect of each update on the workspace's justified surcharges. */
  impacts(org: Org, updates: FeedUpdate[], today: string): Map<string, UpdateImpact> {
    const out = new Map<string, UpdateImpact>();
    const products = this.repo.products(org.id);
    if (!products.length || products.length * updates.length > IMPACT_BUDGET) return out;
    const measures = this.repo.measures(org.id);
    const policy = policyOf(org);
    for (const u of updates) {
      const after = u.kind === 'withdrawn' ? null : u.after!;
      const asOf = after && after.effective_from > today && (!after.effective_to || after.effective_to >= after.effective_from) ? after.effective_from : today;
      const others = measures.filter((m) => m.id !== u.measureId);
      const next: Measure[] = after ? [...others, { ...after, id: -1 }] : others;
      let skus = 0;
      let annual = 0;
      for (const p of products) {
        const a = computeLine(p, measures, asOf, policy).surcharge_cents;
        const b = computeLine(p, next, asOf, policy).surcharge_cents;
        if (a !== b) {
          skus++;
          annual += (b - a) * p.annual_units;
        }
      }
      out.set(u.code, { asOf, skus, annualCents: annual });
    }
    return out;
  }
}

const FIELD_LABEL: Record<string, string> = {
  name: 'name', authority: 'authority', rate_bp: 'rate', hts_prefixes: 'HTS scope', origins: 'origins',
  excluded_by: 'stacking', effective_from: 'start', effective_to: 'end', refundable: 'refundable',
  source_url: 'source', notes: 'notes',
};

export function describeChanges(changes: FieldChange[]): string {
  return changes
    .map((c) => {
      if (c.field === 'rate_bp') return `rate ${fmtBp(Number(c.before))} → ${fmtBp(Number(c.after))}`;
      if (c.field === 'effective_from' || c.field === 'effective_to') return `${FIELD_LABEL[c.field]} ${c.before ?? 'open'} → ${c.after ?? 'open'}`;
      return `${FIELD_LABEL[c.field]} changed`;
    })
    .join(', ');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Response was not valid JSON');
  }
}

function errText(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'Timed out';
    return e.message.slice(0, 300);
  }
  return String(e).slice(0, 300);
}
