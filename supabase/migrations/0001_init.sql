-- ---------------------------------------------------------------------------
-- Paws of Hope — initial schema (Supabase / PostgreSQL)
--
-- Logical mirror of db/schema.sqlite.sql — keep the two in sync.
-- Applied with:  supabase db push   (or paste into the SQL editor)
--
-- Security model
--   * RLS is enabled on every table.
--   * `anon` (browser-exposed key) can read only published public content.
--   * The application server connects with the direct connection string and
--     performs privileged reads/writes there; `service_role` bypasses RLS.
--   * Financial history is append-only, enforced by triggers below.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Administration & security
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS roles (
  key          TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  permissions  TEXT NOT NULL DEFAULT '[]',
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL,
  password_hash     TEXT,
  name              TEXT NOT NULL,
  role_key          TEXT NOT NULL REFERENCES roles (key),
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'suspended')),
  supabase_user_id  TEXT,
  last_login_at     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_uq ON admin_users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_supabase_uq
  ON admin_users (supabase_user_id) WHERE supabase_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT,
  actor_email  TEXT,
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT,
  details      TEXT,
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
  temp_id             TEXT,
  breed               TEXT,
  sex                 TEXT CHECK (sex IN ('male', 'female', 'unknown') OR sex IS NULL),
  age_estimate        TEXT,
  location            TEXT NOT NULL DEFAULT '',
  district            TEXT,
  story               TEXT NOT NULL DEFAULT '',
  condition           TEXT NOT NULL DEFAULT '',
  assistance_required TEXT NOT NULL DEFAULT '',
  target_amount       DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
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
  goal_amount  DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (goal_amount >= 0),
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
  reference         TEXT NOT NULL UNIQUE,
  dog_id            TEXT REFERENCES dogs (id) ON DELETE SET NULL,
  campaign_id       TEXT REFERENCES campaigns (id) ON DELETE SET NULL,
  amount            DOUBLE PRECISION NOT NULL CHECK (amount > 0),
  currency          TEXT NOT NULL,
  amount_ugx        DOUBLE PRECISION,
  fx_rate           DOUBLE PRECISION,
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
  amount                  DOUBLE PRECISION,
  currency                TEXT,
  fee                     DOUBLE PRECISION NOT NULL DEFAULT 0,
  payload                 TEXT,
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
  amount           DOUBLE PRECISION NOT NULL CHECK (amount > 0),
  currency         TEXT NOT NULL DEFAULT 'UGX',
  description      TEXT NOT NULL,
  expense_date     TEXT NOT NULL,
  dog_id           TEXT REFERENCES dogs (id) ON DELETE SET NULL,
  campaign_id      TEXT REFERENCES campaigns (id) ON DELETE SET NULL,
  recorded_by      TEXT,
  recorded_by_name TEXT,
  amount_ugx       DOUBLE PRECISION,
  fx_rate          DOUBLE PRECISION,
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
  value      TEXT NOT NULL,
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
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'unsubscribed')),
  created_at      TEXT NOT NULL,
  confirmed_at    TEXT,
  unsubscribed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_email_uq
  ON newsletter_subscribers (lower(email));

