-- ---------------------------------------------------------------------------
-- Paws of Hope — local development schema (SQLite / node:sqlite)
--
-- This file is the development counterpart of supabase/migrations/0001_init.sql.
-- The two MUST stay logically identical: same tables, columns, constraints,
-- indexes and triggers. `scripts/check-schema-parity.ts` compares them.
--
-- Conventions (portable across SQLite and Postgres):
--   * primary keys are application-generated TEXT (UUID v4)
--   * timestamps are TEXT, ISO-8601 UTC ("2026-12-29T10:00:00.000Z")
--   * booleans are INTEGER 0/1 with CHECK constraints
--   * money is REAL (IEEE-754 double) paired with an explicit ISO-4217 currency
-- ---------------------------------------------------------------------------

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Administration & security
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS roles (
  key          TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  permissions  TEXT NOT NULL DEFAULT '[]',  -- JSON array of permission strings
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL,
  password_hash     TEXT,                    -- scrypt hash (local auth mode only)
  name              TEXT NOT NULL,
  role_key          TEXT NOT NULL REFERENCES roles (key),
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'suspended')),
  supabase_user_id  TEXT,                    -- Supabase Auth uid (supabase auth mode)
  last_login_at     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_uq
  ON admin_users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_supabase_uq
  ON admin_users (supabase_user_id) WHERE supabase_user_id IS NOT NULL;

