CREATE TABLE IF NOT EXISTS orgs(id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'owner', active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, token_version INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS reset_tokens(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS routers(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, name TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL DEFAULT 443,
  username TEXT NOT NULL, password_enc TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unknown', last_seen TEXT);
CREATE TABLE IF NOT EXISTS packages(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL,
  duration_minutes INTEGER NOT NULL, data_mb INTEGER, profile TEXT NOT NULL DEFAULT 'default', active INTEGER NOT NULL DEFAULT 1, router_id INTEGER, download_mbps REAL NOT NULL DEFAULT 0, upload_mbps REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS vouchers(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, package_id INTEGER NOT NULL, router_id INTEGER, code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'unused', pushed INTEGER NOT NULL DEFAULT 0, push_error TEXT, payment_id INTEGER, suspended INTEGER NOT NULL DEFAULT 0, activated_at INTEGER, expires_at INTEGER, duration_seconds INTEGER, cash_recordable INTEGER NOT NULL DEFAULT 1, is_bonus INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, package_id INTEGER NOT NULL, router_id INTEGER, reference TEXT NOT NULL UNIQUE,
  provider_ref TEXT, phone TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', voucher_id INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
CREATE INDEX IF NOT EXISTS i_v ON vouchers(org_id,status);
CREATE INDEX IF NOT EXISTS i_v_bonus ON vouchers(org_id,is_bonus,status);
CREATE INDEX IF NOT EXISTS i_p ON payments(org_id,status);
CREATE TABLE IF NOT EXISTS settings(org_id INTEGER PRIMARY KEY, json TEXT NOT NULL DEFAULT '{}');

-- Cash sales for vouchers generated from the dashboard. One sale per voucher.
CREATE TABLE IF NOT EXISTS voucher_sales(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, voucher_id INTEGER NOT NULL UNIQUE REFERENCES vouchers(id), package_id INTEGER NOT NULL, amount INTEGER NOT NULL CHECK(amount>=0), method TEXT NOT NULL DEFAULT 'cash', reference TEXT NOT NULL UNIQUE, sold_by INTEGER, sold_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS i_vs_org_date ON voucher_sales(org_id,sold_at);
-- ChopaNet ISP Operations. Safe to run more than once; no changes to voucher/payment tables.
CREATE TABLE IF NOT EXISTS ops_config (
 org_id INTEGER PRIMARY KEY REFERENCES orgs(id), speed_url TEXT NOT NULL DEFAULT '',
 agent_hash TEXT UNIQUE, sms_enabled INTEGER NOT NULL DEFAULT 0, sms_user TEXT NOT NULL DEFAULT '',
 sms_secret TEXT NOT NULL DEFAULT '', sms_to TEXT NOT NULL DEFAULT '', sms_sender TEXT NOT NULL DEFAULT '',
 sms_sandbox INTEGER NOT NULL DEFAULT 1, telegram_enabled INTEGER NOT NULL DEFAULT 0,
 telegram_secret TEXT NOT NULL DEFAULT '', telegram_chat TEXT NOT NULL DEFAULT '',
 alert_since TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ops_devices (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('olt','ap','switch','router','wan','other')),
 host TEXT NOT NULL, snmp INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL DEFAULT 'unknown', sampled_at INTEGER, ping_ms REAL, jitter_ms REAL, loss_pct REAL,
 snmp_state TEXT NOT NULL DEFAULT 'unknown', sysname TEXT, uptime TEXT, note TEXT
);
CREATE INDEX IF NOT EXISTS ops_devices_org ON ops_devices(org_id,active);
CREATE TABLE IF NOT EXISTS ops_samples (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, device_id INTEGER NOT NULL,
 sampled_at INTEGER NOT NULL, ping_ms REAL,jitter_ms REAL,loss_pct REAL, snmp_state TEXT NOT NULL, status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_samples_lookup ON ops_samples(org_id,device_id,sampled_at);
CREATE TABLE IF NOT EXISTS ops_techs (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ops_tickets (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), router_id INTEGER, ref TEXT NOT NULL UNIQUE,
 customer TEXT NOT NULL, phone TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','closed')),
 priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','urgent')),
 tech_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 notes TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'office', ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ops_ticket_reads (
 org_id INTEGER NOT NULL, user_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL,
 PRIMARY KEY(org_id,user_id,ticket_id),
 FOREIGN KEY(ticket_id) REFERENCES ops_tickets(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ops_tickets_org ON ops_tickets(org_id, status, id);
CREATE INDEX IF NOT EXISTS ops_tickets_rate ON ops_tickets(org_id,created_at,phone,ip_hash);
CREATE TABLE IF NOT EXISTS ops_stock (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL, sku TEXT NOT NULL,
 category TEXT NOT NULL, location TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0),
 minimum INTEGER NOT NULL DEFAULT 0 CHECK(minimum>=0), unit TEXT NOT NULL DEFAULT 'pcs', UNIQUE(org_id,sku)
);
CREATE TABLE IF NOT EXISTS ops_stock_moves (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, stock_id INTEGER NOT NULL REFERENCES ops_stock(id),
 delta INTEGER NOT NULL, note TEXT NOT NULL, actor INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ops_stock_moves_org ON ops_stock_moves(org_id, stock_id, id);
CREATE TABLE IF NOT EXISTS ops_events (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, event_key TEXT NOT NULL, kind TEXT NOT NULL,
 message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(org_id,event_key)
);
CREATE INDEX IF NOT EXISTS ops_events_org ON ops_events(org_id,id);
CREATE TABLE IF NOT EXISTS ops_delivery (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, event_id INTEGER NOT NULL, channel TEXT NOT NULL,
 state TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(org_id,event_id,channel)
);
CREATE TRIGGER IF NOT EXISTS ops_stock_move_guard BEFORE INSERT ON ops_stock_moves
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM ops_stock WHERE id=NEW.stock_id AND org_id=NEW.org_id AND quantity+NEW.delta BETWEEN 0 AND 1000000) THEN RAISE(ABORT,'stock quantity invalid') END;
END;
CREATE TRIGGER IF NOT EXISTS ops_stock_move_apply AFTER INSERT ON ops_stock_moves
BEGIN
 UPDATE ops_stock SET quantity=quantity+NEW.delta WHERE id=NEW.stock_id AND org_id=NEW.org_id;
END;
CREATE TABLE IF NOT EXISTS ops_speed_results (
 id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, measured_at INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('ok','failed')), download_mbps REAL, upload_mbps REAL, ping_ms REAL,jitter_ms REAL
);
CREATE INDEX IF NOT EXISTS ops_speed_org ON ops_speed_results(org_id,measured_at);
-- ChopaNet management suite. Safe to run repeatedly; no existing payment or voucher records modified.
CREATE TABLE IF NOT EXISTS suite_profiles(user_id INTEGER PRIMARY KEY, phone TEXT NOT NULL DEFAULT '', username TEXT UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS suite_site_brand(org_id INTEGER NOT NULL,router_id INTEGER NOT NULL,brand TEXT NOT NULL,PRIMARY KEY(org_id,router_id));
CREATE TABLE IF NOT EXISTS suite_contacts(id INTEGER PRIMARY KEY,org_id INTEGER NOT NULL,phone TEXT NOT NULL,name TEXT NOT NULL DEFAULT '',consent INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(org_id,phone));
CREATE TABLE IF NOT EXISTS suite_templates(id INTEGER PRIMARY KEY,org_id INTEGER NOT NULL,name TEXT NOT NULL,message TEXT NOT NULL,UNIQUE(org_id,name));
CREATE TABLE IF NOT EXISTS suite_sms(id INTEGER PRIMARY KEY,org_id INTEGER NOT NULL,request_id TEXT NOT NULL,phone TEXT NOT NULL,message TEXT NOT NULL,state TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(org_id,request_id,phone));
CREATE INDEX IF NOT EXISTS suite_sms_org ON suite_sms(org_id,id);
CREATE TABLE IF NOT EXISTS suite_radius_config(org_id INTEGER PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS suite_radius_sessions(org_id INTEGER NOT NULL,router_id INTEGER NOT NULL,session_id TEXT NOT NULL,username TEXT NOT NULL,ip TEXT NOT NULL DEFAULT '',mac TEXT NOT NULL DEFAULT '',started_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,ended_at INTEGER,input_bytes INTEGER NOT NULL DEFAULT 0,output_bytes INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(org_id,router_id,session_id));
CREATE INDEX IF NOT EXISTS suite_radius_org ON suite_radius_sessions(org_id,updated_at);
-- ChopaNet Network Map. No changes to existing billing, voucher or monitoring tables.
CREATE TABLE IF NOT EXISTS map_client_sites (
 org_id INTEGER NOT NULL, router_id INTEGER NOT NULL, client_key TEXT NOT NULL,
 device_id INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(org_id,router_id,client_key)
);
CREATE INDEX IF NOT EXISTS map_client_site_index ON map_client_sites(org_id,device_id);

CREATE TABLE IF NOT EXISTS topology_links (
 org_id INTEGER NOT NULL, device_id INTEGER NOT NULL, parent_type TEXT NOT NULL CHECK(parent_type IN ('router','device')),
 parent_id INTEGER NOT NULL, PRIMARY KEY(org_id,device_id)
);


CREATE TABLE IF NOT EXISTS topology_identity (
  org_id INTEGER NOT NULL,router_id INTEGER NOT NULL,client_key TEXT NOT NULL,
  alias TEXT NOT NULL,category TEXT NOT NULL,PRIMARY KEY(org_id,router_id,client_key));
