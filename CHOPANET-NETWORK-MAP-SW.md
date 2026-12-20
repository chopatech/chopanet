# ChopaNet — Network Map / Google Maps

## 1. Update mfumo uliopo
Toleo hili limetokana na chopanet-noc-speedometer.zip. Backup database na code iliyopo kabla ya update. Baki na database_id, secrets, APP_URL na settings za deployment yako. Usifanye database mpya wala kufuta D1 iliyopo.

Ndani ya folder chopanet-main:
```
npx wrangler d1 execute chopanet --remote --file=migration-network-map.sql
npx wrangler deploy
```
Migration inaongeza map_config, map_locations, map_client_sites pekee. Inaweza kutekelezwa tena bila kufuta data. Kwa development tumia --local badala ya --remote. Migrations za matoleo ya zamani hazihitajiki kurudiwa kama tayari zilifanywa. Kwa installation mpya schema.sql tayari ina tables za Network Map.

## 2. Unganisha Google Maps
1. Fungua https://console.cloud.google.com/google/maps-apis
2. Chagua au tengeneza project yako; unganisha billing na enable Maps JavaScript API.
3. Tengeneza browser API key katika Credentials. Chagua Application restrictions > Websites. Ruhusu URL ya dashboard yako tu, kwa mfano https://chopatech.com/* ikiwa ndiyo domain yako halisi. API restrictions > Restrict key > Maps JavaScript API.
4. Katika Google Maps Platform > Map Management, tengeneza JavaScript Map ID.
5. Ingia ChopaNet kama owner/admin. Dashboard > Network Map > Google Maps settings. Weka API Key na Map ID, kisha Save.
Google Maps ni huduma ya nje, gharama hutegemea matumizi na masharti ya Google. Weka budget alerts/quota zinazofaa; budget alert si hard spending cap. Browser API key lazima iwe na restrictions; USIWEKE server secret. Bila key orodha na manual coordinates zinafanya kazi, lakini Google Maps haitapakuliwa.

## 3. Weka AP, router, switch, OLT, ONU/ONT kwenye map
* Routers zilizosajiliwa zinaonekana moja kwa moja. AP, OLT, switch, WAN, ONU/ONT na vifaa vingine: sajili chini ya ISP Operations > Network Monitoring. Chagua Other kwa ONU/ONT.
* Chagua device kwenye Network Map. Weka site name na latitude/longitude (unaweza ku-copy coordinates za AP zako kutoka Google Maps). Au bonyeza Chagua eneo kwenye map, kisha alama husika. Save location.
* Coverage radius (m) ni hiari. Circle ni makadirio ya eneo tu, si kipimo cha signal/coverage halisi.
* Online/offline za AP/OLT na switch hutoka monitoring agent ya ChopaNet. Agent lazima iunganishwe na vifaa vya mtandao. Router API activity inasomwa kupitia RouterOS REST. Hakuna kipimo kinachobuniwa kama hakipo.
* Filters, fit map, fullscreen, hybrid/satellite kupitia controls za Google Maps. Refresh data kila sekunde 5 ikiwa page iko mbele; request inayochelewa haiingiliani na nyingine. Monitoring agent ina cadence yake; data halisi mpya inategemea agent/router. Kwa routers zaidi ya 10 chagua router moja ili kuona activity yake. Kila service ina kikomo cha records 1000; data isiyokamilika inaonyeshwa Partial.

## 4. Vifaa vya wateja
Hotspot active + PPPoE active + DHCP Bound. DHCP bound ni lease, si uthibitisho wa online. Dedup ndani ya router kwa MAC, au pseudonym ya session kama MAC haipo. IP kamili, MAC kamili, voucher/username na namba za simu hazitumwi kwenye map. Orodha ya vifaa ina kitambulisho kilichofichwa. Admin anaweza kuchagua Assign site > AP/OLT/switch/router iliyosajiliwa kama monitoring device na kuwekwa coordinates > thibitisha. Alama ya site huonyesha idadi; chagua View clients at this site kuona waliopangiwa. Unassigned haionekani kama marker ya mteja. Uhusiano huu ni manual na si uthibitisho wa AP association ya sasa: unahitaji kusasisha mteja akihama. Router IP/MAC haionyeshi GPS ya simu; hakuna tracking ya eneo la mtu binafsi.
Owner/admin ndio hubadilisha Google settings, coordinates na site assignment. Manager/technician ni read-only. Kila organization ina data yake. Usimpe mtu access isiyo muhimu.
 
## 5. Validation
Run `node tests/network-map-test.mjs` (Node.js 22+ with node:sqlite support). Inahakikisha role/tenant isolation, coordinate validation, live activity kwa RouterOS mock, dedup, PPPoE filter, client masking, partial errors, assignment. Hakuna production credentials, API key ya Google wala router ya halisi iliyotumika katika test. Hakuna deployment ya production iliyofanywa.
