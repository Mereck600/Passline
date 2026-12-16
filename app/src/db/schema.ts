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
  `,  `
  CREATE TABLE feed_measures (
    code TEXT PRIMARY KEY COLLATE NOCASE,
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
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','withdrawn')),
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE feed_syncs (
    id INTEGER PRIMARY KEY,
    trigger TEXT NOT NULL,
    source TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running','ok','warning','error')),
    added INTEGER NOT NULL DEFAULT 0,
    changed INTEGER NOT NULL DEFAULT 0,
    withdrawn INTEGER NOT NULL DEFAULT 0,
    notices INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT
  );
  CREATE TABLE feed_notices (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    doc_type TEXT NOT NULL DEFAULT '',
    agencies TEXT NOT NULL DEFAULT '',
    abstract TEXT NOT NULL DEFAULT '',
    published_on TEXT NOT NULL,
    effective_on TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX feed_notices_published ON feed_notices(published_on DESC, id DESC);
  CREATE TABLE feed_dismissals (
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    code TEXT NOT NULL COLLATE NOCASE,
    revision INTEGER NOT NULL,
    PRIMARY KEY (org_id, code)
  );
  ALTER TABLE measures ADD COLUMN feed_code TEXT;
  ALTER TABLE measures ADD COLUMN feed_revision INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orgs ADD COLUMN feed_mode TEXT NOT NULL DEFAULT 'review';
  UPDATE measures SET feed_code = code WHERE code IN
    ('S301-CN-L1-3','S301-CN-L4A','S232-STEEL','S232-ALU','IEEPA-CN','IEEPA-RECIP','S122-GLOBAL','S301-FL','SCN-EXCAP');
  `,  `
  ALTER TABLE users ADD COLUMN notify_feed INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE feed_notices ADD COLUMN relevance INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE feed_notices ADD COLUMN countries TEXT NOT NULL DEFAULT '';
  ALTER TABLE feed_notices ADD COLUMN hts TEXT NOT NULL DEFAULT '';
  ALTER TABLE feed_notices ADD COLUMN topics TEXT NOT NULL DEFAULT '';
  CREATE TABLE email_outbox (
    id INTEGER PRIMARY KEY,
    org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    to_addr TEXT NOT NULL,
    subject TEXT NOT NULL,
    text_body TEXT NOT NULL,
    html_body TEXT NOT NULL,
    headers_json TEXT NOT NULL DEFAULT '{}',
    dedupe_key TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    provider_id TEXT,
    last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at TEXT
  );
  CREATE INDEX email_outbox_due ON email_outbox(status, next_attempt_at);
  CREATE INDEX email_outbox_user ON email_outbox(user_id, id DESC);
  CREATE TABLE app_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,  `
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    scope TEXT NOT NULL CHECK (scope IN ('read','write')),
    version TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX api_keys_org ON api_keys(org_id, id DESC);
  CREATE TABLE api_idempotency (
    key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    idem_key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    status INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_ms INTEGER NOT NULL,
    PRIMARY KEY (key_id, idem_key)
  );
  CREATE INDEX api_idempotency_age ON api_idempotency(created_ms);
  CREATE TABLE api_requests (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    key_id INTEGER,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    error_code TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX api_requests_org ON api_requests(org_id, id DESC);
  CREATE INDEX products_org_updated ON products(org_id, updated_at);
  `,
];
