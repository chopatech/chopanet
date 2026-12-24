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
