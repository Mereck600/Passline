/** All SQL lives here. Every query that touches tenant data is scoped by org_id. */
import type { DB } from '../db/db.js';
import type { Measure } from '../domain/engine.js';
import type { CatalogRow } from '../domain/csv.js';
import { copyLibraryToOrg } from '../db/seed.js';
import { randomToken, sha256 } from '../auth/auth.js';

export interface Org {
  id: number;
  name: string;
  pass_through_bp: number;
  rounding_cents: number;
  drift_threshold_bp: number;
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

export const SESSION_TTL_MS = 14 * 24 * 3600 * 1000;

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
      usersByOrg: p('SELECT id, email, name, role, created_at FROM users WHERE org_id = ? ORDER BY id'),
      org: p('SELECT * FROM orgs WHERE id = ?'),
      updPolicy: p('UPDATE orgs SET name = ?, pass_through_bp = ?, rounding_cents = ?, drift_threshold_bp = ? WHERE id = ?'),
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
      insAudit: p('INSERT INTO audit_log (org_id, user_id, action, detail) VALUES (?, ?, ?, ?)'),
      audit: p(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
                WHERE a.org_id = ? ORDER BY a.id DESC LIMIT ?`),
    };
  }

  // ── orgs & users ────────────────────────────────────────────────
  createOrgWithOwner(orgName: string, name: string, email: string, passwordHash: string) {
    return this.db.transaction(() => {
      const orgId = Number(this.s.insOrg.run(orgName).lastInsertRowid);
      const userId = Number(this.s.insUser.run(orgId, email, name, passwordHash, 'owner').lastInsertRowid);
      copyLibraryToOrg(this.db, orgId);
      this.audit(orgId, userId, 'org.created', orgName);
      return { orgId, userId };
    })();
  }
  userByEmail = (email: string) => this.s.userByEmail.get(email) as User | undefined;
  usersByOrg = (orgId: number) => this.s.usersByOrg.all(orgId) as Omit<User, 'password_hash' | 'org_id'>[];
  org = (id: number) => this.s.org.get(id) as Org | undefined;
  updateOrg(orgId: number, o: Pick<Org, 'name' | 'pass_through_bp' | 'rounding_cents' | 'drift_threshold_bp'>) {
    this.s.updPolicy.run(o.name, o.pass_through_bp, o.rounding_cents, o.drift_threshold_bp, orgId);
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
  measures = (orgId: number) => this.s.measures.all(orgId) as (Measure & { notes: string })[];
  measure = (orgId: number, id: number) => this.s.measure.get(orgId, id) as (Measure & { notes: string }) | undefined;
  createMeasure = (orgId: number, m: MeasureInput) => (this.bump(orgId), 0) + Number(this.s.insMeasure.run({ ...m, org_id: orgId }).lastInsertRowid);
  updateMeasure = (orgId: number, id: number, m: MeasureInput) => (this.bump(orgId), this.s.updMeasure.run({ ...m, org_id: orgId, id }).changes === 1);
  deleteMeasure = (orgId: number, id: number) => (this.bump(orgId), this.s.delMeasure.run(orgId, id).changes === 1);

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
