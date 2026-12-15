/** Forward-only migrations. Append new entries; never edit shipped ones. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE orgs (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    pass_through_bp INTEGER NOT NULL DEFAULT 10000,
    rounding_cents INTEGER NOT NULL DEFAULT 1,
    drift_threshold_bp INTEGER NOT NULL DEFAULT 50,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX users_org ON users(org_id);
  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE measures (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    authority TEXT NOT NULL,
    rate_bp INTEGER NOT NULL,
    hts_prefixes TEXT NOT NULL DEFAULT '',
    origins TEXT NOT NULL DEFAULT '*',
    excluded_by TEXT NOT NULL DEFAULT '',
    effective_from TEXT NOT NULL,
    effective_to TEXT,
    refundable INTEGER NOT NULL DEFAULT 0,
    source_url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE(org_id, code)
  );
  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    hts TEXT NOT NULL,
    origin TEXT NOT NULL,
    unit_value_cents INTEGER NOT NULL,
    unit_price_cents INTEGER NOT NULL,
    annual_units INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(org_id, sku COLLATE NOCASE)
  );
  CREATE TABLE schedules (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft','published','superseded')),
    effective_date TEXT NOT NULL,
    pass_through_bp INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    public_token TEXT UNIQUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    published_at TEXT,
    UNIQUE(org_id, version)
  );
  CREATE INDEX schedules_org_status ON schedules(org_id, status);
  CREATE TABLE schedule_lines (
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    product_id INTEGER,
    sku TEXT NOT NULL,
    description TEXT NOT NULL,
    hts TEXT NOT NULL,
    origin TEXT NOT NULL,
    unit_value_cents INTEGER NOT NULL,
    unit_price_cents INTEGER NOT NULL,
    duty_cents INTEGER NOT NULL,
    surcharge_cents INTEGER NOT NULL,
    basis_json TEXT NOT NULL,
    PRIMARY KEY (schedule_id, sku)
  );
  CREATE INDEX schedule_lines_product ON schedule_lines(product_id);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    user_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX audit_org ON audit_log(org_id, id DESC);
  `,
];
