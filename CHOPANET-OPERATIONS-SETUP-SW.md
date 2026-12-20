# ChopaNet ISP Operations — Mwongozo wa deployment na configuration

## Toleo hili
Linaongeza UI na API za Operations kwenye mfumo wa Cloudflare Worker/D1 uliopo:
- Network Monitoring: registry, ICMP ping, RTT variation (jitter), packet loss, SNMP sysName na sysUpTime; history ya siku 7; live/stale/unknown status.
- LibreSpeed: URL ya Customer Speed Test na office test ya CLI (hiari, imezimwa kwa default); matokeo ya mwisho yanaonekana kwenye NOC na Speed Test.
- Customer Support: mteja anatuma ticket kupitia captive portal (reference inatolewa), office huona taarifa, huweka priority/status/notes na kumgawia fundi.
- Technician Management: directory ya mafundi na idadi ya open jobs. Directory hii haitengenezi username/password za wafanyakazi; staff accounts za ChopaNet zinaendelea kutumika.
- Inventory: catalogue, low-stock thresholds, stock in/out na movement history; transaction trigger inalinda stock isishuke chini ya sifuri.
- Notifications: Africa's Talking SMS na Telegram app notifications (si browser-native push), test button, delivery log, event deduplication. Channels zimezimwa kwa default.
- Big Screen: NOC dark UI iliyopo pamoja na data za LAN agent, OLT/AP status, WAN quality, office speed results na alerts.

Hakuna data ya mfano kwenye mfumo unaotumika. Taarifa hazitaonekana kama hakuna kifaa, agent au integration inayotuma data.

## 1. Kusasisha mfumo uliopo
1. Extract ZIP; tumia folda **chopanet-main** (root yenye wrangler.toml, src na public). Usifanye deploy ndani ya public. Hifadhi ZIP ya zamani.
2. Fanya backup ya D1 na config ya production. Hakikisha migrations za awali za voucher, plans na end-users zilizotumika kwenye mfumo wako zipo tayari. **Usifute database iliyopo.**
3. Ukiwa kwenye folda hiyo, tumia Wrangler uliyoitumia awali:

   ```bash
   npx wrangler d1 execute chopanet --remote --file=migration-isp-operations.sql
   npx wrangler deploy
   ```

   Hakikisha jina la database ni jina sahihi la D1 yako (angalia wrangler.toml). Migration hii ina CREATE IF NOT EXISTS na haiibadili schema ya payments/vouchers. Kwa local/staging, tumia database tofauti na production na flag --local kabla ya kupeleka live.
4. Ingia Admin Dashboard. Menu mpya: SNMP & Internet Quality, Speed Test, Customer Support, Inventory, Technicians, SMS & Phone Alerts. Pia kuna ISP Operations kwenye Dashboard, na NOC Big Screen.
5. Kama UI ya zamani bado inaonekana, Ctrl+F5; kwa installed PWA funga na ufungue tena.

## 2. Monitoring agent (Linux LAN)
Cloudflare Workers hawawezi kutuma ICMP/SNMP UDP kupitia management LAN moja kwa moja. Agent ya Python ni sehemu inayokaa ndani ya network.

1. Chagua Mini PC/server yenye Linux, iliyounganishwa management VLAN. Kwa Debian/Ubuntu, install:
   ```bash
   sudo apt update
   sudo apt install python3 iputils-ping snmp
   ```
2. Nakili folda monitoring-agent kwenye mashine hiyo. Tengeneza .env kutoka .env.example, linda file chmod 600. Admin > SNMP & Internet Quality > Generate / rotate agent token. Copy token wakati inaonekana mara moja. Zamani token ikirotate haiwezi kutumika tena.
3. Mfano .env (badili IP range kulingana na network yako, usaidiwe na fundi):
   ```ini
   CHOPANET_URL=https://chopatech.com
   CHOPANET_AGENT_TOKEN=WEKA_TOKEN_HALISI
   ALLOWED_TARGETS=192.168.88.0/24,1.1.1.1/32,8.8.8.8/32
   POLL_SECONDS=60
   SNMP_VERSION=3
   SNMP_USER=chopanet-monitor
   ```
   Agent inaruhusu IPv4 targets zilizo ndani ya allowlist ya ndani ya agent. Usipanue range bila sababu. Kwa WAN probe tumia endpoint inayokubali ICMP, angalau targets mbili kwa majaribio. Dashboard inaonyesha probe moja iliyopatikana; orodha ya monitoring ina kila probe.
