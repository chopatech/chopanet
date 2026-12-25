import {notifyTopology} from './topology-live.js';
// ChopaNet device topology and masked router activity.
export function networkMap({J,E,first,all,run,ros,hmac,hex,str}){
 const ADMIN=['owner','admin'], STAFF=[...ADMIN,'manager','technician'];
 const id=n=>Number.isInteger(n)&&n>0;
 const key=(type,n)=>type+':'+n;
 const siteKinds=['ap','olt','switch','router','other'];
 async function entityExists(env,org,type,n){
  return type==='router'?first(env,'SELECT id FROM routers WHERE id=? AND org_id=?',n,org):type==='device'?first(env,'SELECT id,kind FROM ops_devices WHERE id=? AND org_id=? AND active=1',n,org):null;
 }
 const linkSQL=`CREATE TABLE IF NOT EXISTS topology_links (
 org_id INTEGER NOT NULL, device_id INTEGER NOT NULL, parent_type TEXT NOT NULL CHECK(parent_type IN ('router','device')),
 parent_id INTEGER NOT NULL, PRIMARY KEY(org_id,device_id)
);`;
 const clientSQL=`CREATE TABLE IF NOT EXISTS map_client_sites (
 org_id INTEGER NOT NULL, router_id INTEGER NOT NULL, client_key TEXT NOT NULL,
 device_id INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(org_id,router_id,client_key)
)`;
 async function readOptional(env,org,table,missing=[]){
   try {return await all(env,'SELECT * FROM '+table+' WHERE org_id=?',org);}
   catch(e){if(String(e.message).includes('no such table: '+table))return missing;throw e;}
 }
 async function link({env,user,body:b}){
   const org=user.org,n=b?.device_id,t=b?.parent_type,p=b?.parent_id;
   if(!id(n)||!await entityExists(env,org,'device',n))return E('Kifaa hakipo',404);
   await run(env,linkSQL);
   if(p===null){
     await run(env,'DELETE FROM topology_links WHERE org_id=? AND device_id=?',org,n);
     return J({ok:true});
   }
   if(!id(p)||!['device','router'].includes(t)||!await entityExists(env,org,t,p))return E('Kifaa cha juu hakipo',404);
   // Check the entire path and insert in one statement, including concurrent edits.
   const result=await run(env,`WITH RECURSIVE ancestors(kind,n) AS (
      SELECT ?,? UNION SELECT l.parent_type,l.parent_id FROM topology_links l
      JOIN ancestors a ON a.kind='device' AND a.n=l.device_id WHERE l.org_id=?
    ) INSERT INTO topology_links(org_id,device_id,parent_type,parent_id)
    SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM ancestors WHERE kind='device' AND n=?)
    ON CONFLICT(org_id,device_id) DO UPDATE SET parent_type=excluded.parent_type,parent_id=excluded.parent_id`,
    t,p,org,org,n,t,p,n);
   if(!result.meta.changes){
     const existing=await first(env,'SELECT parent_type,parent_id FROM topology_links WHERE org_id=? AND device_id=?',org,n);
     if(existing?.parent_type!==t||existing?.parent_id!==p)return E('Muunganisho huu utaunda mzunguko.',409);
   }
   return J({ok:true});
 }
 const identitySQL=`CREATE TABLE IF NOT EXISTS topology_identity (
  org_id INTEGER NOT NULL,router_id INTEGER NOT NULL,client_key TEXT NOT NULL,
  alias TEXT NOT NULL,category TEXT NOT NULL,PRIMARY KEY(org_id,router_id,client_key))`;
 function cleanName(raw){
   return typeof raw==='string'?raw.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,64):'';
 }
 function infer(host){
   if(/iphone|galaxy[-_ ]?[asmzf]\d|redmi|poco[-_ ]|itel[-_ ]|tecno|infinix|oppo|vivo|realme|pixel[-_ ]?\d|oneplus|smartphone|xiaomi|samsung[-_ ]?sm-[asgf]|(?:^|[-_ ])phone(?:$|[-_ ])/i.test(host))return 'phone';
   if(/desktop|laptop|macbook|imac|thinkpad|notebook|workstation|(?:^|[-_ ])pc(?:$|[-_ 0-9])/i.test(host))return 'computer';
   return 'unknown';
 }
 async function identity({env,user,body:b}){
   if(!id(b?.router_id)||!(/^[a-f0-9]{64}$/).test(b?.client_key||'')||typeof b?.alias!=='string'||b.alias.length>64||!['auto','phone','computer','server','unknown'].includes(b.category))return E('Hakiki jina na aina ya kifaa.');
   const org=user.org,r=await first(env,'SELECT * FROM routers WHERE id=? AND org_id=?',b.router_id,org);
   if(!r)return E('Router not found',404);
   if(!(await activity(env,org,r)).rows.some(c=>c.client_key===b.client_key))return E('Kifaa hakionekani kwa sasa.',409);
   await run(env,identitySQL);
   const alias=cleanName(b.alias);
   if(!alias&&b.category==='auto')await run(env,'DELETE FROM topology_identity WHERE org_id=? AND router_id=? AND client_key=?',org,r.id,b.client_key);
   else await run(env,'INSERT INTO topology_identity(org_id,router_id,client_key,alias,category) VALUES(?,?,?,?,?) ON CONFLICT(org_id,router_id,client_key) DO UPDATE SET alias=excluded.alias,category=excluded.category',org,r.id,b.client_key,alias,b.category);
   return J({ok:true});
 }
 const paths=[
  ['hotspot','/ip/hotspot/active?.proplist=user,address,mac-address'],
  ['pppoe','/ppp/active?.proplist=name,address,caller-id,service'],
  ['dhcp','/ip/dhcp-server/lease?.proplist=address,mac-address,status,host-name']
 ];
 const macOf=v=>/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(String(v||''))?String(v).toUpperCase():null;
 async function activity(env,org,r){
  const rows=[],errors=[];
  // Each router's three calls are independent. Failed protocols are unknown, not zero.
  const settled=await Promise.allSettled(paths.map(async([kind,path])=>({kind,items:await ros(env,r,'GET',path)})));
  const hosts=new Map(),dhcp=settled[2];
  if(dhcp.status==='fulfilled'&&Array.isArray(dhcp.value.items)){
   for(const lease of dhcp.value.items.slice(0,1000)){
    const mac=macOf(lease['mac-address']),host=cleanName(lease['host-name']);
    if(lease.status==='bound'&&mac&&host&&!/^(unknown|localhost|null|none)$/i.test(host)&&!macOf(host)&&!/^\d{1,3}(\.\d{1,3}){3}$/.test(host))hosts.set(mac,host);
   }
  }
  const seen=new Set();
  for(let i=0;i<paths.length;i++){
   const result=settled[i],kind=paths[i][0];
   if(result.status!=='fulfilled'||!Array.isArray(result.value.items)){errors.push({router:r.name,service:kind});continue;}
   const items=result.value.items;
   if(items.length>1000)errors.push({router:r.name,service:kind+' truncated at 1000 records'});
   for(const v of items.slice(0,1000)){
    if(kind==='dhcp'&&v.status!=='bound')continue;
    if(kind==='pppoe'&&v.service!=='pppoe')continue;
    const mac=macOf(v['mac-address']||v['caller-id']);
    const name=String(v.user||v.name||'').slice(0,240);
    if(!mac&&(!name||kind==='dhcp'))continue;
    const identity=mac?'mac:'+mac:kind+':user:'+name;
    if(seen.has(identity))continue;seen.add(identity);
    const clientKey=hex(await hmac(env.JWT_SECRET,'network-map:v1:'+org+':'+r.id+':'+identity));
    const address=String(v.address||'');
    const ipPart=/^\d{1,3}(\.\d{1,3}){3}$/.test(address)?address.split('.').at(-1):'';
    rows.push({hostname:hosts.get(mac)||'',router_id:r.id,router:r.name,client_key:clientKey,label:mac?'Device …'+mac.slice(-5):'Client '+clientKey.slice(0,8),ip_hint:ipPart?'….'+ipPart:'',kind,activity:kind==='dhcp'?'lease':'active'});
   }
  }
  return {rows,errors};
 }
 async function overview({env,user,url}){
  const org=user.org,now=Date.now(),requested=url.searchParams.get('router');
  const [routers,devices,links,assignments,identities]=await Promise.all([
   all(env,'SELECT * FROM routers WHERE org_id=? ORDER BY name',org),
   readOptional(env,org,'ops_devices'),readOptional(env,org,'topology_links'),readOptional(env,org,'map_client_sites'),readOptional(env,org,'topology_identity')
  ]);
  if(requested&&(!/^\d+$/.test(requested)||!routers.some(r=>r.id===+requested)))return E('Router not found',404);
  const parents=new Map(links.map(l=>[l.device_id,key(l.parent_type,l.parent_id)]));
  const assigned=new Map(assignments.map(a=>[a.router_id+':'+a.client_key,a]));
  const infra=[
   ...routers.map(r=>({type:'router',id:r.id,name:r.name,kind:'router',status:r.status==='offline'?'offline':!r.last_seen?'unknown':now-Date.parse(r.last_seen.replace(' ','T')+(r.last_seen.endsWith('Z')?'':'Z'))>180000?'stale':r.status,last_seen:r.last_seen})),
   ...devices.filter(d=>d.active===1).map(d=>({type:'device',id:d.id,name:d.name,kind:d.kind,status:!d.sampled_at?'unknown':now-d.sampled_at>180000?'stale':d.status,ping_ms:d.ping_ms,last_seen:d.sampled_at}))
  ].map(d=>({...d,parent:d.type==='device'?parents.get(d.id)||null:null,active_clients:0,leased_clients:0}));
  const byRef=new Map(infra.map(d=>[key(d.type,d.id),d]));
  const selected=requested?routers.filter(r=>r.id===+requested):routers.slice(0,10);
  const activityRows=await Promise.all(selected.map(r=>activity(env,org,r)));
  const errors=activityRows.flatMap(x=>x.errors);
  selected.forEach((r,i)=>{const d=byRef.get(key('router',r.id));if(activityRows[i].errors.filter(e=>paths.some(p=>p[0]===e.service)).length<paths.length){d.status='online';d.last_seen=new Date(now).toISOString();}else{d.status='unknown';}});
  const savedNames=new Map(identities.map(x=>[x.router_id+':'+x.client_key,x]));
  const clients=activityRows.flatMap(x=>x.rows).map(c=>{
   const a=assigned.get(c.router_id+':'+c.client_key),site=a&&byRef.get(key('device',a.device_id));
   const valid=site&&siteKinds.includes(site.kind);
   const core=byRef.get(key('router',c.router_id));
   if(c.activity==='active')core.active_clients++;else core.leased_clients++;
   if(valid){if(c.activity==='active')site.active_clients++;else site.leased_clients++;}
   const saved=savedNames.get(c.router_id+':'+c.client_key),override=saved?.category||'auto';
   return {...c,label:saved?.alias||c.hostname||c.label,alias:saved?.alias||'',override,category:override==='auto'?infer(c.hostname):override,assigned_site:valid?{id:site.id,name:site.name,assigned_at:a.updated_at}:null};
  });
  return J({generated_at:Date.now(),can_edit:ADMIN.includes(user.role),devices:infra,routers:routers.map(({id,name,status,last_seen})=>({id,name,status,last_seen})),clients,errors,partial:errors.length>0||(!requested&&routers.length>10),queried_routers:selected.length,router_limit:10});
 }
 async function assign({env,user,body:b}){
  if(!id(b?.router_id)||typeof b?.client_key!=='string'||!/^[a-f0-9]{64}$/.test(b.client_key))return E('Invalid client');
  const r=await first(env,'SELECT * FROM routers WHERE id=? AND org_id=?',b.router_id,user.org);
  if(!r)return E('Router not found',404);
  await run(env,clientSQL);
  if(b.device_id===null){await run(env,'DELETE FROM map_client_sites WHERE org_id=? AND router_id=? AND client_key=?',user.org,r.id,b.client_key);return J({ok:true});}
  if(!id(b.device_id)||b.confirm!==true)return E('Confirm that this device belongs to the selected network site');
  const d=await entityExists(env,user.org,'device',b.device_id);
  if(!d||!siteKinds.includes(d.kind))return E('Network site not found',404);
  const current=await activity(env,user.org,r);
  if(!current.rows.some(c=>c.client_key===b.client_key))return E('Client is no longer visible; refresh activity',409);
  await run(env,'INSERT INTO map_client_sites(org_id,router_id,client_key,device_id,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(org_id,router_id,client_key) DO UPDATE SET device_id=excluded.device_id,updated_at=excluded.updated_at',user.org,r.id,b.client_key,d.id,Date.now());
  return J({ok:true});
 }
 // Persist the first confirmed connection beyond the seven-day sample retention.
 async function apHistory(env,org){
   const rows=await readOptional(env,org,'topology_ap_history',null);
   if(rows?.some(x=>x.device_id===0))return rows;
   if(rows===null)await run(env,`CREATE TABLE IF NOT EXISTS topology_ap_history(
     org_id INTEGER NOT NULL, device_id INTEGER NOT NULL, host TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(org_id,device_id))`);
   const stmt=(sql,...args)=>env.DB.prepare(sql).bind(...args);
   await env.DB.batch([
     stmt(`CREATE TRIGGER IF NOT EXISTS record_ap_connection AFTER UPDATE OF status ON ops_devices
       WHEN NEW.kind='ap' AND NEW.active=1 AND NEW.status='online' AND NEW.sampled_at IS NOT NULL
       BEGIN INSERT OR IGNORE INTO topology_ap_history(org_id,device_id,host) VALUES(NEW.org_id,NEW.id,NEW.host); END`),
     stmt(`CREATE TRIGGER IF NOT EXISTS reset_ap_connection AFTER UPDATE OF host,kind,active ON ops_devices
       WHEN NEW.host<>OLD.host OR NEW.kind<>OLD.kind OR NEW.active=0
       BEGIN DELETE FROM topology_ap_history WHERE org_id=OLD.org_id AND device_id=OLD.id; END`),
     stmt(`INSERT OR IGNORE INTO topology_ap_history(org_id,device_id,host)
       SELECT d.org_id,d.id,d.host FROM ops_devices d
       WHERE d.org_id=? AND d.active=1 AND d.kind='ap' AND d.sampled_at IS NOT NULL AND (
       d.status='online' OR EXISTS(SELECT 1 FROM ops_samples s WHERE s.org_id=d.org_id AND s.device_id=d.id AND s.status='online')
       OR EXISTS(SELECT 1 FROM ops_events e WHERE e.org_id=d.org_id AND e.event_key LIKE 'ap-link:'||d.id||':%:online'))`,org),
     stmt("INSERT OR IGNORE INTO topology_ap_history(org_id,device_id,host) VALUES(?,0,'')",org)
   ]);
   return readOptional(env,org,'topology_ap_history');
 }
 async function visibility({env,user,body:b,ctx}){
   if(!id(b?.device_id)||typeof b.hidden!=='boolean')return E('Kagua kifaa',400);
   await apHistory(env,user.org);
   const change=await run(env,"UPDATE topology_ap_history SET hidden=? WHERE org_id=? AND device_id=? AND device_id>0",+b.hidden,user.org,b.device_id);
   if(!change.meta.changes)return E('AP haijathibitishwa',404);
   ctx.waitUntil(notifyTopology(env,user.org));
   return J({ok:true});
 }
 // Infrastructure-only view. Do not request hotspot, DHCP or PPP sessions.
 async function infrastructure({env,user}){
   const org=user.org,now=Date.now();
   const [routers,inventory,links]=await Promise.all([
    all(env,'SELECT id,name FROM routers WHERE org_id=? ORDER BY name',org),
    readOptional(env,org,'ops_devices',null),readOptional(env,org,'topology_links')
   ]);
   const registered=inventory||[];
   const history=new Map((inventory?await apHistory(env,org):[]).map(h=>[h.device_id,h]));
   const parents=new Map(links.map(l=>[l.device_id,key(l.parent_type,l.parent_id)]));
   const devices=routers.map(r=>({...r,type:'router',kind:'router',status:'unknown'}));
   for(const d of registered){
     if(!d.active||!['ap','router'].includes(d.kind))continue;
     let parent=parents.get(d.id),via=false;
     const seen=new Set([d.id]);
     while(parent?.startsWith('device:')){
       const n=Number(parent.slice(7));
       const other=registered.find(v=>v.id===n&&v.active);
       if(!other||seen.has(n)){parent=null;break;}
       if(['ap','router'].includes(other.kind))break;
       seen.add(n);via=true;parent=parents.get(n);
     }
     const h=history.get(d.id);
     const confirmed=d.kind==='ap'&&h?.host===d.host;
     devices.push({confirmed,hidden:confirmed&&!!h.hidden,id:d.id,name:d.name,kind:d.kind,type:'device',parent:parent||null,via,
       status:!d.sampled_at?'unknown':now-d.sampled_at>30000?'stale':d.status,
       last_down:d.kind==='ap'&&d.status==='offline',ping_ms:d.ping_ms,last_seen:d.sampled_at,link:d.note?.startsWith("AP link:")||false});
   }
   return J({devices,routers,inventory_ready:inventory!==null,generated_at:now,can_edit:ADMIN.includes(user.role)});
 }
 // Only dedicated, explicitly labelled Ethernet ports are evidence for a single AP.
 async function readPorts(env,r){
   const rows=await ros(env,r,'GET','/interface?.proplist=type,comment,running,disabled',undefined,2500);
   if(!Array.isArray(rows))throw Error('Missing interfaces');
   const ports=new Map();
   for(const x of rows){
     if(x?.type!=='ether')continue;
     const m=/^AP:((?:\d{1,3}\.){3}\d{1,3})\s+(.+)$/i.exec(cleanName(x.comment));
     if(!m||m[1].split('.').some(n=>+n>255)||!cleanName(m[2]))continue;
     const state=String(x.disabled)==='true'?'offline':String(x.running)==='true'?'online':String(x.running)==='false'?'offline':'unknown';
     ports.set(m[1],{name:cleanName(m[2]),state:ports.has(m[1])?'unknown':state});
   }
   return ports;
 }
 const apKey=async(env,org,r,key)=>hex(await hmac(env.JWT_SECRET,'ap-view:'+org+':'+r.id+':'+key)).slice(0,20);
 async function portStates({env,user,params}){
   const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',user.org,+params[0]);
   if(!r)return E('Router not found',404);
   try{
     const ports=await readPorts(env,r);
     const states=await Promise.all([...ports].slice(0,200).map(async([ip,p])=>[await apKey(env,user.org,r,ip),p.state]));
     return J({states:Object.fromEntries(states)});
   }catch{return E('Imeshindwa kusoma port za MikroTik',502);}
 }
 // Router evidence is read-only. Never enroll a ping target from an advertised name.
 async function discoverAP({env,user,params}){
   const org=user.org;
   const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',org,+params[0]);
   if(!r)return E('Router not found',404);
   const paths=[
     '/ip/neighbor?.proplist=identity,platform,board,address,address4,mac-address,system-caps-enabled,system-description',
     '/ip/dhcp-server/lease?.proplist=address,mac-address,status,host-name,comment,disabled'
   ];
   const [inventory,results,ports]=await Promise.all([
     readOptional(env,org,'ops_devices'),
     Promise.allSettled(paths.map(path=>ros(env,r,'GET',path,undefined,4200))),readPorts(env,r).catch(()=>null)
   ]);
   const known=new Map(inventory.filter(d=>d.kind==='ap').map(d=>[d.host.toLowerCase(),d]));
   const byKey=new Map(),seenMac=new Set(),sources=[],warnings=[];
   const model=/(?:^|[^a-z0-9])(?:ap(?:\d+|[-_ ]?\d+)?|access[-_ ]?point|(?:rg[-_]?)?rap\d[\w()-]*|eap\d[\w-]*|gwn76\d\d\w*|uap[-_]?[\w-]*|unifi[-_ ]?ap|cpe[-_ ]?ap|xv2[-_]\w+|cap[-_ ]?(?:ac|ax|xl)|wap[-_ ]?(?:ac|ax))(?:$|[^a-z0-9])/i;
   for(const [i,res] of results.entries()){
     const source=i?'DHCP':'Neighbors';
     if(!Array.isArray(res.value)){warnings.push(source);continue;}
     sources.push(source);
     if(res.value.length>4000)warnings.push(source+' > 4000');
     for(const x of res.value.slice(0,4000)){
       if(!x||i&&(x.status!=='bound'||String(x.disabled)==='true'))continue;
       const addr=String(x.address4||x.address||'');
       const ip=/^(?:\d{1,3}\.){3}\d{1,3}$/.test(addr)&&addr!=='0.0.0.0'?addr:'';
       const mac=macOf(x['mac-address']);
       const name=cleanName(i?x['host-name']:x.identity);
       const comment=i?cleanName(x.comment):'';
       const info=[x.platform,x.board,x['system-description']].map(cleanName).join(' ');
       const wlan=!i&&/\b(?:wlan[-_ ]?access[-_ ]?point|wlan[-_ ]?ap|wireless[-_ ]?access[-_ ]?point)\b/i.test(x['system-caps-enabled']||'');
       const registered=known.get(ip)||known.get(name.toLowerCase());
       if(registered&&!registered.active)continue;
       if(!registered&&!wlan&&!model.test(comment)&&(!model.test(name+' '+info)||infer(name)!=='unknown'||/android|ipad|phone/i.test(name)))continue;
       const key=ip||mac||name;
       if(!key||byKey.has(key)||(mac&&seenMac.has(mac))||byKey.size>=200)continue;
       if(mac)seenMac.add(mac);
       const label=/^ap(?:$|[-_ 0-9])/i.test(comment)?comment:name&&!macOf(name)&&name!==ip?name:cleanName(x.board)||'Access Point '+(byKey.size+1);
       byKey.set(key,{name:label,source,registered:registered?.id||null,
         ...(ADMIN.includes(user.role)&&ip?{ip}:{})});
     }
   }
   if(ports){
     sources.push('Ethernet');
     for(const [ip,p] of ports){
       const reg=known.get(ip);
       if(reg&&!reg.active||!byKey.has(ip)&&byKey.size>=200)continue;
       byKey.set(ip,{name:p.name,source:'Ethernet',port:p.state,registered:reg?.id||null,
         ...(ADMIN.includes(user.role)?{ip}:{})});
     }
   }
   const aps=await Promise.all([...byKey].map(async ([key,row])=>({...row,
     id:await apKey(env,org,r,key)})));
   return J({aps,sources,warnings});
 }
 async function checkRouter({env,user,params}){
   const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',user.org,+params[0]);
   if(!r)return E('Router not found',404);
   try{
     const result=await ros(env,r,'GET','/system/resource',undefined,3000);
     if(!result||typeof result!=='object')throw Error('Bad response');
     return J({status:'online',last_seen:Date.now()});
   }catch(err){
     const status=/timeout|timed out|network|connection|unreachable|dns|fetch failed/i.test(err.message+' '+err.name)?'offline':'unknown';
     return J({status,last_seen:null});
   }
 }
 // Only probe active, administrator-registered private AP addresses. Never accept a target address from the page.
 async function checkAPs({env,user,body}){
   const org=user.org,now=Date.now();
   if(!Array.isArray(body?.ids)||!body.ids.length||body.ids.length>6||!body.ids.every(id))return E('Invalid AP list',400);
   const [routers,inventory,links,history]=await Promise.all([
     all(env,'SELECT * FROM routers WHERE org_id=?',org),readOptional(env,org,'ops_devices'),
     readOptional(env,org,'topology_links'),apHistory(env,org)
   ]);
   const parents=new Map(links.map(l=>[l.device_id,l]));
   const targets=inventory.filter(d=>d.active&&d.kind==='ap'&&body.ids.includes(d.id)&&!history.some(h=>h.device_id===d.id&&h.hidden));
   const results=await Promise.all(targets.map(async d=>{
     const result=(status,reason='')=>({id:d.id,status,reason,at:Date.now()});
     if(d.sampled_at&&now-d.sampled_at<30000&&['online','offline'].includes(d.status))return result('skip');
     const ip=d.host;
     const parts=ip.split('.').map(Number);
     if(parts.length!==4||parts.join('.')!==ip||!parts.every(n=>Number.isInteger(n)&&n>=0&&n<=255)||
       !(parts[0]===10||parts[0]===192&&parts[1]===168||parts[0]===172&&parts[1]>=16&&parts[1]<=31))
       return result('unknown','Weka IPv4 ya ndani ya AP');
     let p=parents.get(d.id);
     const seen=new Set();
     while(p?.parent_type==='device'){
       if(seen.has(p.parent_id))return result('unknown','Kagua njia ya router');
       seen.add(p.parent_id);p=parents.get(p.parent_id);
     }
     const router=p?routers.find(r=>r.id===p.parent_id):routers.length===1?routers[0]:null;
     if(!router)return result('unknown','Chagua router ya AP');
     let replies;
     try{replies=await ros(env,router,'POST','/ping',{address:ip,count:'2',interval:'300ms'},undefined,3800);}
     catch(err){return result('unknown',/401|403|permission|not enough rights/i.test(err.message)?'Kagua ruhusa ya ping ya MikroTik':'MikroTik imeshindwa kupima ping');}
     const last=Array.isArray(replies)?replies.at(-1):null;
     if(!last||Number(last.sent)!==2)return result('unknown','Jibu la ping halijakamilika');
     if(String(last.received)==='0')return result('offline','IP ya AP haijibu ping');
     if(!['1','2'].includes(String(last.received))||!replies.some(x=>x.host===ip&&x.time&&!x.status))return result('unknown','Jibu la AP halijathibitishwa');
     if(!history.some(h=>h.device_id===d.id&&h.host===ip)){
       await run(env,`INSERT OR IGNORE INTO topology_ap_history(org_id,device_id,host)
         SELECT org_id,id,host FROM ops_devices WHERE org_id=? AND id=? AND active=1 AND kind='ap' AND host=?`,org,d.id,ip);
     }
     return result('online');
   }));
   return J({results});
 }
 const routes=[
  ['POST',/^\/api\/network-map\/check-aps$/,checkAPs,STAFF],
  ['PUT',/^\/api\/network-map\/visibility$/,visibility,ADMIN],
  ['GET',/^\/api\/network-map\/ports\/(\d+)$/,portStates,STAFF],
  ['GET',/^\/api\/network-map\/discover\/(\d+)$/,discoverAP,STAFF],
  ['GET',/^\/api\/network-map\/infrastructure$/,infrastructure,STAFF],
  ['GET',/^\/api\/network-map\/health\/(\d+)$/,checkRouter,STAFF],
  ['PUT',/^\/api\/network-map\/identity$/,identity,ADMIN],
  ['GET',/^\/api\/network-map$/,overview,STAFF],
  ['PUT',/^\/api\/network-map\/link$/,link,ADMIN],
  ['PUT',/^\/api\/network-map\/assign$/,assign,ADMIN]
 ];
 return {routes};
}
