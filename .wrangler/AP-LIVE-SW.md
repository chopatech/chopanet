# ChopaNet • AP Live

## V14

Toleo hili linatumia MikroTik kupima AP zilizosajiliwa iwapo Monitoring Agent au controller haitoi taarifa mpya. Fungua Topology na uhakikishe V14 inaonekana. Hakuna migration mpya inayohitajika kutoka V13.

1. Hakiki IP ya usimamizi ya kila AP. Tumia IPv4 ya ndani ya kudumu au DHCP reservation. IP ikitumika na kifaa kingine, ping inaweza kutoa hali isiyo sahihi.
2. AP ikiwa tayari imesajiliwa, subiri kipimo cha kwanza. Vinginevyo tumia + AP, chagua kifaa kilichotambuliwa au andika jina na IP, kisha Hifadhi AP. AP zisizosajiliwa hazipimwi.
3. Kwa router moja, MikroTik hiyo hutumika moja kwa moja. Ukiwa na router zaidi ya moja, AP inahitaji njia ya router iliyohifadhiwa. Mstari wa nukta ni njia inayokadiriwa.
4. Kila ukurasa ulio wazi na unaoonekana hujaribu kupima AP sita kwa zamu kila sekunde tatu kupitia RouterOS REST /ping. Kila AP hupimwa kwa pakiti mbili. Muda halisi unaweza kuongezeka kutokana na mawasiliano na idadi ya AP. Vipimo hivi ni vya Topology pekee. Tumia agent kwa ufuatiliaji wa kudumu ukurasa ukiwa umefungwa.
5. Ikiwa IP haijibu, jaribu WinBox → Tools → Ping kwa IP hiyo. Hakiki IP, njia ya kufikia AP na ICMP. Ikiwa MikroTik inakataa ombi, hakiki ruhusa ya ping ya akaunti iliyounganishwa. Kukataliwa kwa kipimo hakuthibitishi kukatika kwa AP.

## Historia ya AP

Fungua Network Topology na hakikisha unaona V14 kwenye kichwa au menyu ya kutafuta. Unapofungua ukurasa kwa mara ya kwanza, mfumo huunda jedwali la D1 topology_ap_history na vichochezi viwili vya kuhifadhi historia. Hakuna amri ya SQL ya ziada kwa mradi wenye majedwali ya Operations.

- AP huanza kuonekana baada ya ripoti ya kwanza ya online kutoka MikroTik, Monitoring Agent au controller. Mfumo huangalia pia ripoti za zamani zilizopo. Ikiwa hakuna rekodi ya awali iliyobaki, AP itasubiri uthibitisho mpya.
- Ikoni hubaki mahali pake. Kijani CONNECTED kinaonyesha muunganisho na nyekundu DISCONNECTED inaonyesha kukatika au ping kutopata jibu. Kijivu kinaonyesha ukosefu wa taarifa za kuaminika. Agent au controller inapaswa kutoa taarifa mara kwa mara kabla ya sekunde 30 kupita.
- Kihesabu cha AP kinajumuisha AP zilizounganishwa na zilizokatika ambazo hazijafichwa. Hali ya port, DHCP au Neighbors pekee haitoshi kuanzisha ikoni.
- Owner au admin anaweza kubonyeza ikoni na kuchagua Ficha AP kwenye mchoro. AP itafichwa kwa watumiaji wa shirika lote hata ikirudi online. Ufuatiliaji na rekodi zitabaki. Ili kuirudisha, fungua Tafuta na chuja → AP zilizofichwa → Rudisha kwenye mchoro.
- Kubadili host au aina ya kifaa kunafuta uthibitisho wa zamani wa AP hiyo. Tumia IP ya kudumu ili kuepuka kuchanganya vifaa.

### AP moja kwa kila port ya MikroTik

1. Katika WinBox → Interfaces, hakikisha port ya Ethernet inahudumia AP moja moja kwa moja. Usitumie njia hii kwenye port ya switch, OLT au vifaa vingi.
2. Katika Comment ya port tupu weka mfano huu kwa kutumia IP halisi ya usimamizi na jina la AP yako. Usifute maelezo muhimu yaliyopo.

       AP:192.168.88.10 AP-Mfipa

