# CHOPANET — ISP OPERATIONS / NOC EXPANSION PACK

## Kilichoongezwa kwenye ZIP hii

1. `public/noc.html` — NOC dashboard inayofunguka kwenye TV/monitor, laptop na simu.
2. `GET /api/noc/summary` — API iliyolindwa na login ya ChopaNet. Inakusanya Hotspot active users, PPPoE active users, RouterOS resources na interface byte counters kutoka routers zilizosajiliwa.
3. Sidebar ya Admin sasa ina link ya **NOC Big Screen**.
4. `/api/notifications` sasa inajumuisha malipo yaliyoshindwa ndani ya saa 24 zilizopita, pamoja na namba ya simu, kiasi na reference. NOC inaonyesha alerts hizo.
5. Worker copies ndani ya `src/worker.js` na `public/src/worker.js` zimesawazishwa.

> Muhimu: Hii ni hatua ya kwanza ya NOC na payment-failure alerts, si kwamba kila kifaa/feature kilichojadiliwa kimeunganishwa tayari. Data halisi itaonekana tu baada ya router kuunganishwa na ruhusa za RouterOS kuwekwa. OLT/AP monitoring, LibreSpeed server, push notifications, tickets, inventory na technician workflows bado vinahitaji integrations/implementation zinazofuata.

## Architecture inayolengwa

```text
TTCL / Upstream Internet
          |
      MikroTik CCR2004
          |
     Core Managed Switch
       /            \
  GPON OLT       NOC/Monitoring Server
    |             (LibreNMS + Grafana)
 Splitters
    |
 ONU / AP / Customers

ChopaNet Cloud App (Worker + D1)
   |-- Customer portal / payment / voucher
   |-- NOC summary API
   |-- Payment and system notifications
   |
NOC Big Screen (public/noc.html) + Mobile browser
```

ChopaNet Cloud app inaendelea kutumia Cloudflare Worker/D1. NOC page inatumia login token ileile ya Admin; haifungui dashboard kwa umma. Kwa monitoring ya OLT/AP na ping/jitter ya uhakika, tumia Linux monitoring host ya ndani au VPS yenye VPN/tunnel salama. Usifungue SNMP, RouterOS API au WebFig kwa Internet nzima.

## Kuweka NOC dashboard

1. Deploy Worker na assets kama kawaida:
   ```bash
   npx wrangler deploy
   ```
2. Hakikisha routers zimeongezwa kwenye Admin > Router Manager na `Test Connection` inafanikiwa.
3. Tengeneza RouterOS API account ya read-only kwa monitoring. Ruhusu tu kusoma:
   - `/system/resource`
   - `/interface`
   - `/ip/hotspot/active`
   - `/ppp/active`
4. Credentials za router ziendelee kuhifadhiwa kupitia Admin > Router Manager; usiweke password kwenye HTML, Git au `wrangler.toml`.
5. Ingia Admin kisha bofya **NOC Big Screen**, au fungua `/noc.html`.
6. Kwenye TV, tumia Mini PC/Chromebox iliyounganishwa HDMI, fungua NOC page, bonyeza **Big Screen** na weka browser fullscreen. Dashboard hu-refresh kila sekunde 15.
7. Simu: fungua URL ileile, login, kisha NOC Big Screen. Kwa sasa ni dashboard ya browser; native push notifications bado hazijawezeshwa.

### Kuelewa takwimu za NOC

- Active Users = Hotspot active + PPPoE active zilizoripotiwa na routers zilizosajiliwa.
- Download/Upload Mbps = tofauti ya RX/TX byte counters za **WAN interface utakayochagua** kwenye NOC. Chagua uplink moja inayobeba Internet ya TTCL; si jumla ya interfaces zote. Tafadhali subiri angalau vipimo viwili. Kipimo hiki ni matumizi ya sasa, si Speed Test.
- Router Online = RouterOS REST API imejibu kwa mafanikio.
- CPU/RAM = RouterOS `/system/resource`.
- Ping, jitter, packet loss, OLT optical levels, ONU status na AP client counts havitoki kwenye endpoint hii bado.

## Failed-payment notification

InfinityPay webhook/catch-up flow iliyopo tayari inaweka `payments.status='failed'` pale provider anapothibitisha failed/cancelled. Notification feed sasa inatoa failed transactions za saa 24 zilizopita zenye:
- Namba ya simu ya mteja
- Kiasi cha malipo (TZS)
- Payment reference

Taarifa zinaonekana kwenye NOC na Admin notification bell. Miamala ya `pending` haipaswi kuitwa failed mpaka provider athibitishe; hii inazuia kumtangaza vibaya mteja aliyelipa lakini callback imechelewa.

Kwa gateway nyingine (M-Pesa/Tigo Pesa/Airtel Money/ClickPesa/Selcom), webhook ya provider huyo lazima iunganishwe na status normalization kabla alerts hazijafanya kazi kwa usahihi. Usitumie SMS/push mpaka provider credentials na consent/configuration viwekwe.

## Speed Test (LibreSpeed)

LibreSpeed haijafungwa ndani ya ZIP hii kwa sababu inahitaji host/server yenye bandwidth ya kutosha na public URL yake. Hatua zinazofuata:
1. Weka LibreSpeed kwenye VPS/host yenye uwezo wa kutosha na TLS.
2. Tumia subdomain, mfano `speedtest.chopanet.co.tz`.
3. Hakikisha VPS haizuiliwi na bandwidth ndogo kuliko TTCL 300 Mbps; vinginevyo kipimo kitaonyesha kikomo cha VPS.
4. Ongeza link ya Speed Test kwenye customer portal.
5. Tofautisha speed test ya mteja na WAN health probe ya NOC. Usifanye speed test nzito kila sekunde; pima kwa ratiba yenye mipaka ili isile bandwidth ya wateja.

