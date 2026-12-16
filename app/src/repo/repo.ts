/** All SQL lives here. Every query that touches tenant data is scoped by org_id. */
import type { DB } from '../db/db.js';
import type { Measure } from '../domain/engine.js';
import type { CatalogRow } from '../domain/csv.js';
import { MEASURE_LIBRARY } from '../db/seed.js';
import type { FeedMeasure, FeedMeasureInput, MeasureFields, Notice } from '../domain/feed.js';
import { analyzeNotice, NOTICE_ANALYSIS_VERSION } from '../domain/notices.js';
import { randomToken, sha256 } from '../auth/auth.js';

export interface Org {
  id: number;
  name: string;
  pass_through_bp: number;
  rounding_cents: number;
  drift_threshold_bp: number;
  feed_mode: 'review' | 'auto';
  created_at: string;
}
export interface User {
  id: number;
  org_id: number;
  email: string;
  name: string;
  password_hash: string;
  role: string;
}
export interface Product extends CatalogRow {
  id: number;
  org_id: number;
  updated_at: string;
}
export interface Schedule {
  id: number;
  org_id: number;
  version: number;
  status: 'draft' | 'published' | 'superseded';
  effective_date: string;
  pass_through_bp: number;
  note: string;
  public_token: string | null;
  created_by: number | null;
  created_at: string;
  published_at: string | null;
  line_count?: number;
}
export interface ScheduleLine {
  schedule_id: number;
  product_id: number | null;
  sku: string;
  description: string;
  hts: string;
  origin: string;
  unit_value_cents: number;
  unit_price_cents: number;
  duty_cents: number;
  surcharge_cents: number;
  basis_json: string;
}
export type MeasureInput = Omit<Measure, 'id'> & { notes: string };
export type MeasureRow = Measure & { notes: string; feed_code: string | null; feed_revision: number };
export interface FeedSync {
  id: number;
  trigger: string;
  source: string;
  status: 'running' | 'ok' | 'warning' | 'error';
  added: number;
  changed: number;
  withdrawn: number;
  notices: number;
  message: string;
  started_at: string;
  finished_at: string | null;
}
export type NoticeRow = Notice & { id: number; source: string; created_at: string; relevance: number; countries: string; hts: string; topics: string };
export interface EmailMessage {
  org_id: number | null;
  user_id: number | null;
  kind: string;
  to_addr: string;
  subject: string;
  text_body: string;
  html_body: string;
  headers_json?: string;
  dedupe_key?: string | null;
}
export interface OutboxRow extends Required<EmailMessage> {
  id: number;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  next_attempt_at: number;
  provider_id: string | null;
  last_error: string;
  created_at: string;
  sent_at: string | null;
}

const MEASURE_COLS = 'code, name, authority, rate_bp, hts_prefixes, origins, excluded_by, effective_from, effective_to, refundable, source_url, notes';
const MEASURE_VALS = '@code, @name, @authority, @rate_bp, @hts_prefixes, @origins, @excluded_by, @effective_from, @effective_to, @refundable, @source_url, @notes';
const MEASURE_SET = `name=@name, authority=@authority, rate_bp=@rate_bp, hts_prefixes=@hts_prefixes, origins=@origins,
  excluded_by=@excluded_by, effective_from=@effective_from, effective_to=@effective_to, refundable=@refundable, source_url=@source_url, notes=@notes`;

export const SESSION_TTL_MS = 14 * 24 * 3600 * 1000;