4. Tumia read-only SNMPv3 authPriv kwenye OLT/AP. Vendor na firmware vinaamua namna ya kuiwasha. Andaa Net-SNMP config ya akaunti inayoendesha agent (mfano ~/.snmp/snmp.conf, chmod 600) kwa security name/auth protocol/auth passphrase/priv protocol/priv passphrase zinazolingana na OLT/AP:

   ```text
   defVersion 3
   defSecurityName chopanet-monitor
   defSecurityLevel authPriv
   defAuthType SHA
   defAuthPassphrase REPLACE_WITH_AUTH_SECRET
   defPrivType AES
   defPrivPassphrase REPLACE_WITH_PRIV_SECRET
   ```
   Hizi ni examples tu za configuration; tumia algorithms zinazokubalika kwa kifaa chako. Jaribu snmpget kwenye LAN kwanza. Kama device inaruhusu v2c tu, tumia SNMP_VERSION=2c na SNMP_COMMUNITY ya read-only (credentials za v2c zisifichuliwe kwenye network ya customer, usifungue UDP 161 kwenye internet). Agent hupima standard OIDs tu; PON ports, ONU optical power, AP radio clients zinahitaji vendor-specific OIDs/controller, ambazo hazijaunganishwa hapa.
5. Katika Admin register targets: OLT, AP, switch, router, WAN probe. Weka IP ya management, chagua SNMP ikiwa inatumika. 
6. Jaribu:
   ```bash
   python3 agent.py
   ```
   Agent inatuma HTTPS kwenda Worker, hutumia DNS/ICMP/SNMP kwenye LAN. Ukitumia service ya systemd, tumia mfano chopanet-agent.service.example; create dedicated user, path na HOME sahihi, ruhusu ping na soma .env/snmp.conf kwa ruhusa chache. Usiendeshe root bila sababu.
7. Angalia UI: sample timestamp, ping, jitter, packet loss, SNMP status. Jitter hapa ni wastani wa tofauti kati ya RTT za majibu yanayofuatana, si one-way jitter. ICMP 100% loss inaweza kumaanisha firewall inazuia ping; si uthibitisho wa kifaa kuzimwa. Unknown ina maana kipimo hakijafanikiwa, stale ni zaidi ya dakika 3.

Agent inaruhusu SNMP credentials moja kwa targets zake; vifaa vyenye credentials tofauti vinaweza kuhitaji kubadilisha agent/config au polling ya vendor. Worker hupokea batches za targets hadi 8 kwa request; usiongeze polling frequency bila kuangalia CPU, D1 usage na traffic.

## 3. LibreSpeed (optional legacy integration)
Kwa Native Live Speed Monitoring, ruka section hii na nenda section 7. Hii ni njia ya zamani ya optional LibreSpeed.
1. Tumia VPS yenye TLS na bandwidth inayotosha. Speed test server iliyowekwa LAN haitapima upstream ya TTCL. Nenda folda librespeed:
   ```bash
   docker compose up -d
   ```
   Compose inafunga container port 8080 kwa localhost tu. Weka HTTPS reverse proxy yako kwenda 127.0.0.1:8080. Hakikisha DNS na TLS ziko sawa; usifungue management ports. Thibitisha image version kabla ya deployment; pin tag/digest unayoitest kwa production. 
