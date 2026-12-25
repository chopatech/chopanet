# ChopaNet — Management Suite

Toleo hili linaendeleza ZIP ya ChopaNet Live Update 5 Seconds. Halibadili mfumo wa voucher, database ya malipo, speed test ya ndani ya ChopaNet, NOC, customer support, inventory au technician management zilizopo. Kurasa mpya zinatumia backend ya Worker + D1. Screenshots zilitumika kama mwongozo wa kazi, si nakala ya UI ya mfumo mwingine. Hakuna taarifa au namba zilizohamishwa kutoka picha.

## Kabla ya kusasisha mfumo uliopo

1. Hifadhi backup ya D1 na ZIP yako ya sasa.
2. Fungua ZIP mpya, kisha ingia ndani ya folder `chopanet-main` (unaona wrangler.toml, src, public).
3. Kwa Cloudflare D1 yako iliyopo, tumia migration mpya tu; migration hii inaongeza tables na inaweza kuendeshwa tena bila kufuta data:
   ```sh
   npx wrangler d1 execute chopanet --remote --file=migration-management-suite.sql
   npx wrangler deploy
   ```
   Hakikisha wrangler.toml ina database ID yako mwenyewe. Kwa database mpya tumia schema.sql badala ya migrations za mfumo uliopo. Usitumie backup SQL ya zamani ku-overwrite database yako.
4. Fungua dashboard kama kawaida, bonyeza Ctrl+F5. Menu zimepangwa kwa makundi. Kurasa mpya ziko kwenye manage.html. Hakikisha login, routers, vouchers, malipo, portal, na NOC vinafanya kazi kwenye mazingira yako.

## Vipengele na data halisi

- Router Status: list ya routers, hali ya mwisho iliyorekodiwa na Test connection.
- Router Manager: Dashboard (CPU, memory, uptime, board/OS, storage), Sessions, Users, Vouchers, Queues, Wireless, Interfaces, DHCP, Firewall, Logs, Diagnostics. Read-only; disconnect ya session ni hatua yenye uthibitisho wa admin pekee. No arbitrary web-terminal. RouterOS v7 HTTPS REST, cheti halali, hostname inayofikika kwa Worker. Usifungue router moja kwa moja kwa internet nzima. Tumia njia salama inayolingana na mtandao wako.
- Router Setup: registration, edit credentials na test. Si automatic VPN provisioner. Mikrotik AP/OLT tofauti zinaweza kufuatiliwa kupitia SNMP agent iliyopo.
- Sessions: tafuta user/router, Hotspot/PPP active sessions. Data unavailable huonyeshwa badala ya numbers bandia. Kwa historical accounting tumia RADIUS.
- RADIUS: session Start, Interim, Stop, data totals na stale state kwa data inayoletwa na bridge. Haina RADIUS authentication server.
- Transactions: records za malipo/voucher cash; pending vs paid, filters na CSV. Reports ya zamani inabaki kwa totals za muda.
- Receipts: HTML download kwa paid sales tu, excludes bonus/free; si risiti rasmi ya kodi. Hakuna imported wallet balance au platform subscription.
- Payment settings: payment phone/name/note, manual info (office verification), enable/disable online checkout. Voucher access remains available.
- Payment Gateways: InfinityPay iliyopo (live/mock + configured status); ClickPesa/PayPal/Stripe/Flutterwave/Selcom/AzamPay ni adapters ambazo bado hazijaunganishwa. Usitarajie malipo kwa gateway isiyo-integrated. API keys kupitia wrangler secrets, si frontend.
- Profile: jina, namba, business, brand, alias ya login (email inaendelea kufanya kazi), password, branding kwa site.
- Portal Designer: classic na compact tiles; primary, secondary, background, fonts, logo PNG/JPEG/WebP <100 KB; draft ndani ya browser ya admin, publish to live D1 settings. Preview ina packages zako, link ya portal halisi kwa router. Draft si shared na admin mwingine.
- SMS: sender iliyosanidiwa kwenye Office Alerts kupitia Africa's Talking, consented phone book, CSV import (phone,name; max 100 per upload), template, send message au voucher (max 10 recipients per call), SMS history/export. Provider accepted si delivery report. No fake credit balance. Sandbox haitumi SMS halisi. Usitumie bulk SMS bila idhini.
- Router Manager/Sessions/Status/RADIUS/Transactions/Receipts huomba data kila sekunde 5 ikiwa page iko wazi, bila request overlap; pause wakati page hidden, edit/filter focus, au token view. Slow/unreachable router inaweza kuchelewesha update. Speed test ya ndani na NOC ya toleo lililopita pia zimehifadhiwa. Kupima throughput kwa nguvu kila sekunde 5 kunaweza kubebesha network; monitoring ya 5s si sawa na full saturation test.

## Kuunganisha RADIUS bridge

Fungua Sessions & RADIUS → RADIUS Accounting → Generate / rotate bridge token, copy token kwenye accounting bridge ya server yako. Token haionekani tena: rotate if lost. RADIUS server/bridge itume HTTPS JSON kwa `POST /api/suite/radius-ingest` na header `Authorization: Bearer TOKEN`. Weka router_id ya ChopaNet, session ID unique kwa kila session, username, IP/MAC, Unix epoch milliseconds, cumulative octets (input/output). Batch max 50. Example (replace all values, use current timestamps):
```json
{"samples":[{"router_id":1,"session_id":"unique-session-id","username":"test","ip":"192.0.2.2","mac":"","started_at":1797750000000,"updated_at":1797750005000,"status":"interim","input_bytes":1024,"output_bytes":2048}]}
```
Bridge inapaswa kusoma accounting records kutoka RADIUS server ya mtandao wako na kuzi-convert kwa format hii. Password za RADIUS zisijumuishwe. Updates za zamani hazirudishi record iliyokwisha stop kuwa active. Recent = within 5 minutes. Hii implementation haitoi automatic FreeRADIUS deployment.

## Tests
```sh
node tests/suite-test.mjs
node tests/ops-test.mjs
node tests/live-refresh-test.mjs
node tests/native-speed-ui-test.mjs
python tests/test_agent.py
```
Mocked RouterOS, SMS, and SQLite/D1 API tests zinathibitisha route access, tenant boundaries, portal settings, username, accounting ingestion, SMS consent and deduplication, receipts. Jaribu pia router halisi na sandbox gateway kwenye mtandao wako kabla ya production.