3. Fungua Topology. Inahitaji ruhusa ya kusoma Interfaces. Ikiwa lebo imeongezwa ukurasa ukiwa wazi, inaweza kuchukua mzunguko wa kutambua vifaa wa sekunde 10 kabla ya kuanza kusoma port. Kisha ukurasa unaoonekana hukagua port zenye lebo kila sekunde moja kwa kila router husika. Kila ukurasa ulio wazi huongeza maombi ya API. Muda wa majibu ya RouterOS, intaneti na kivinjari huathiri kasi.
4. Jaribu kutenganisha na kurudisha AP ya majaribio. Port ikishuka AP iliyothibitishwa huonyesha DISCONNECTED. Port ikirudi mfumo husubiri ripoti mpya ya AP kutoka kwa agent au controller kabla ya kuonyesha CONNECTED. Hali ya port pekee haithibitishi kuwa WiFi imeanza kutoa huduma.

### AP kupitia switch au fiber

Tumia agent kwa kila AP iliyosajiliwa au matukio ya controller. Orodha za DHCP na Neighbors pekee haziwezi kuthibitisha kukatika papo hapo. Angalia hatua za ufungaji hapa chini.

## Ufungaji

1. Fungua CMD ndani ya chopanet-main yenye wrangler.toml. Tumia `npx wrangler deploy`. Toleo hili linatumia TOPOLOGY_LIVE. Kama tayari ulisakinisha toleo lenye migration topology-live-v1, usiibadilishe. Hakuna SQL mpya ya D1 inayohitajika.
2. Kwenye Linux ya ofisini yenye agent, hifadhi faili lako la .env na mipangilio ya SNMP. Ukiwa kwenye folder la mradi mpya kwenye Linux na ukitumia service ya mfano, tumia

       sudo cp /opt/chopanet-agent/agent.py /opt/chopanet-agent/agent.py.bak
       sudo install -m 0644 monitoring-agent/agent.py /opt/chopanet-agent/agent.py
       sudo systemctl restart chopanet-agent
       sudo systemctl status chopanet-agent

   Kama huna agent, angalia CHOPANET-OPERATIONS-SETUP-SW.md. Tumia Linux iputils ping yenye uwezo wa -W 0.15. Hakikisha IP za usimamizi wa AP zimo katika ALLOWED_TARGETS na zinajibu ping.
3. Kama owner/admin, sajili kila AP mara moja kwenye Network Topology → + AP au Operations → Network Monitoring → Access point kwa IP ya kudumu au DHCP reservation. Agent husoma orodha wakati wa kuanza na kuisasisha kwa ratiba ya POLL_SECONDS. Kipimo cha haraka huanza baada ya agent kupokea orodha. Ukiongeza AP wakati agent inaendelea, usajili unaonekana kabla ya ping ya kwanza.
4. Fungua Network Topology. Bonyeza AP kuona jina, AP ID, hali na muda wa kipimo, na kuchagua router ya juu. LIVE inaonyesha WebSocket. Tumia Ctrl + F5 ukiendelea kuona toleo la zamani.

## Hali na muda

- Kwa AP inayojulikana, agent hulenga kuanza ping kila milisekunde 400 kwa kila AP. Inathibitisha kwa ping nyingine ikiwa ya kwanza haikujibiwa. Hii huongeza trafiki ya ICMP na kazi ya agent, hasa kwa AP nyingi. SNMP na router zina ratiba tofauti.
- WebSocket hupeleka hali mpya moja kwa moja kwenye mchoro. Tahadhari huonyesha muda wa seva kwa saa za Afrika Mashariki. WebSocket ikikosekana, ukurasa ulio mbele hujaribu kusoma hali kila sekunde moja. Muda halisi unategemea uwezo wa agent, DNS, idadi ya vifaa, hali ya LAN na intaneti. Sekunde moja haiwezi kuhakikishwa.
- CONNECTED inaonyesha jibu la ping au tukio la kuunganishwa. Taarifa ya kukatika inaonyesha ping mbili zisizojibiwa au tukio la kukatika. ICMP iliyozuiwa au ucheleweshaji wa mtandao unaweza kuleta tahadhari isiyo sahihi. Kijivu kinamaanisha hakuna kipimo cha kuaminika. Baada ya sekunde 30 bila ripoti, taarifa huwekwa kuwa za zamani wakati wa usomaji unaofuata.
- Hali ya AP inayopokea matukio na ping hutegemea taarifa ya mwisho iliyofika. Tumia tukio la AP yenyewe. Link ya switch yenye vifaa vingi haiwezi kutambulisha kila AP. Usitumie matukio ya simu zinazounganishwa kwenye WiFi.