-- Append-only activity trail for every privileged action.
CREATE TABLE IF NOT EXISTS audit_logs (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT,
  actor_email  TEXT,
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT,
  details      TEXT,                          -- JSON
  ip           TEXT,
  user_agent   TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity ON audit_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Dogs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS dogs (
  id                  TEXT PRIMARY KEY,
  slug                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  temp_id             TEXT,                   -- temporary field identification
  breed               TEXT,
  sex                 TEXT CHECK (sex IN ('male', 'female', 'unknown') OR sex IS NULL),
  age_estimate        TEXT,
  location            TEXT NOT NULL DEFAULT '',
  district            TEXT,
  story               TEXT NOT NULL DEFAULT '',
  condition           TEXT NOT NULL DEFAULT '',
  assistance_required TEXT NOT NULL DEFAULT '',
  target_amount       REAL NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
  currency            TEXT NOT NULL DEFAULT 'UGX',
  status              TEXT NOT NULL
                      CHECK (status IN ('needs_assistance', 'treating',
                                        'recovering', 'recovered', 'rehomed')),
  published           INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  featured            INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  cover_photo_url     TEXT,
  intake_date         TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  archived_at         TEXT
);
CREATE INDEX IF NOT EXISTS dogs_status_idx    ON dogs (status);
CREATE INDEX IF NOT EXISTS dogs_published_idx ON dogs (published, featured);
CREATE INDEX IF NOT EXISTS dogs_archived_idx  ON dogs (archived_at);

CREATE TABLE IF NOT EXISTS dog_photos (
  id          TEXT PRIMARY KEY,
  dog_id      TEXT NOT NULL REFERENCES dogs (id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  alt_text    TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_cover    INTEGER NOT NULL DEFAULT 0 CHECK (is_cover IN (0, 1)),
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dog_photos_dog_idx ON dog_photos (dog_id, sort_order);

CREATE TABLE IF NOT EXISTS dog_updates (
  id         TEXT PRIMARY KEY,
  dog_id     TEXT NOT NULL REFERENCES dogs (id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'published'
             CHECK (status IN ('draft', 'published')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dog_updates_dog_idx ON dog_updates (dog_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Rescue stories (articles)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS stories (
  id           TEXT PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  excerpt      TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  cover_image  TEXT,
  dog_id       TEXT REFERENCES dogs (id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'published')),
  published_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stories_status_idx ON stories (status, published_at DESC);

-- ---------------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS campaigns (
  id           TEXT PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  goal_amount  REAL NOT NULL DEFAULT 0 CHECK (goal_amount >= 0),
  currency     TEXT NOT NULL DEFAULT 'UGX',
  start_date   TEXT,
  end_date     TEXT,
  status       TEXT NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'active', 'paused', 'closed')),
  cover_image  TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns (status, start_date DESC);

CREATE TABLE IF NOT EXISTS campaign_dogs (
  campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  dog_id      TEXT NOT NULL REFERENCES dogs (id) ON DELETE CASCADE,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (campaign_id, dog_id)
);

-- ---------------------------------------------------------------------------
-- Donations & payment transactions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS donations (
  id                TEXT PRIMARY KEY,
  reference         TEXT NOT NULL UNIQUE,     -- our reference, shown to donor
  dog_id            TEXT REFERENCES dogs (id) ON DELETE SET NULL,
  campaign_id       TEXT REFERENCES campaigns (id) ON DELETE SET NULL,
  amount            REAL NOT NULL CHECK (amount > 0),
  currency          TEXT NOT NULL,
  amount_ugx        REAL,                     -- converted at confirmation time
  fx_rate           REAL,                     -- rate used for the conversion
  donor_name        TEXT,
  donor_email       TEXT,
  is_anonymous      INTEGER NOT NULL DEFAULT 0 CHECK (is_anonymous IN (0, 1)),
  message           TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'completed', 'failed',
                                      'cancelled', 'refunded')),
  payment_provider  TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  completed_at      TEXT,
  refunded_at       TEXT,
  receipt_sent_at   TEXT
);
CREATE INDEX IF NOT EXISTS donations_status_idx  ON donations (status, created_at DESC);
CREATE INDEX IF NOT EXISTS donations_dog_idx     ON donations (dog_id, status);
CREATE INDEX IF NOT EXISTS donations_campaign_idx ON donations (campaign_id, status);
CREATE INDEX IF NOT EXISTS donations_created_idx ON donations (created_at DESC);
CREATE INDEX IF NOT EXISTS donations_email_idx   ON donations (donor_email);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id                      TEXT PRIMARY KEY,
  donation_id             TEXT NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  provider                TEXT NOT NULL,
  provider_reference      TEXT,
  provider_transaction_id TEXT,
  status                  TEXT NOT NULL,
  amount                  REAL,
  currency                TEXT,
  fee                     REAL NOT NULL DEFAULT 0,
  payload                 TEXT,               -- JSON, provider callback (sanitised)
  created_at              TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_txn_provider_txid_uq
  ON payment_transactions (provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_txn_donation_idx ON payment_transactions (donation_id);

-- ---------------------------------------------------------------------------
-- Expenses (append-only financial history)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS expenses (
  id               TEXT PRIMARY KEY,
  category         TEXT NOT NULL
                   CHECK (category IN ('veterinary', 'medication', 'food',
                                       'transport', 'shelter', 'other')),
  amount           REAL NOT NULL CHECK (amount > 0),
  currency         TEXT NOT NULL DEFAULT 'UGX',
  description      TEXT NOT NULL,
  expense_date     TEXT NOT NULL,
  dog_id           TEXT REFERENCES dogs (id) ON DELETE SET NULL,
  campaign_id      TEXT REFERENCES campaigns (id) ON DELETE SET NULL,
  recorded_by      TEXT,
  recorded_by_name TEXT,
  amount_ugx       REAL,
  fx_rate          REAL,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS expenses_date_idx ON expenses (expense_date DESC);
CREATE INDEX IF NOT EXISTS expenses_dog_idx  ON expenses (dog_id);
CREATE INDEX IF NOT EXISTS expenses_cat_idx  ON expenses (category);

CREATE TABLE IF NOT EXISTS expense_receipts (
  id         TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  url        TEXT NOT NULL,
  filename   TEXT,
  mime       TEXT,
  size       INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS expense_receipts_expense_idx ON expense_receipts (expense_id);

-- ---------------------------------------------------------------------------
-- Website content settings (public content only — secrets live in env vars)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,                   -- JSON-encoded value
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- ---------------------------------------------------------------------------
-- Contact & newsletter
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS contact_messages (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL,
  subject    TEXT NOT NULL DEFAULT '',
  message    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'unread'
             CHECK (status IN ('unread', 'read', 'replied')),
  created_at TEXT NOT NULL,
  read_at    TEXT
);
CREATE INDEX IF NOT EXISTS contact_status_idx ON contact_messages (status, created_at DESC);

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'unsubscribed')),
  created_at     TEXT NOT NULL,
  confirmed_at   TEXT,
  unsubscribed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_email_uq
  ON newsletter_subscribers (lower(email));

-- ---------------------------------------------------------------------------
-- Media library (images referenced by settings, stories, campaigns)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS media (
  id          TEXT PRIMARY KEY,
  storage     TEXT NOT NULL,                  -- 'local' | 'supabase'
  path        TEXT NOT NULL,                  -- storage key / relative path
  url         TEXT NOT NULL,                  -- publicly reachable URL
  filename    TEXT,
  mime        TEXT,
  size        INTEGER,
  alt_text    TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_created_idx ON media (created_at DESC);

-- ---------------------------------------------------------------------------
-- Foreign-exchange rates used to snapshot UGX equivalents
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fx_rates (
  id            TEXT PRIMARY KEY,
  base          TEXT NOT NULL,                -- e.g. 'USD'
  quote         TEXT NOT NULL,                -- e.g. 'UGX'
  rate          REAL NOT NULL CHECK (rate > 0),
  effective_from TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS fx_rates_pair_uq ON fx_rates (base, quote, effective_from);

-- ---------------------------------------------------------------------------
-- Append-only enforcement for financial history & audit trail.
-- Corrections are made by appending compensating records, never by rewriting.
-- ---------------------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS expenses_no_update
BEFORE UPDATE ON expenses
BEGIN
  SELECT RAISE(ABORT, 'expenses are append-only: record a compensating entry instead');
END;

CREATE TRIGGER IF NOT EXISTS expenses_no_delete
BEFORE DELETE ON expenses
BEGIN
  SELECT RAISE(ABORT, 'expenses are append-only and cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS expense_receipts_no_delete
BEFORE DELETE ON expense_receipts
BEGIN
  SELECT RAISE(ABORT, 'expense receipts cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS payment_transactions_no_update
BEFORE UPDATE ON payment_transactions
BEGIN
  SELECT RAISE(ABORT, 'payment transactions are append-only');
END;

CREATE TRIGGER IF NOT EXISTS payment_transactions_no_delete
BEFORE DELETE ON payment_transactions
BEGIN
  SELECT RAISE(ABORT, 'payment transactions cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit logs are append-only');
END;

CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit logs cannot be deleted');
END;

-- Donation money fields are immutable; only lifecycle status may change.
CREATE TRIGGER IF NOT EXISTS donations_money_immutable
BEFORE UPDATE ON donations
WHEN OLD.amount <> NEW.amount
  OR OLD.currency <> NEW.currency
  OR OLD.reference <> NEW.reference
  OR OLD.dog_id IS NOT NEW.dog_id
  OR OLD.campaign_id IS NOT NEW.campaign_id
BEGIN
  SELECT RAISE(ABORT, 'donation amount, currency, reference and allocation are immutable');
END;

CREATE TRIGGER IF NOT EXISTS donations_no_delete
BEFORE DELETE ON donations
BEGIN
  SELECT RAISE(ABORT, 'donations cannot be deleted — mark them as refunded instead');
END;