-- ---------------------------------------------------------------------------
-- Media library
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS media (
  id          TEXT PRIMARY KEY,
  storage     TEXT NOT NULL,
  path        TEXT NOT NULL,
  url         TEXT NOT NULL,
  filename    TEXT,
  mime        TEXT,
  size        INTEGER,
  alt_text    TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_created_idx ON media (created_at DESC);

-- ---------------------------------------------------------------------------
-- Foreign-exchange rates
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fx_rates (
  id             TEXT PRIMARY KEY,
  base           TEXT NOT NULL,
  quote          TEXT NOT NULL,
  rate           DOUBLE PRECISION NOT NULL CHECK (rate > 0),
  effective_from TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS fx_rates_pair_uq ON fx_rates (base, quote, effective_from);

-- ---------------------------------------------------------------------------
-- Append-only enforcement (financial history & audit trail)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forbid_expense_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'expenses are append-only: record a compensating entry instead';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expenses_no_update BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION forbid_expense_mutation();
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION forbid_expense_mutation();

CREATE OR REPLACE FUNCTION forbid_receipt_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'expense receipts cannot be deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expense_receipts_no_delete BEFORE DELETE ON expense_receipts
  FOR EACH ROW EXECUTE FUNCTION forbid_receipt_delete();

CREATE OR REPLACE FUNCTION forbid_txn_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'payment transactions are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_transactions_no_update BEFORE UPDATE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_txn_mutation();
CREATE TRIGGER payment_transactions_no_delete BEFORE DELETE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_txn_mutation();

CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit logs are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- Donation money fields are immutable; only lifecycle status may change.
CREATE OR REPLACE FUNCTION forbid_donation_money_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.amount IS DISTINCT FROM NEW.amount
     OR OLD.currency IS DISTINCT FROM NEW.currency
     OR OLD.reference IS DISTINCT FROM NEW.reference
     OR OLD.dog_id IS DISTINCT FROM NEW.dog_id
     OR OLD.campaign_id IS DISTINCT FROM NEW.campaign_id THEN
    RAISE EXCEPTION 'donation amount, currency, reference and allocation are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donations_money_immutable BEFORE UPDATE ON donations
  FOR EACH ROW EXECUTE FUNCTION forbid_donation_money_mutation();

CREATE OR REPLACE FUNCTION forbid_donation_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'donations cannot be deleted — mark them as refunded instead';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donations_no_delete BEFORE DELETE ON donations
  FOR EACH ROW EXECUTE FUNCTION forbid_donation_delete();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

ALTER TABLE roles                ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users          ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE dogs                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE dog_photos           ENABLE ROW LEVEL SECURITY;
ALTER TABLE dog_updates          ENABLE ROW LEVEL SECURITY;
ALTER TABLE stories              ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns            ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_dogs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE donations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses             ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_receipts     ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings             ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_messages     ENABLE ROW LEVEL SECURITY;
ALTER TABLE newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE media                ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_rates             ENABLE ROW LEVEL SECURITY;

-- Public content (browser / anon key) --------------------------------------
CREATE POLICY dogs_public_read ON dogs
  FOR SELECT USING (published = 1 AND archived_at IS NULL);

CREATE POLICY dog_photos_public_read ON dog_photos
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM dogs d WHERE d.id = dog_photos.dog_id
      AND d.published = 1 AND d.archived_at IS NULL));

CREATE POLICY dog_updates_public_read ON dog_updates
  FOR SELECT USING (status = 'published' AND EXISTS (
    SELECT 1 FROM dogs d WHERE d.id = dog_updates.dog_id
      AND d.published = 1 AND d.archived_at IS NULL));

CREATE POLICY stories_public_read ON stories
  FOR SELECT USING (status = 'published');

CREATE POLICY campaigns_public_read ON campaigns
  FOR SELECT USING (status IN ('active', 'closed'));

CREATE POLICY campaign_dogs_public_read ON campaign_dogs
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM campaigns c WHERE c.id = campaign_dogs.campaign_id
      AND c.status IN ('active', 'closed')));

CREATE POLICY settings_public_read ON settings
  FOR SELECT USING (key LIKE 'public.%' OR key LIKE 'home.%' OR key LIKE 'brand.%'
                    OR key LIKE 'nav.%' OR key LIKE 'footer.%' OR key LIKE 'seo.%'
                    OR key LIKE 'about.%' OR key LIKE 'donate.%' OR key LIKE 'contact.%'
                    OR key LIKE 'faq.%' OR key LIKE 'payments.%');

CREATE POLICY fx_rates_public_read ON fx_rates FOR SELECT USING (true);

-- No anon access at all to: roles, admin_users, audit_logs, donations,
-- payment_transactions, expenses, expense_receipts, contact_messages,
-- newsletter_subscribers, media. (service_role / direct connection bypasses RLS.)