## Kuunganisha controller au switch (hiari)

Kwa tukio la kuunganishwa au kukatika bila kusubiri ping, controller au programu ya kuunganisha mifumo inahitaji kutuma HTTPS POST kwa /api/ops/agent/ap-link kwenye domain yako. Sharti ithibitishe ni AP inayosimamiwa. Hakuna controller maalumu iliyounganishwa katika ZIP. Tumia Authorization Bearer ya agent wa shirika kwenye server inayoaminika pekee. Hifadhi token kwa siri. Usiiandike kwenye URL au kwenye ukurasa wa mteja.

Tuma Content-Type application/json na mfano huu kwa AP iliyosajiliwa, ukibadili id na kutumia connected au disconnected.

    {"id":7,"state":"disconnected"}

Kama controller inatambua AP kwa IP, inaweza kutuma host badala ya id. Ikiwa IP haijasajiliwa, uandikishaji wa moja kwa moja umezimwa kwa kawaida. Ili kuuruhusu kwa subnet maalumu ya usimamizi wa AP pekee, weka AP_JOIN_NETWORKS kwenye [vars] ya wrangler.toml kabla ya deploy. Mfano huu ni kwa org_id 1 na LAN ya mfano. Badili kulingana na mtandao wako. Ruhusu /24 ya faragha ya AP unazosimamia pekee. Agent token itakuwa na uwezo wa kuongeza AP katika subnet hiyo.

    AP_JOIN_NETWORKS = "1@192.168.88.0/24"

Tukio jipya la AP lisajiliwe kwa ombi la aina hii.

    {"host":"192.168.88.201","name":"AP 07","state":"connected"}

Uandikishaji huu hautafuti vifaa kwenye LAN. Unahitaji controller itume matukio kwa wakati. Usitumie IP zinazobadilika. Mipangilio ya ALLOWED_TARGETS bado inahitajika ili vipimo vya agent viendelee.

## Jaribio

Tumia AP ya majaribio. Kagua jina na ikoni ya AP, kisha itenganishe na kuirudisha. Angalia kama ikoni inabaki na rangi kubadilika, kisha kagua tahadhari. Kagua pia wakati maelezo ya AP yako wazi. Ukiona taarifa za zamani, kagua agent, intaneti na ruhusa ya ping.

## Kutambua AP kutoka MikroTik

Ukurasa wa Topology ukiwa wazi na unaonekana, ChopaNet husoma IP → Neighbors na IP → DHCP Server → Leases mara moja na kila sekunde 10 kupitia akaunti ya RouterOS iliyounganishwa. Inahitaji ruhusa ya kusoma orodha hizo. Hakuna SQL mpya. Hakuna mabadiliko ya mipangilio ya MikroTik yanayofanywa na ChopaNet.

- AP · DHCP au AP · Neighbors ni kifaa kinachofanana na AP kutokana na jina, modeli, maelezo au uwezo wa WLAN uliotangazwa. Mstari wa nukta unaonyesha router iliyoripoti kifaa. Si uthibitisho wa port wala hali ya sasa.
- Ikiwa jina halitambuliki, hakikisha MAC ya AP kwanza. Kwa lease ya AP yenye hali ya bound, weka Comment kama AP-Mfipa-01 bila kufuta maelezo muhimu. Kwa AP yenye IP ya kudumu isiyoonekana kwenye Neighbors, tumia + AP.
- Fungua + AP kisha chagua kifaa kilichotambuliwa. Msimamizi anaweza kuthibitisha jina na IP kabla ya kusajili kwa ufuatiliaji. Ikiwa AP imesajiliwa, IP inayolingana hutumika kuunganisha rekodi katika mchoro. Uhusiano uliowekwa na msimamizi una kipaumbele.
- Usajili na agent au taarifa za controller zinahitajika kufuatilia upotevu wa mawasiliano. DHCP inaweza kubaki bound hata baada ya kifaa kuzimwa. Kifaa kisichothibitishwa kinaweza kuonekana kwenye orodha ya usajili tu. Usitumie orodha hii pekee kama tahadhari ya kukatika.
