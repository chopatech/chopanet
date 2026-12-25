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
