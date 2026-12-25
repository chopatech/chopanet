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
