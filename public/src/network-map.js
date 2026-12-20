// Network Map: tenant-scoped locations and masked, read-only router activity.
// User devices are attached to operator-assigned NETWORK SITES, never tracked by GPS.
export function networkMap({J,E,first,all,run,ros,hmac,hex,str}){
 const ADMIN=['owner','admin'], STAFF=[...ADMIN,'manager','technician'];
 const id=n=>Number.isInteger(n)&&n>0;
 const validPoint=(lat,lng)=>typeof lat==='number'&&typeof lng==='number'&&Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=-90&&lat<=90&&lng>=-180&&lng<=180;
 const key=(type,n)=>type+':'+n;
 const siteKinds=['ap','olt','switch','router','other'];
 async function entityExists(env,org,type,n){
  return type==='router'?first(env,'SELECT id FROM routers WHERE id=? AND org_id=?',n,org):type==='device'?first(env,'SELECT id,kind FROM ops_devices WHERE id=? AND org_id=? AND active=1',n,org):null;
 }
 async function config({env,user,body:b}){
  const browserKey=typeof b?.browser_key==='string'?b.browser_key.trim():null, mapId=typeof b?.map_id==='string'?b.map_id.trim():null;
  if(browserKey===null||(browserKey&&!/^[A-Za-z0-9_-]{20,160}$/.test(browserKey))||mapId===null||(mapId&&!/^[A-Za-z0-9_-]{1,100}$/.test(mapId))||(browserKey&&!mapId))return E('Provide a restricted Google Maps browser API key and Map ID, or leave both blank.');
  await run(env,'INSERT INTO map_config(org_id,browser_key,map_id) VALUES(?,?,?) ON CONFLICT(org_id) DO UPDATE SET browser_key=excluded.browser_key,map_id=excluded.map_id',user.org,browserKey,mapId);
  return J({ok:true});
 }
 async function locationPut({env,user,body:b}){
  const type=b?.entity_type,n=b?.entity_id;
  if(!['router','device'].includes(type)||!id(n))return E('Invalid network device');
  if(!await entityExists(env,user.org,type,n))return E('Device not found',404);
  if(b.remove===true){await run(env,'DELETE FROM map_locations WHERE org_id=? AND entity_type=? AND entity_id=?',user.org,type,n);return J({ok:true});}
  const site=typeof b.site_name==='string'?b.site_name.trim():null,cov=b.coverage_m??null;
  if(!validPoint(b.lat,b.lng)||site===null||site.length>100||(cov!==null&&(!Number.isInteger(cov)||cov<1||cov>10000)))return E('Invalid coordinates, site name or estimated coverage radius');
  await run(env,'INSERT INTO map_locations(org_id,entity_type,entity_id,lat,lng,site_name,coverage_m,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(org_id,entity_type,entity_id) DO UPDATE SET lat=excluded.lat,lng=excluded.lng,site_name=excluded.site_name,coverage_m=excluded.coverage_m,updated_at=excluded.updated_at',user.org,type,n,b.lat,b.lng,site,cov,Date.now());
  return J({ok:true});
 }
 const paths=[
  ['hotspot','/ip/hotspot/active?.proplist=user,address,mac-address'],
  ['pppoe','/ppp/active?.proplist=name,address,caller-id,service'],
  ['dhcp','/ip/dhcp-server/lease?.proplist=address,mac-address,status']
 ];
 const macOf=v=>/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(String(v||''))?String(v).toUpperCase():null;
 async function activity(env,org,r){
  const rows=[],errors=[];
  // Each router's three calls are independent. Failed protocols are unknown, not zero.
  const settled=await Promise.allSettled(paths.map(async([kind,path])=>({kind,items:await ros(env,r,'GET',path)})));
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
    rows.push({router_id:r.id,router:r.name,client_key:clientKey,label:mac?'Device …'+mac.slice(-5):'Client '+clientKey.slice(0,8),ip_hint:ipPart?'….'+ipPart:'',kind,activity:kind==='dhcp'?'lease':'active'});
   }
  }
  return {rows,errors};
 }
 async function overview({env,user,url}){
  const org=user.org,now=Date.now(),requested=url.searchParams.get('router');
  const [cfg,routers,devices,locations,assignments]=await Promise.all([
   first(env,'SELECT browser_key,map_id FROM map_config WHERE org_id=?',org),
   all(env,'SELECT * FROM routers WHERE org_id=? ORDER BY name',org),
   all(env,'SELECT id,name,kind,status,sampled_at,ping_ms FROM ops_devices WHERE org_id=? AND active=1 ORDER BY kind,name',org),
   all(env,'SELECT entity_type,entity_id,lat,lng,site_name,coverage_m,updated_at FROM map_locations WHERE org_id=?',org),
   all(env,'SELECT router_id,client_key,device_id,updated_at FROM map_client_sites WHERE org_id=?',org)
  ]);
  if(requested&&(!/^\d+$/.test(requested)||!routers.some(r=>r.id===+requested)))return E('Router not found',404);
  const loc=new Map(locations.map(l=>[key(l.entity_type,l.entity_id),l]));
  const assigned=new Map(assignments.map(a=>[a.router_id+':'+a.client_key,a]));
  const infra=[
   ...routers.map(r=>({type:'router',id:r.id,name:r.name,kind:'router',status:r.status==='offline'?'offline':!r.last_seen?'unknown':now-Date.parse(r.last_seen.replace(' ','T')+(r.last_seen.endsWith('Z')?'':'Z'))>180000?'stale':r.status,last_seen:r.last_seen})),
   ...devices.map(d=>({type:'device',id:d.id,name:d.name,kind:d.kind,status:!d.sampled_at?'unknown':now-d.sampled_at>180000?'stale':d.status,ping_ms:d.ping_ms,last_seen:d.sampled_at}))
  ].map(d=>({...d,location:loc.get(key(d.type,d.id))||null,active_clients:0,leased_clients:0}));
  const byRef=new Map(infra.map(d=>[key(d.type,d.id),d]));
  const selected=requested?routers.filter(r=>r.id===+requested):routers.slice(0,10);
  const activityRows=await Promise.all(selected.map(r=>activity(env,org,r)));
  const errors=activityRows.flatMap(x=>x.errors);
  selected.forEach((r,i)=>{const d=byRef.get(key('router',r.id));if(activityRows[i].errors.filter(e=>paths.some(p=>p[0]===e.service)).length<paths.length){d.status='online';d.last_seen=new Date(now).toISOString();}else{d.status='unknown';}});
  const clients=activityRows.flatMap(x=>x.rows).map(c=>{
   const a=assigned.get(c.router_id+':'+c.client_key),site=a&&byRef.get(key('device',a.device_id));
   const valid=site&&siteKinds.includes(site.kind);
   if(valid&&site.location){if(c.activity==='active')site.active_clients++;else site.leased_clients++;}
   return {...c,assigned_site:valid?{id:site.id,name:site.name,mapped:!!site.location,assigned_at:a.updated_at}:null};
  });
  return J({generated_at:Date.now(),config:cfg||{browser_key:'',map_id:''},can_edit:ADMIN.includes(user.role),devices:infra,routers:routers.map(({id,name,status,last_seen})=>({id,name,status,last_seen})),clients,errors,partial:errors.length>0||(!requested&&routers.length>10),queried_routers:selected.length,router_limit:10});
 }
 async function assign({env,user,body:b}){
  if(!id(b?.router_id)||typeof b?.client_key!=='string'||!/^[a-f0-9]{64}$/.test(b.client_key))return E('Invalid client');
  const r=await first(env,'SELECT * FROM routers WHERE id=? AND org_id=?',b.router_id,user.org);
  if(!r)return E('Router not found',404);
  if(b.device_id===null){await run(env,'DELETE FROM map_client_sites WHERE org_id=? AND router_id=? AND client_key=?',user.org,r.id,b.client_key);return J({ok:true});}
  if(!id(b.device_id)||b.confirm!==true)return E('Confirm that this device belongs to the selected network site');
  const d=await entityExists(env,user.org,'device',b.device_id);
  if(!d||!siteKinds.includes(d.kind))return E('Network site not found',404);
  if(!await first(env,"SELECT entity_id FROM map_locations WHERE org_id=? AND entity_type='device' AND entity_id=?",user.org,d.id))return E('Set site coordinates first',409);
  const current=await activity(env,user.org,r);
  if(!current.rows.some(c=>c.client_key===b.client_key))return E('Client is no longer visible; refresh activity',409);
  await run(env,'INSERT INTO map_client_sites(org_id,router_id,client_key,device_id,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(org_id,router_id,client_key) DO UPDATE SET device_id=excluded.device_id,updated_at=excluded.updated_at',user.org,r.id,b.client_key,d.id,Date.now());
  return J({ok:true});
 }
 const routes=[
  ['GET',/^\/api\/network-map$/,overview,STAFF],
  ['PUT',/^\/api\/network-map\/config$/,config,ADMIN],
  ['PUT',/^\/api\/network-map\/location$/,locationPut,ADMIN],
  ['PUT',/^\/api\/network-map\/assign$/,assign,ADMIN]
 ];
 return {routes};
}