2. Admin > Speed Test > weka HTTPS URL ya server yako (mfano https://speedtest.chopanet.co.tz, si domain iliyotengenezwa tayari). Mteja anaweza kufungua link kwenye portal. Usiruhusu Speed Test katika walled garden bila makusudi: inaweza kutumia bandwidth kabla ya malipo. Browser test hupima kutoka kwa kifaa kilichoifungua, si lazima ofisi.
3. Optional remote office test: install LibreSpeed CLI kutoka release rasmi kwa architecture yako, hakikisha binary librespeed-cli ipo PATH. Copy speedtest-server.json.example kuwa speedtest-server.json. Badilisha server na backend PHP path sahihi ya host utakayotumia; kama backend ni Go, badilisha endpoint names kulingana na server. Jaribu kwa terminal:
   ```bash
   librespeed-cli --local-json speedtest-server.json --server 1 --simple --telemetry-level disabled
   ```
   Thibitisha output ina Download rate/Upload rate Mbps, Ping/Jitter ms. Kisha weka SPEEDTEST_MODE=librespeed na SPEEDTEST_INTERVAL_SECONDS=3600 au 21600 ndani ya .env, na path ya server file ikiwa ni tofauti. Default 0 = disabled, minimum 3600 = saa moja; kipimo cha kwanza kinasubiri interval iliyowekwa, kinaweza kutumia bandwidth nyingi, chagua kipindi kisicho na msongamano. Agent haisaidii ku-run command ya remote bila ruhusa; local config ndiyo inayoruhusu Speed Test. Matokeo yanaonekana NOC kama "office speed" yenye saa ya kipimo; si WAN traffic counters. Kusimamisha ratiba rudisha 0.
4. Hakikisha external endpoint inaweza kufikia kiwango cha 300 Mbps; vinginevyo matokeo yatazuiliwa na uwezo wa server/route.

## 4. SMS na Telegram notifications (office destinations)
Admin > SMS & Phone Alerts. Credentials huhifadhiwa encrypted kwa ENC_KEY iliyopo kwenye Worker. Hazirudishwi kwa frontend. Hifadhi ENC_KEY na backup yake salama. 
- Africa's Talking: tengeneza app, pata username, API key, Sender ID iliyoidhinishwa kwa live Tanzania, na namba ya ofisi. Anza sandbox; namba ya sandbox hujaribiwa kwa sandbox test tooling. Bonyeza Save, kisha Send test SMS. Angalia SMS provider dashboard kwa delivery; acceptance ya API si uthibitisho SMS imefika.
- Telegram: unda bot kupitia BotFather, ongeza/start bot kwenye chat binafsi ya ofisi (si kundi la umma), pata numeric chat ID kwa njia rasmi ya bot API, ingiza token na chat ID. Save, Send test to Telegram. Phone lazima iwe na Telegram na notifications enabled. Hii ni Telegram push ya simu; si native browser Web Push.
- Washa checkbox ya automatic channel baada ya test kufanikiwa. Sms live zinaweza kuwa na gharama; usiwashe mpaka umeidhinisha. Alerts za failed payments, offline/recovered/stale/SNMP problems na new support tickets zinachukuliwa na cron (kila dakika). Taarifa za simu za wateja zinamaskiwa kwenye external alerts; namba kamili inaweza kuonekana ndani ya Admin Transactions/Support.
- Mfumo hujaribu digest ndogo ya hadi events 4 kwa channel kwa cron, huandika state ya provider (accepted vs failed_or_unknown); haitumi tena automatically ikiwa provider timeout ili kuzuia duplicate SMS/gharama. Ikiwa hakuna confirmed delivery, verify provider dashboard. Alerts mpya baada ya kuwasha channel, si replay ya history yote.
- Failure records za mfumo wa malipo zinawasilisha status iliyopo kwenye D1; kama provider alikatiza request au callback imechelewa, thibitisha transaction reference kwa gateway kabla ya kumwambia mteja kuwa fedha hazijakatwa. Hakuna mabadiliko ya bei, bonus, sale au voucher logic katika expansion hii.

## 5. Operations
- Customer Support: portal link huunda ticket public; limit za per phone/IP na per router organization zimewekwa. Kwa scale kubwa add Cloudflare Turnstile/rate limiting. PII ipo kwenye DB ya kampuni; tumia accounts za staff na HTTPS, usisambaze namba kwenye TV ya umma. Office anaweza pia kuunda ticket mwenyewe.
- Technician Management: sajili fundi, area na phone; Support > Manage > Assign Technician > Status. Msimamizi huandika resolution notes. Hii ni work-order workflow kupitia tickets; sio payroll au GPS tracking.
- Inventory: create SKU, minimum, unit na location; Stock In/Out ina reason na staff recorder. Low stock cards zinajitokeza kwenye Overview. Quantity haibadilishwi kwa direct edit ya metadata. Usishare staff accounts.
- NOC: data ya RouterOS bado inatoka API iliyopo. WAN throughput = tofauti ya counters za uplink iliyochaguliwa; speed test ni kipimo kingine. Ramani ya topology ni logical/illustrative, sio automatic physical discovery.

## 6. Tests na mipaka
- `node tests/ops-test.mjs` (Node 24 au Node yenye node:sqlite) hujaribu Worker halisi dhidi ya SQLite adapter (D1 simulation), authorization, tenant separation, schema idempotence, inventory constraints, support, technician assignment, metrics ingest, speed results, alert dedupe na mocked provider. Haitumi SMS halisi.
- `python3 tests/test_agent.py` hujaribu ping parser na target allowlist.
- Syntax ya scripts na asset links zimekaguliwa. UI haijarenderiwa kwenye browser ya production, Cloudflare deployment, OLT/AP, real SMS, Telegram au LibreSpeed host hazijathibitishwa; jaribu staging na vifaa halisi kabla ya kuweka kwa wateja.
- Limit ya agent 200 targets kwa organization, data history ya ping siku 7, speed test siku 30. Review resource quotas, retention ya support/inventory, backups na security kabla ya scale.

## Documentation ya integrations
- LibreSpeed Docker: https://github.com/librespeed/speedtest/blob/master/doc_docker.md
- LibreSpeed CLI: https://github.com/librespeed/speedtest-cli
- Africa's Talking: https://developers.africastalking.com/docs/sms/sending
- Telegram Bot API: https://core.telegram.org/bots/api#sendmessage

## 7. Live Speed Monitoring ndani ya ChopaNet

**Baada ya redeploy:** Admin Dashboard > Speed Test. Auto Monitoring inaanza ukiwa kwenye tab ya Speed Test, bila URL ya LibreSpeed. Hali ya HTTP connection, HTTP ping na jitter husasishwa kila sekunde 5 kati ya speed tests. Failed HTTP checks ni asilimia ya checks 20 za mwisho zilizoshindwa, si ICMP packet loss. Online ina maana browser inafikia ChopaNet, si uptime ya vifaa vyote.

- Auto speed test inaanza mara moja baada ya check kufanikiwa, kisha kila sekunde 5 (chagua 5s, 15s, 30s, 1min, 5min, 15min, 30min au 60min). Next auto test ina countdown.
- Auto test hutumia hadi KiB 192 (128 KiB download na 64 KiB upload, bila HTTP overhead) kwa kipimo, Full Test hadi takriban MB 105. Hivyo vipimo vifupi ni makadirio na vinaweza kusoma chini ya kasi halisi ya link ya 300/500 Mbps. Full Test ni kipimo kikubwa cha ziada ukihitaji. Chagua ratiba isiyoathiri wateja. Pause inazuia vipimo vya browser; Resume inaanza tena.
- Browser husimamisha auto test ukienda tab nyingine, ukifunga/ukificha ukurasa. Historia ya browser ni ya session hiyo. Data za kifaa kingine hazichanganywi na data za ofisini.
- Office speed history inasomwa kutoka D1 kila sekunde 5 kwenye Speed Test, na NOC hujisasisha kila sekunde 5 na inaonyesha kipimo cha mwisho na stale status (zaidi ya sekunde 15). NOC WAN traffic ni matumizi halisi ya interface iliyochaguliwa, si speed test.

### 24/7 Office speed monitoring (bila LibreSpeed)
Tumia PC/server ya Linux inayowaka muda wote kwenye network ya ofisini. Ikiwa agent iliyopita ipo, badilisha agent.py tu, hifadhi token na subnet settings zilizopo, kisha rekebisha .env. Ikiwa haipo, tumia maelekezo ya section 2: generate agent token katika Network Monitoring, andaa .env kwa URL halisi ya ChopaNet, token na ALLOWED_TARGETS zako. Usitumie token ya mfano.

Katika monitoring-agent/.env hakikisha:
```ini
SPEEDTEST_MODE=chopanet
SPEEDTEST_INTERVAL_SECONDS=5
POLL_SECONDS=5
```
5 = sekunde 5; 0 inazima. Native mode lazima iwe >=5. Agent iliyopo yenye interval 30, 900 au 0 lazima ibadilishwe kuwa 5. Native agent haihitaji librespeed-cli au server JSON. Inaendesha vipimo vyake (takriban KiB 192/test) kwa thread tofauti huku ikifanya ping/SNMP ya vifaa. Inaanza kupima mara baada ya agent kuwashwa, kisha kila sekunde 5. Office agent inapima ofisi hadi ChopaNet Worker/Cloudflare, si speed ya simu unayotumia kuangalia dashboard.

Restart agent (ikiwa una service iliyowekwa):
```bash
sudo systemctl restart chopanet-agent
sudo systemctl status chopanet-agent
```
Au jaribu `python3 agent.py` ndani ya monitoring-agent/ ikiwa .env imewekwa. Hakikisha agent inaendelea kuwaka; browser dashboard si lazima iwe wazi. Hifadhi token kwa usalama. Data ya office inahifadhiwa siku 30, historia ya mwisho ya vipimo 96 (takriban dakika 8 kwa ratiba hii) huonekana kwenye dashboard. Matokeo yakikosekana au yakiwa stale, kagua Internet/agent/power. Legacy LibreSpeed inapatikana kwa kuweka SPEEDTEST_MODE=librespeed na interval >=3600 pamoja na CLI/server iliyopitishwa.

### Update
Kwa mfumo uliokuwa na migration-isp-operations.sql hakuna migration mpya. Deploy kutoka root folder:
```bash
npx wrangler deploy
```
Fanya Ctrl+F5. Native endpoints zinatumia auth, signed sessions na capped transfers. Kagua gharama/quota za server na Internet; auto kila sekunde 5 inaweza kutumia takriban MiB 3240 (3.16 GiB) kwa siku kwa browser moja iliyo wazi muda wote, na kiwango hicho kwa office agent, pamoja na HTTP overhead. Zote zikiwashwa ni takriban GiB 6.33/siku. Ratiba huanza kipimo kila sekunde 5 inapowezekana; ikichelewa kwa sababu ya connection, haitaanzisha vipimo vinavyoingiliana. Pause au ongeza interval ikiwa inahitajika; usiache Full Test ikiendelea kila mara. Matokeo si kipimo cha SLA kilichothibitishwa. 
Majaribio: node tests/ops-test.mjs, node tests/native-speed-ui-test.mjs, node tests/live-refresh-test.mjs, python3 tests/test_agent.py (D1/DOM/mocked agent, hakuna speed test halisi kwenye TTCL au production).

### Live refresh ya mfumo mzima
Dashboard kuu, miamala, wateja/vocha, plans, router status, ripoti, sessions, notifications na Operations lists zimesetiwa kusoma data mpya kila sekunde 5 zikiwa wazi. UI haitaanzisha request nyingine kama ya awali haijaisha, na haifanyi refresh inayofuta mipangilio ya fomu unayoandika, modal, print batch au payment flow. NOC inaonyesha counter mpya ya WAN/MikroTik kila poll inayofanikiwa. Hali ya OLT, AP, SNMP na ICMP pia hupimwa kwa ratiba ya POLL_SECONDS=5, bila vipimo kuingiliana. Kifaa kisichojibu au targets nyingi zinaweza kuchelewesha cycle; timestamps zinaonyesha muda halisi wa sample. History ya kifaa huhifadhi sample kila sekunde 30 kwa kawaida na kila status change, huku UI ikiwa na sample mpya zaidi kila poll. Ongeza POLL_SECONDS hadi 30/60 ukiwa na vifaa vingi au quota ndogo. Kwa speed ya ofisini, badilisha agent.py, SPEEDTEST_INTERVAL_SECONDS=5 na POLL_SECONDS=5. Hakuna schema migration mpya. Ratiba ya 5s inaweza kuongeza matumizi ya D1/API na Internet; monitor quota na ongeza interval au Pause kama inahitajika.