export interface ApiKey {
  id: number;
  org_id: number;
  name: string;
  prefix: string;
  scope: 'read' | 'write';
  version: string;
  created_by: number | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
export interface ApiRequestLog {
  id: number;
  key_id: number | null;
  key_name: string | null;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  request_id: string;
  error_code: string;
  created_at: string;
}

export class Repo {
  private s;
  /** Per-org write generation: any mutation bumps it, invalidating in-memory caches (single process). */
  private gens = new Map<number, number>();
  generation = (orgId: number) => this.gens.get(orgId) ?? 0;
  bump = (orgId: number) => void this.gens.set(orgId, this.generation(orgId) + 1);
  constructor(public db: DB) {
    const p = (sql: string) => db.prepare(sql);
    this.s = {
      insOrg: p('INSERT INTO orgs (name) VALUES (?)'),
      insUser: p('INSERT INTO users (org_id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)'),
      userByEmail: p('SELECT * FROM users WHERE email = ?'),
      usersByOrg: p('SELECT id, email, name, role, notify_feed, created_at FROM users WHERE org_id = ? ORDER BY id'),
      userById: p('SELECT id, org_id, email, name, role, notify_feed FROM users WHERE id = ?'),
      setNotify: p('UPDATE users SET notify_feed = ? WHERE id = ?'),
      kvGet: p('SELECT value FROM app_kv WHERE key = ?'),
      kvSet: p('INSERT INTO app_kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
      enqueue: p(`INSERT OR IGNORE INTO email_outbox (org_id, user_id, kind, to_addr, subject, text_body, html_body, headers_json, dedupe_key)
                  VALUES (@org_id, @user_id, @kind, @to_addr, @subject, @text_body, @html_body, @headers_json, @dedupe_key)`),
      dueEmails: p(`SELECT * FROM email_outbox WHERE status = 'queued' AND next_attempt_at <= ? ORDER BY id LIMIT ?`),
      emailSent: p(`UPDATE email_outbox SET status = 'sent', attempts = attempts + 1, provider_id = ?, last_error = '', sent_at = datetime('now') WHERE id = ?`),
      emailRetry: p(`UPDATE email_outbox SET status = ?, attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE id = ?`),
      emailSkip: p(`UPDATE email_outbox SET status = 'skipped', last_error = ? WHERE id = ?`),
      emailsForUser: p('SELECT * FROM email_outbox WHERE user_id = ? ORDER BY id DESC LIMIT ?'),
      allEmails: p('SELECT * FROM email_outbox ORDER BY id DESC LIMIT ?'),
      org: p('SELECT * FROM orgs WHERE id = ?'),
      updPolicy: p('UPDATE orgs SET name = ?, pass_through_bp = ?, rounding_cents = ?, drift_threshold_bp = ?, feed_mode = ? WHERE id = ?'),
      insSession: p('INSERT INTO sessions (id_hash, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)'),
      session: p(`SELECT s.csrf, s.expires_at, u.id AS user_id, u.org_id, u.email, u.name, u.role
                  FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`),
      delSession: p('DELETE FROM sessions WHERE id_hash = ?'),
      purgeSessions: p('DELETE FROM sessions WHERE expires_at < ?'),
      products: p(`SELECT * FROM products WHERE org_id = ? ORDER BY sku COLLATE NOCASE`),
      productCount: p('SELECT COUNT(*) AS n FROM products WHERE org_id = ?'),
      product: p('SELECT * FROM products WHERE org_id = ? AND id = ?'),
      productBySku: p('SELECT * FROM products WHERE org_id = ? AND sku = ? COLLATE NOCASE'),
      insProduct: p(`INSERT INTO products (org_id, sku, description, hts, origin, unit_value_cents, unit_price_cents, annual_units)
                     VALUES (@org_id, @sku, @description, @hts, @origin, @unit_value_cents, @unit_price_cents, @annual_units)`),
      updProduct: p(`UPDATE products SET sku=@sku, description=@description, hts=@hts, origin=@origin,
                     unit_value_cents=@unit_value_cents, unit_price_cents=@unit_price_cents, annual_units=@annual_units,
                     updated_at=datetime('now') WHERE org_id=@org_id AND id=@id`),
      delProduct: p('DELETE FROM products WHERE org_id = ? AND id = ?'),
      measures: p('SELECT * FROM measures WHERE org_id = ? ORDER BY effective_from DESC, code'),
      measure: p('SELECT * FROM measures WHERE org_id = ? AND id = ?'),
      insMeasure: p(`INSERT INTO measures (org_id, code, name, authority, rate_bp, hts_prefixes, origins, excluded_by, effective_from, effective_to, refundable, source_url, notes)
                     VALUES (@org_id, @code, @name, @authority, @rate_bp, @hts_prefixes, @origins, @excluded_by, @effective_from, @effective_to, @refundable, @source_url, @notes)`),
      updMeasure: p(`UPDATE measures SET code=@code, name=@name, authority=@authority, rate_bp=@rate_bp, hts_prefixes=@hts_prefixes,
                     origins=@origins, excluded_by=@excluded_by, effective_from=@effective_from, effective_to=@effective_to,
                     refundable=@refundable, source_url=@source_url, notes=@notes WHERE org_id=@org_id AND id=@id`),
      delMeasure: p('DELETE FROM measures WHERE org_id = ? AND id = ?'),
      schedules: p(`SELECT s.*, (SELECT COUNT(*) FROM schedule_lines l WHERE l.schedule_id = s.id) AS line_count
                    FROM schedules s WHERE s.org_id = ? ORDER BY s.version DESC`),
      schedule: p('SELECT * FROM schedules WHERE org_id = ? AND id = ?'),
      liveSchedule: p(`SELECT * FROM schedules WHERE org_id = ? AND status = 'published' LIMIT 1`),
      draftSchedule: p(`SELECT * FROM schedules WHERE org_id = ? AND status = 'draft' LIMIT 1`),
      scheduleByToken: p(`SELECT * FROM schedules WHERE public_token = ? AND status IN ('published','superseded')`),
      maxVersion: p('SELECT COALESCE(MAX(version), 0) AS v FROM schedules WHERE org_id = ?'),
      insSchedule: p(`INSERT INTO schedules (org_id, version, status, effective_date, pass_through_bp, note, created_by)
                      VALUES (?, ?, 'draft', ?, ?, ?, ?)`),
      delSchedule: p(`DELETE FROM schedules WHERE org_id = ? AND id = ? AND status = 'draft'`),
      insLine: p(`INSERT INTO schedule_lines (schedule_id, product_id, sku, description, hts, origin, unit_value_cents, unit_price_cents, duty_cents, surcharge_cents, basis_json)
                  VALUES (@schedule_id, @product_id, @sku, @description, @hts, @origin, @unit_value_cents, @unit_price_cents, @duty_cents, @surcharge_cents, @basis_json)`),
      lines: p('SELECT * FROM schedule_lines WHERE schedule_id = ? ORDER BY sku COLLATE NOCASE'),
      lineBySku: p('SELECT * FROM schedule_lines WHERE schedule_id = ? AND sku = ? COLLATE NOCASE'),
      historic: p(`SELECT * FROM schedules WHERE org_id = ? AND status IN ('published','superseded') ORDER BY version`),
      byVersion: p(`SELECT * FROM schedules WHERE org_id = ? AND version = ? AND status IN ('published','superseded')`),
      supersede: p(`UPDATE schedules SET status = 'superseded' WHERE org_id = ? AND status = 'published'`),
      publish: p(`UPDATE schedules SET status = 'published', public_token = ?, published_at = datetime('now')
                  WHERE org_id = ? AND id = ? AND status = 'draft'`),
      // feed
      feedMeasures: p('SELECT * FROM feed_measures ORDER BY code'),
      insFeed: p(`INSERT INTO feed_measures (${MEASURE_COLS}) VALUES (${MEASURE_VALS})`),
      updFeed: p(`UPDATE feed_measures SET ${MEASURE_SET}, status = 'active', revision = @revision, updated_at = datetime('now') WHERE code = @code`),
      withdrawFeed: p(`UPDATE feed_measures SET status = 'withdrawn', revision = ?, updated_at = datetime('now') WHERE code = ?`),
      copyFeed: p(`INSERT INTO measures (org_id, ${MEASURE_COLS}, feed_code, feed_revision)
                   SELECT ?, ${MEASURE_COLS}, code, revision FROM feed_measures WHERE status = 'active'`),
      insLinked: p(`INSERT INTO measures (org_id, ${MEASURE_COLS}, feed_code, feed_revision)
                    VALUES (@org_id, ${MEASURE_VALS}, @feed_code, @feed_revision)`),
      updLinked: p(`UPDATE measures SET ${MEASURE_SET}, feed_code = @feed_code, feed_revision = @feed_revision WHERE org_id = @org_id AND id = @id`),
      ackMeasure: p('UPDATE measures SET feed_revision = ? WHERE org_id = ? AND id = ?'),
      dismissals: p('SELECT code, revision FROM feed_dismissals WHERE org_id = ?'),
      dismiss: p(`INSERT INTO feed_dismissals (org_id, code, revision) VALUES (?, ?, ?)
                  ON CONFLICT (org_id, code) DO UPDATE SET revision = excluded.revision`),
      autoOrgs: p(`SELECT id FROM orgs WHERE feed_mode = 'auto'`),
      orgIds: p('SELECT id FROM orgs ORDER BY id'),
      insSync: p(`INSERT INTO feed_syncs (trigger, source, status) VALUES (?, ?, 'running')`),
      endSync: p(`UPDATE feed_syncs SET status = @status, added = @added, changed = @changed, withdrawn = @withdrawn,
                  notices = @notices, message = @message, finished_at = datetime('now') WHERE id = @id`),
      syncs: p('SELECT * FROM feed_syncs ORDER BY id DESC LIMIT ?'),
      lastGoodSync: p(`SELECT * FROM feed_syncs WHERE status IN ('ok','warning') ORDER BY id DESC LIMIT 1`),
      failStale: p(`UPDATE feed_syncs SET status = 'error', message = 'Interrupted before it finished.', finished_at = datetime('now') WHERE status = 'running'`),
      insNotice: p(`INSERT OR IGNORE INTO feed_notices (source, external_id, title, url, doc_type, agencies, abstract, published_on, effective_on, relevance, countries, hts, topics)
                    VALUES (@source, @external_id, @title, @url, @doc_type, @agencies, @abstract, @published_on, @effective_on, @relevance, @countries, @hts, @topics)`),
      notices: p('SELECT * FROM feed_notices WHERE relevance >= ? ORDER BY published_on DESC, id DESC LIMIT ?'),
      noticeCounts: p('SELECT COUNT(*) AS total, SUM(relevance >= ?) AS relevant FROM feed_notices'),
      noticesSince: p('SELECT * FROM feed_notices WHERE id > ? AND relevance >= ? ORDER BY id'),
      allNoticeText: p('SELECT id, title, abstract FROM feed_notices'),
      setNoticeAnalysis: p('UPDATE feed_notices SET relevance = @relevance, countries = @countries, hts = @hts, topics = @topics WHERE id = @id'),
      pruneNotices: p('DELETE FROM feed_notices WHERE id NOT IN (SELECT id FROM feed_notices ORDER BY published_on DESC, id DESC LIMIT 300)'),
      // public API
      insKey: p(`INSERT INTO api_keys (org_id, name, prefix, key_hash, scope, version, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`),
      keyByHash: p('SELECT * FROM api_keys WHERE key_hash = ?'),
      keys: p('SELECT id, org_id, name, prefix, scope, version, created_by, created_at, last_used_at, revoked_at FROM api_keys WHERE org_id = ? ORDER BY revoked_at IS NOT NULL, id DESC'),
      revokeKey: p(`UPDATE api_keys SET revoked_at = datetime('now') WHERE org_id = ? AND id = ? AND revoked_at IS NULL`),
      touchKey: p(`UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?`),
      idemGet: p('SELECT request_hash, status, body, created_ms FROM api_idempotency WHERE key_id = ? AND idem_key = ?'),
      idemPut: p('INSERT OR REPLACE INTO api_idempotency (key_id, idem_key, request_hash, status, body, created_ms) VALUES (?, ?, ?, ?, ?, ?)'),
      idemPurge: p('DELETE FROM api_idempotency WHERE created_ms < ?'),
      insReq: p(`INSERT INTO api_requests (org_id, key_id, method, path, status, duration_ms, request_id, error_code) VALUES (@org_id, @key_id, @method, @path, @status, @duration_ms, @request_id, @error_code)`),
      reqs: p(`SELECT r.*, k.name AS key_name FROM api_requests r LEFT JOIN api_keys k ON k.id = r.key_id
               WHERE r.org_id = ? AND (? = 0 OR r.status >= 400) ORDER BY r.id DESC LIMIT ?`),
      pruneReqs: p('DELETE FROM api_requests WHERE org_id = ? AND id <= (SELECT id FROM api_requests WHERE org_id = ? ORDER BY id DESC LIMIT 1 OFFSET 2000)'),
      productsAfter: p(`SELECT * FROM products WHERE org_id = @org_id AND updated_at >= @since
                        AND (sku > @sku COLLATE NOCASE OR (sku = @sku COLLATE NOCASE AND id > @id))
                        ORDER BY sku COLLATE NOCASE, id LIMIT @limit`),
      linesAfter: p(`SELECT * FROM schedule_lines WHERE schedule_id = ? AND sku > ? COLLATE NOCASE ORDER BY sku COLLATE NOCASE LIMIT ?`),
      scheduleByVersionAny: p('SELECT * FROM schedules WHERE org_id = ? AND version = ?'),
      insAudit: p('INSERT INTO audit_log (org_id, user_id, action, detail) VALUES (?, ?, ?, ?)'),
      audit: p(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
                WHERE a.org_id = ? ORDER BY a.id DESC LIMIT ?`),
    };
    this.s.failStale.run();
    if (this.kv('notice_analysis') !== NOTICE_ANALYSIS_VERSION) this.reanalyzeNotices();
    if (this.feedMeasures().length === 0) {
      this.db.transaction(() => {
        for (const m of MEASURE_LIBRARY) this.s.insFeed.run(m);
      })();
    }
  }

  // ── orgs & users ────────────────────────────────────────────────
  createOrgWithOwner(orgName: string, name: string, email: string, passwordHash: string) {
    return this.db.transaction(() => {
      const orgId = Number(this.s.insOrg.run(orgName).lastInsertRowid);
      const userId = Number(this.s.insUser.run(orgId, email, name, passwordHash, 'owner').lastInsertRowid);
      this.s.copyFeed.run(orgId);
      this.audit(orgId, userId, 'org.created', orgName);
      return { orgId, userId };
    })();
  }
  userByEmail = (email: string) => this.s.userByEmail.get(email) as User | undefined;
  usersByOrg = (orgId: number) => this.s.usersByOrg.all(orgId) as (Omit<User, 'password_hash' | 'org_id'> & { notify_feed: number })[];
  org = (id: number) => this.s.org.get(id) as Org | undefined;
  updateOrg(orgId: number, o: Pick<Org, 'name' | 'pass_through_bp' | 'rounding_cents' | 'drift_threshold_bp'> & { feed_mode?: Org['feed_mode'] }) {
    const mode = o.feed_mode ?? this.org(orgId)?.feed_mode ?? 'review';
    this.s.updPolicy.run(o.name, o.pass_through_bp, o.rounding_cents, o.drift_threshold_bp, mode, orgId);
    this.bump(orgId);
  }

  // ── sessions ────────────────────────────────────────────────────
  createSession(userId: number, now = Date.now()) {
    const token = randomToken();
    const csrf = randomToken(24);
    this.s.insSession.run(sha256(token), userId, csrf, now + SESSION_TTL_MS);
    return { token, csrf };
  }
  session(token: string, now = Date.now()) {
    const row = this.s.session.get(sha256(token)) as
      | { csrf: string; expires_at: number; user_id: number; org_id: number; email: string; name: string; role: string }
      | undefined;
    if (!row || row.expires_at < now) return undefined;
    return row;
  }
  deleteSession = (token: string) => void this.s.delSession.run(sha256(token));
  purgeSessions = (now = Date.now()) => this.s.purgeSessions.run(now).changes;

  // ── products ────────────────────────────────────────────────────
  products = (orgId: number) => this.s.products.all(orgId) as Product[];
  productCount = (orgId: number) => (this.s.productCount.get(orgId) as { n: number }).n;
  product = (orgId: number, id: number) => this.s.product.get(orgId, id) as Product | undefined;
  productBySku = (orgId: number, sku: string) => this.s.productBySku.get(orgId, sku) as Product | undefined;
  createProduct(orgId: number, r: CatalogRow): number {
    this.bump(orgId);
    return Number(this.s.insProduct.run({ ...r, org_id: orgId }).lastInsertRowid);
  }
  updateProduct(orgId: number, id: number, r: CatalogRow): boolean {
    this.bump(orgId);
    return this.s.updProduct.run({ ...r, org_id: orgId, id }).changes === 1;
  }
  deleteProduct = (orgId: number, id: number) => (this.bump(orgId), this.s.delProduct.run(orgId, id).changes === 1);
  /** Insert new SKUs, update existing ones (matched case-insensitively by SKU). */
  upsertProducts(orgId: number, rows: CatalogRow[]) {
    let inserted = 0;
    let updated = 0;
    this.bump(orgId);
    this.db.transaction(() => {
      for (const r of rows) {
        const existing = this.productBySku(orgId, r.sku);
        if (existing) {
          this.updateProduct(orgId, existing.id, r);
          updated++;
        } else {
          this.createProduct(orgId, r);
          inserted++;
        }
      }
    })();
    return { inserted, updated };
  }

  // ── measures ────────────────────────────────────────────────────
  measures = (orgId: number) => this.s.measures.all(orgId) as MeasureRow[];
  measure = (orgId: number, id: number) => this.s.measure.get(orgId, id) as MeasureRow | undefined;
  createMeasure = (orgId: number, m: MeasureInput) => (this.bump(orgId), 0) + Number(this.s.insMeasure.run({ ...m, org_id: orgId }).lastInsertRowid);
  updateMeasure = (orgId: number, id: number, m: MeasureInput) => (this.bump(orgId), this.s.updMeasure.run({ ...m, org_id: orgId, id }).changes === 1);
  deleteMeasure = (orgId: number, id: number) => (this.bump(orgId), this.s.delMeasure.run(orgId, id).changes === 1);

  // ── rate feed ───────────────────────────────────────────────────
  feedMeasures = () => this.s.feedMeasures.all() as FeedMeasure[];
  /** Apply a merge plan to the global feed library in one transaction. */
  mergeFeed(plan: { insert: FeedMeasureInput[]; update: { fields: FeedMeasureInput; revision: number }[]; withdraw: { code: string; revision: number }[] }) {
    this.db.transaction(() => {
      for (const m of plan.insert) this.s.insFeed.run(m);
      for (const u of plan.update) this.s.updFeed.run({ ...u.fields, revision: u.revision });
      for (const w of plan.withdraw) this.s.withdrawFeed.run(w.revision, w.code);
    })();
  }
  /** Add a feed measure to a workspace, or overwrite and link an existing one. */
  linkFeedMeasure(orgId: number, measureId: number | null, f: FeedMeasureInput & { revision: number }) {
    const row = { ...pickFields(f), code: f.code, org_id: orgId, feed_code: f.code, feed_revision: f.revision };
    this.bump(orgId);
    if (measureId) return this.s.updLinked.run({ ...row, id: measureId }).changes === 1;
    return this.s.insLinked.run(row).changes === 1;
  }
  /** Mark a workspace measure as having seen feed revision `revision`. */
  ackFeedRevision = (orgId: number, measureId: number, revision: number) => void this.s.ackMeasure.run(revision, orgId, measureId);
  feedDismissals = (orgId: number) =>
    new Map((this.s.dismissals.all(orgId) as { code: string; revision: number }[]).map((d) => [d.code.toLowerCase(), d.revision]));
  dismissFeedCode = (orgId: number, code: string, revision: number) => void this.s.dismiss.run(orgId, code, revision);
  orgIds = () => (this.s.orgIds.all() as { id: number }[]).map((r) => r.id);
  autoFeedOrgs = () => (this.s.autoOrgs.all() as { id: number }[]).map((r) => r.id);
  startFeedSync = (trigger: string, source: string) => Number(this.s.insSync.run(trigger, source).lastInsertRowid);
  endFeedSync = (id: number, r: Pick<FeedSync, 'status' | 'added' | 'changed' | 'withdrawn' | 'notices' | 'message'>) =>
    void this.s.endSync.run({ ...r, message: r.message.slice(0, 1000), id });
  feedSyncs = (limit = 10) => this.s.syncs.all(limit) as FeedSync[];
  lastGoodFeedSync = () => this.s.lastGoodSync.get() as FeedSync | undefined;
  /** Store notices, ignoring ones already seen. Returns how many were new. */
  addNotices(source: string, notices: Notice[]): number {
    return this.db.transaction(() => {
      let n = 0;
      for (const x of notices) n += this.s.insNotice.run({ ...x, ...analysisCols(x), source }).changes;
      this.s.pruneNotices.run();
      return n;
    })();
  }
  /** Newest notices; `minRelevance` 0 or less includes everything. */
  notices = (limit = 20, minRelevance = -100) => this.s.notices.all(minRelevance, limit) as NoticeRow[];
  noticeCounts = (minRelevance: number) => {
    const r = this.s.noticeCounts.get(minRelevance) as { total: number; relevant: number | null };
    return { total: r.total, relevant: r.relevant ?? 0 };
  };
  noticesSince = (id: number, minRelevance: number) => this.s.noticesSince.all(id, minRelevance) as NoticeRow[];
  /** Re-score stored notices after the analysis rules change. */
  reanalyzeNotices() {
    this.db.transaction(() => {
      for (const r of this.s.allNoticeText.all() as { id: number; title: string; abstract: string }[])
        this.s.setNoticeAnalysis.run({ id: r.id, ...analysisCols(r) });
      this.setKv('notice_analysis', NOTICE_ANALYSIS_VERSION);
    })();
  }

  // ── key/value, notification preferences and email outbox ───────
  kv = (key: string) => (this.s.kvGet.get(key) as { value: string } | undefined)?.value;
  setKv = (key: string, value: string) => void this.s.kvSet.run(key, value);
  userById = (id: number) =>
    this.s.userById.get(id) as Pick<User, 'id' | 'org_id' | 'email' | 'name' | 'role'> & { notify_feed: number } | undefined;
  setNotifyFeed = (userId: number, on: boolean) => this.s.setNotify.run(on ? 1 : 0, userId).changes === 1;
  /** Queue an email. A repeated dedupe key is ignored; returns whether a row was added. */
  enqueueEmail = (m: EmailMessage) =>
    this.s.enqueue.run({ headers_json: '{}', dedupe_key: null, ...m }).changes === 1;
  dueEmails = (now: number, limit = 20) => this.s.dueEmails.all(now, limit) as OutboxRow[];
  markEmailSent = (id: number, providerId: string) => void this.s.emailSent.run(providerId, id);
  markEmailRetry = (id: number, status: 'queued' | 'failed', nextAt: number, error: string) =>
    void this.s.emailRetry.run(status, nextAt, error.slice(0, 500), id);
  markEmailSkipped = (id: number, reason: string) => void this.s.emailSkip.run(reason, id);
  emailsForUser = (userId: number, limit = 10) => this.s.emailsForUser.all(userId, limit) as OutboxRow[];
  allEmails = (limit = 50) => this.s.allEmails.all(limit) as OutboxRow[];

  // ── public API ──────────────────────────────────────────────────
  private keyTouched = new Map<number, number>();
  private reqInserts = 0;
  createApiKey(orgId: number, userId: number, name: string, scope: 'read' | 'write', version: string) {
    const token = `pl_live_${randomToken(24)}`;
    const id = Number(this.s.insKey.run(orgId, name, token.slice(0, 12), sha256(token), scope, version, userId).lastInsertRowid);
    this.audit(orgId, userId, 'api.key_created', `${name} (${scope === 'write' ? 'read and write' : 'read only'})`);
    return { id, token };
  }
  apiKeyByToken = (token: string) => this.s.keyByHash.get(sha256(token)) as ApiKey | undefined;
  apiKeys = (orgId: number) => this.s.keys.all(orgId) as ApiKey[];
  revokeApiKey(orgId: number, userId: number, id: number) {
    const k = this.apiKeys(orgId).find((x) => x.id === id);
    if (!k || this.s.revokeKey.run(orgId, id).changes !== 1) return false;
    this.audit(orgId, userId, 'api.key_revoked', k.name);
    return true;
  }
  /** Record use, at most once a minute per key, so reads don't turn into a write per request. */
  touchApiKey(id: number, now = Date.now()) {
    if (now - (this.keyTouched.get(id) ?? 0) < 60_000) return;
    this.keyTouched.set(id, now);
    this.s.touchKey.run(id);
  }
  idempotencyGet = (keyId: number, idemKey: string) =>
    this.s.idemGet.get(keyId, idemKey) as { request_hash: string; status: number; body: string; created_ms: number } | undefined;
  idempotencyPut = (keyId: number, idemKey: string, hash: string, status: number, body: string, now = Date.now()) =>
    void this.s.idemPut.run(keyId, idemKey, hash, status, body, now);
  purgeIdempotency = (olderThanMs: number) => this.s.idemPurge.run(olderThanMs).changes;
  logApiRequest(r: { org_id: number; key_id: number | null; method: string; path: string; status: number; duration_ms: number; request_id: string; error_code: string }) {
    this.s.insReq.run(r);
    if (++this.reqInserts % 200 === 0) this.s.pruneReqs.run(r.org_id, r.org_id);
  }
  apiRequests = (orgId: number, limit = 50, errorsOnly = false) => this.s.reqs.all(orgId, errorsOnly ? 1 : 0, limit) as ApiRequestLog[];
  /** Keyset page of products ordered by SKU (case-insensitive), then id. */
  productsPage = (orgId: number, after: { sku: string; id: number } | null, limit: number, since = '') =>
    this.s.productsAfter.all({ org_id: orgId, sku: after?.sku ?? '', id: after?.id ?? 0, limit, since }) as Product[];
  linesPage = (scheduleId: number, afterSku: string, limit: number) => this.s.linesAfter.all(scheduleId, afterSku, limit) as ScheduleLine[];
  scheduleByVersion = (orgId: number, version: number) => this.s.scheduleByVersionAny.get(orgId, version) as Schedule | undefined;

  // ── schedules ───────────────────────────────────────────────────
  schedules = (orgId: number) => this.s.schedules.all(orgId) as Schedule[];
  schedule = (orgId: number, id: number) => this.s.schedule.get(orgId, id) as Schedule | undefined;
  liveSchedule = (orgId: number) => this.s.liveSchedule.get(orgId) as Schedule | undefined;
  draftSchedule = (orgId: number) => this.s.draftSchedule.get(orgId) as Schedule | undefined;
  scheduleByToken = (token: string) => this.s.scheduleByToken.get(token) as Schedule | undefined;
  lines = (scheduleId: number) => this.s.lines.all(scheduleId) as ScheduleLine[];
  lineBySku = (scheduleId: number, sku: string) => this.s.lineBySku.get(scheduleId, sku) as ScheduleLine | undefined;
  /** Published and superseded schedules, oldest first. */
  historicSchedules = (orgId: number) => this.s.historic.all(orgId) as Schedule[];
  publishedVersion = (orgId: number, version: number) => this.s.byVersion.get(orgId, version) as Schedule | undefined;

  /** Replace any existing draft with a new one containing `lines`. */
  createDraft(
    orgId: number,
    userId: number,
    effectiveDate: string,
    passThroughBp: number,
    note: string,
    lines: Omit<ScheduleLine, 'schedule_id'>[],
  ): number {
    return this.db.transaction(() => {
      const old = this.draftSchedule(orgId);
      if (old) this.s.delSchedule.run(orgId, old.id);
      const version = (this.s.maxVersion.get(orgId) as { v: number }).v + 1;
      const id = Number(this.s.insSchedule.run(orgId, version, effectiveDate, passThroughBp, note, userId).lastInsertRowid);
      for (const l of lines) this.s.insLine.run({ ...l, schedule_id: id });
      this.bump(orgId);
      this.audit(orgId, userId, 'schedule.drafted', `v${version}, ${lines.length} lines, effective ${effectiveDate}`);
      return id;
    })();
  }
  deleteDraft = (orgId: number, id: number) => (this.bump(orgId), this.s.delSchedule.run(orgId, id).changes === 1);

  publish(orgId: number, userId: number, id: number): string | null {
    return this.db.transaction(() => {
      const s = this.schedule(orgId, id);
      if (!s || s.status !== 'draft') return null;
      this.s.supersede.run(orgId);
      const token = randomToken(24);
      this.s.publish.run(token, orgId, id);
      this.bump(orgId);
      this.audit(orgId, userId, 'schedule.published', `v${s.version}, effective ${s.effective_date}`);
      return token;
    })();
  }

  // ── audit ───────────────────────────────────────────────────────
  audit(orgId: number, userId: number | null, action: string, detail = '') {
    this.s.insAudit.run(orgId, userId, action, detail.slice(0, 500));
  }
  auditLog = (orgId: number, limit = 50) =>
    this.s.audit.all(orgId, limit) as { id: number; action: string; detail: string; created_at: string; user_name: string | null }[];
}

const pickFields = (m: MeasureFields): MeasureFields => ({
  name: m.name,
  authority: m.authority,
  rate_bp: m.rate_bp,
  hts_prefixes: m.hts_prefixes,
  origins: m.origins,
  excluded_by: m.excluded_by,
  effective_from: m.effective_from,
  effective_to: m.effective_to ?? null,
  refundable: m.refundable ? 1 : 0,
  source_url: m.source_url,
  notes: m.notes,
});

function analysisCols(n: { title: string; abstract: string }) {
  const a = analyzeNotice(n);
  return { relevance: a.score, countries: a.countries.join(','), hts: a.hts.join(','), topics: a.topics.join(',') };
}