## OLT / AP / fiber monitoring

LibreNMS inaweza kutumika kwa SNMP monitoring; Grafana kwa wallboard; WireGuard kwa remote access. Kabla ya kuunganisha:
- Thibitisha brand/model na firmware ya OLT.
- Washa SNMPv3 au read-only management kulingana na kifaa.
- Thibitisha OLT inatoa OID za PON port, ONU online/offline na optical RX/TX levels.
- AP monitoring inategemea brand/controller (kwa mfano Ruijie/Reyee cloud/controller au SNMP/API ya model husika).
- Weka management VLAN tofauti na customer VLAN.
- Usiruhusu SNMP/SSH/RouterOS API kutoka public Internet.

## Modules za awamu zinazofuata

| Module | Matokeo yanayohitajika | Kinachohitajika |
|---|---|---|
| WAN health | Ping, jitter, packet loss, uptime, alert | Probe ya Linux/VPS na targets nyingi |
| OLT/ONU | PON port status, ONU online, optical levels | OLT model + SNMP/OID/API |
| AP monitoring | AP online, client count, traffic | AP brand/model + controller/API |
| LibreSpeed | Download/upload/ping/jitter ya wateja | Speed-test host + DNS/TLS |
| Push/SMS alerts | Alert simu ikiwa NOC haijafunguliwa | Push service/SMS gateway + credentials |
| Payment reconciliation | Fedha zimekatwa lakini service haijawashwa, duplicate/refund | Provider webhook + transaction lookup |
| Customer CRM | Customer profile, history, location, plan | Customer identity/data model |
| Support tickets | Malalamiko, status, assigned technician | Ticket workflow + staff roles |
| Technician jobs | Kazi za field, assignment, completion | Staff accounts + job workflow |
| Inventory | ONU, routers, AP, SFP, fiber stock | Inventory database + audit |
| Audit logs | Nani alifanya mabadiliko gani | Server-side audit events |
| Backup | Database/config backup na restore test | Backup destination + retention policy |

## Server sizing (starting point)

Kwa NOC ya awali yenye routers chache na data ya kawaida:
- Mini PC x86-64, Intel N100 au bora
- RAM 16 GB
- SSD 500 GB
- Gigabit Ethernet
- UPS
- Linux LTS

LibreNMS/Grafana/Prometheus zikiongezwa pamoja, RAM 16 GB ni starting point tu; sizing ya mwisho itategemea polling interval, devices, metrics retention na concurrent users. ChopaNet Worker/D1 haibadilishwi kuwa local server kwa sababu tu umeweka Mini PC.

## Usalama na operations

- Tumia HTTPS kila mahali.
- RouterOS monitoring account iwe read-only na permissions chache.
- Tumia WireGuard/VPN kwa private management.
- Weka management VLAN tofauti.
- Weka backups za D1/export, router configs na monitoring config; jaribu restore.
- UPS kwa router, OLT, switch na server.
- NOC page inaonyesha data ya sasa tu; hakikisha saa za router na server ziko sahihi.
- Kabla ya production, test API endpoint kwa router moja, kisha ongeza routers nyingine taratibu.

## Acceptance test kabla ya kuitumia production

- [ ] Login bila token inarudisha login page.
- [ ] Admin anaona NOC Big Screen link.
- [ ] Router iliyounganishwa inaonyesha online.
- [ ] Hotspot active users zinaonekana.
- [ ] PPPoE active users zinaonekana.
- [ ] CPU/RAM inaonekana ikiwa RouterOS imeruhusu.
- [ ] Download/Upload rate inaonekana baada ya refresh mbili.
- [ ] Router ikizimwa, NOC inaonyesha offline/error.
- [ ] Payment failed inayothibitishwa inaonekana kwenye alerts pamoja na simu, amount na reference.
- [ ] TV na simu zinaonyesha layout inayosomeka.
- [ ] Hakuna router credentials zinazowekwa kwenye frontend.



## NOC Dark UI (v3)

- Muonekano mpya wa charcoal na teal kwa Big Screen na mobile.
- Chagua WAN interface kwenye sehemu ya WAN traffic. Data itatokea baada ya vipimo viwili. Interface choice inahifadhiwa kwenye browser.
- Router availability ni asilimia ya routers zilizo online kupitia RouterOS API, si kipimo cha uptime ya Internet.
- Topology ni ramani ya kimantiki inayolengwa; OLT/AP/core switch/TTCL hazijathibitishwa kuwa online na hazina live status bado.
- Namba za simu kwenye alerts zimefichwa kwa default; bonyeza kitufe cha jicho katika Incident & payment alerts kuziona. Zipo pia kwenye Transactions.
- Mwanzo au data isipopatikana, takwimu zisizojulikana huonyeshwa kwa alama — au ujumbe wa unavailable; hakuna data ya mfano kwenye production dashboard.
- Deploy ZIP kutoka folda ya `chopanet-main` kama kawaida. Ingia Admin > NOC Monitoring · Big Screen. Kisha bonyeza Big Screen ili kuingia fullscreen. Ikiwa bado unaona UI ya zamani, tumia Ctrl+F5 baada ya deploy.
- Hakuna migration mpya ya D1 inayohitajika kwa UI hii.
