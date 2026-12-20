-- ChopaNet Network Map. No changes to existing billing, voucher or monitoring tables.
CREATE TABLE IF NOT EXISTS map_config (
 org_id INTEGER PRIMARY KEY REFERENCES orgs(id), browser_key TEXT NOT NULL DEFAULT '', map_id TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS map_locations (
 org_id INTEGER NOT NULL, entity_type TEXT NOT NULL CHECK(entity_type IN ('router','device')), entity_id INTEGER NOT NULL,
 lat REAL NOT NULL CHECK(lat>=-90 AND lat<=90), lng REAL NOT NULL CHECK(lng>=-180 AND lng<=180),
 site_name TEXT NOT NULL DEFAULT '', coverage_m INTEGER CHECK(coverage_m IS NULL OR (coverage_m>=1 AND coverage_m<=10000)),
 updated_at INTEGER NOT NULL, PRIMARY KEY(org_id,entity_type,entity_id)
);
CREATE TABLE IF NOT EXISTS map_client_sites (
 org_id INTEGER NOT NULL, router_id INTEGER NOT NULL, client_key TEXT NOT NULL,
 device_id INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(org_id,router_id,client_key)
);
CREATE INDEX IF NOT EXISTS map_client_site_index ON map_client_sites(org_id,device_id);
