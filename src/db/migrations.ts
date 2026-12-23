// Versioned SQL migrations. Add new entries at the end; never edit an applied one.
export const MIGRATIONS: { id: number; sql: string }[] = [
  {
    id: 1,
    sql: `
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE contacts (
  id SERIAL PRIMARY KEY,
  wa_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  profile_name TEXT NOT NULL DEFAULT '',
  area TEXT NOT NULL DEFAULT '',
  segment TEXT NOT NULL DEFAULT 'B2C',
  source TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'New',
  opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  opt_in_at TIMESTAMPTZ,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  chat_status TEXT NOT NULL DEFAULT 'open',
  starred BOOLEAN NOT NULL DEFAULT FALSE,
  needs_human BOOLEAN NOT NULL DEFAULT FALSE,
  bot_paused_until TIMESTAMPTZ,
  flow_state JSONB,
  unread_count INTEGER NOT NULL DEFAULT 0,
  last_message_text TEXT NOT NULL DEFAULT '',
  last_message_dir TEXT NOT NULL DEFAULT '',
  last_message_at TIMESTAMPTZ,
  last_inbound_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX contacts_last_msg_idx ON contacts (last_message_at DESC NULLS LAST);
CREATE TABLE campaigns (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  template_name TEXT NOT NULL,
  template_language TEXT NOT NULL DEFAULT 'hi',
  header_image_url TEXT NOT NULL DEFAULT '',
  body_params JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE messages (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  payload JSONB,
  wa_message_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  sent_by TEXT NOT NULL DEFAULT '',
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_contact_idx ON messages (contact_id, id);
CREATE TABLE campaign_recipients (
  id SERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  wa_message_id TEXT,
  error TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ,
  UNIQUE (campaign_id, contact_id)
);
CREATE INDEX campaign_recipients_status_idx ON campaign_recipients (campaign_id, status);
CREATE TABLE visits (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  area TEXT NOT NULL DEFAULT '',
  visit_date DATE NOT NULL,
  slot TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'booked',
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  sheet_synced BOOLEAN NOT NULL DEFAULT FALSE,
  sheet_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
CREATE TABLE events (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  data JSONB,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`,
  },
  {
    id: 2,
    sql: `ALTER TABLE contacts ADD COLUMN snoozed_until TIMESTAMPTZ;`,
  },
  {
    // claimed_at lets a crashed batch be picked up again; login_attempts makes
    // the login limit work across serverless instances; canned replies for the inbox.
    id: 3,
    sql: `
ALTER TABLE campaign_recipients ADD COLUMN claimed_at TIMESTAMPTZ;
CREATE TABLE login_attempts (
  email TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0,
  until TIMESTAMPTZ NOT NULL
);
CREATE TABLE canned_replies (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX visits_contact_idx ON visits (contact_id);
CREATE INDEX contacts_stage_idx ON contacts (stage);
CREATE INDEX messages_campaign_idx ON messages (contact_id, created_at) WHERE campaign_id IS NOT NULL;
`,
  },
  {
    // Supabase publishes every table in the public schema through its REST
    // API. Row level security with no policies closes that door; this app
    // connects as the table owner, which RLS does not limit.
    id: 4,
    sql: `
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE canned_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
`,
  },
  {
    // bot_actions: what the bot answered, per contact, for the per-button limits.
    // reschedules: how often the customer moved a booking.
    id: 5,
    sql: `
CREATE TABLE bot_actions (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bot_actions_contact_idx ON bot_actions (contact_id, action, created_at);
ALTER TABLE bot_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE visits ADD COLUMN reschedules INTEGER NOT NULL DEFAULT 0;
CREATE INDEX messages_bot_idx ON messages (created_at) WHERE sent_by = 'bot';
CREATE INDEX events_contact_type_idx ON events (contact_id, type, created_at);
CREATE INDEX messages_campaign_sent_idx ON messages (contact_id, created_at) WHERE sent_by LIKE 'campaign:%';
`,
  },
  {
    // When the bot sent the brochure PDF ("और जानकारी").
    id: 6,
    sql: `ALTER TABLE contacts ADD COLUMN brochure_sent_at TIMESTAMPTZ;`,
  },
  {
    // Auto campaign: what the telecallers' sheets say about a lead, and one row
    // per morning / evening run (the evening goes to the morning's leads).
    id: 7,
    sql: `
ALTER TABLE contacts ADD COLUMN sheet_status TEXT NOT NULL DEFAULT '';
ALTER TABLE contacts ADD COLUMN sheet_qualified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE contacts ADD COLUMN sheet_interested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE contacts ADD COLUMN lead_date DATE;
ALTER TABLE contacts ADD COLUMN telecaller TEXT NOT NULL DEFAULT '';
CREATE TABLE auto_runs (
  day DATE NOT NULL,
  slot TEXT NOT NULL,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  contact_ids INTEGER[] NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, slot)
);
ALTER TABLE auto_runs ENABLE ROW LEVEL SECURITY;
CREATE INDEX messages_in_idx ON messages (contact_id, created_at) WHERE direction = 'in';
`,
  },
  {
    // RCS: a second channel that runs after WhatsApp and never touches its
    // columns. Only new, nullable / defaulted columns; safe to run twice.
    // campaigns.rcs: "RCS par bhi bhejein" ticked for this campaign.
    // rcs_status: NULL (not for RCS) / queued / sent / delivered / clicked / failed / skipped.
    id: 8,
    sql: `
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS rcs BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_status TEXT;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_error TEXT;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_sent_at TIMESTAMPTZ;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_group TEXT;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_message_id TEXT;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS rcs_claimed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS campaign_recipients_rcs_msg_idx ON campaign_recipients (rcs_message_id) WHERE rcs_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS campaign_recipients_rcs_sent_idx ON campaign_recipients (contact_id, rcs_sent_at) WHERE rcs_sent_at IS NOT NULL;
`,
  },
  {
    // Auto campaign fail rules (failRules.ts): the "WhatsApp nahi" mark
    // (131026 twice; the stage is not changed) and each run's breakdown
    // (fresh / retarget / held back because of failures) for /auto.
    id: 9,
    sql: `
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS no_whatsapp_at TIMESTAMPTZ;
ALTER TABLE auto_runs ADD COLUMN IF NOT EXISTS stats JSONB;
`,
  },
  {
    // RCS log: every RCS the provider was asked to send from "Test bhejo" and
    // every accepted campaign one (cost, daily limit; survives deleting a
    // campaign), customers' RCS replies, and the last raw webhook calls.
    id: 10,
    sql: `
CREATE TABLE IF NOT EXISTS rcs_messages (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  wa_id TEXT NOT NULL,
  template_id TEXT NOT NULL DEFAULT '',
  recipient_id INTEGER,
  message_id TEXT,
  accepted BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS rcs_messages_msg_idx ON rcs_messages (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS rcs_messages_wa_idx ON rcs_messages (wa_id, created_at);
CREATE INDEX IF NOT EXISTS rcs_messages_created_idx ON rcs_messages (created_at);
CREATE TABLE IF NOT EXISTS rcs_replies (
  id SERIAL PRIMARY KEY,
  wa_id TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rcs_webhook_calls (
  id SERIAL PRIMARY KEY,
  method TEXT NOT NULL,
  raw TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE rcs_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE rcs_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE rcs_webhook_calls ENABLE ROW LEVEL SECURITY;
`,
  },
  {
    // WhatsApp leads pushed to the telecaller's dialer (dialerLead.ts): one row
    // per contact, kind of event and IST day. ok: NULL = being sent.
    id: 11,
    sql: `
CREATE TABLE IF NOT EXISTS dialer_pushes (
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  day DATE NOT NULL,
  ok BOOLEAN,
  error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, key, day)
);
ALTER TABLE dialer_pushes ENABLE ROW LEVEL SECURITY;
`,
  },
];
