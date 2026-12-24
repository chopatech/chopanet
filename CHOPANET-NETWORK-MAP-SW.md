# ChopaNet • AP Live

## Ufungaji

1. Fungua CMD ndani ya chopanet-main yenye wrangler.toml. Tumia `npx wrangler deploy`. Toleo hili linatumia TOPOLOGY_LIVE. Kama tayari ulisakinisha toleo lenye migration topology-live-v1, usiibadilishe. Hakuna SQL mpya ya D1 inayohitajika.
2. Kwenye Linux ya ofisini yenye agent, hifadhi faili lako la .env na mipangilio ya SNMP. Ukiwa kwenye folder la mradi mpya kwenye Linux na ukitumia service ya mfano, tumia

       sudo cp /opt/chopanet-agent/agent.py /opt/chopanet-agent/agent.py.bak
       sudo install -m 0644 monitoring-agent/agent.py /opt/chopanet-agent/agent.py
       sudo systemctl restart chopanet-agent
       sudo systemctl status chopanet-agent

   Kama huna agent, angalia CHOPANET-OPERATIONS-SETUP-SW.md. Tumia Linux iputils ping yenye uwezo wa -W 0.15. Hakikisha IP za usimamizi wa AP zimo katika ALLOWED_TARGETS na zinajibu ping.
3. Sajili kila AP mara moja katika Operations → Network Monitoring → Access point kwa IP ya kudumu au DHCP reservation. Agent husoma orodha wakati wa kuanza na kuisasisha kwa ratiba ya POLL_SECONDS. Kipimo cha haraka huanza baada ya agent kupokea orodha. Ukiongeza AP wakati agent inaendelea, usajili unaonekana kabla ya ping ya kwanza.
4. Fungua Network Topology. Bonyeza AP kuona jina, AP ID, hali na muda wa kipimo, na kuchagua router ya juu. LIVE inaonyesha WebSocket. Tumia Ctrl + F5 ukiendelea kuona toleo la zamani.

## Hali na muda

- Kwa AP inayojulikana, agent hulenga kuanza ping kila milisekunde 400 kwa kila AP. Inathibitisha kwa ping nyingine ikiwa ya kwanza haikujibiwa. Hii huongeza trafiki ya ICMP na kazi ya agent, hasa kwa AP nyingi. SNMP na router zina ratiba tofauti.
- WebSocket hupeleka hali mpya moja kwa moja kwenye mchoro. Tahadhari huonyesha muda wa seva kwa saa za Afrika Mashariki. WebSocket ikikosekana, ukurasa ulio mbele hujaribu kusoma hali kila sekunde moja. Muda halisi unategemea uwezo wa agent, DNS, idadi ya vifaa, hali ya LAN na intaneti. Sekunde moja haiwezi kuhakikishwa.
- CONNECTED inaonyesha jibu la ping au tukio la kuunganishwa. DISCONNECTED yenye X nyekundu inaonyesha ping mbili zisizojibiwa au tukio la kukatika. ICMP iliyozuiwa au ucheleweshaji wa mtandao unaweza kuleta tahadhari isiyo sahihi. Kijivu kinamaanisha hakuna kipimo cha kuaminika. Baada ya sekunde 30 bila ripoti, taarifa huwekwa kuwa za zamani wakati wa usomaji unaofuata.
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

Tumia AP ya majaribio. Kagua jina na ikoni ya AP, kisha itenganishe na kuirudisha. Fuata tahadhari ya DISCONNECTED na ujumbe wa kurejea. Kagua pia wakati maelezo ya AP yako wazi. Ukiona taarifa za zamani, kagua agent, intaneti na ruhusa ya ping.
