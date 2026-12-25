// SQLite-backed D1 shim exercises the real Worker routes. No external messages or network hardware accessed.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../migration-isp-operations.sql',import.meta.url),'utf8')); // idempotence
db.exec(`INSERT INTO orgs(id,name) VALUES(1,'Test org'),(2,'Other org');
INSERT INTO users(id,org_id,name,email,password_hash,role) VALUES(1,1,'Admin','admin@test.org','x','owner'),(2,2,'Other','other@test.org','x','owner'),(3,1,'Cashier','cash@test.org','x','cashier');
INSERT INTO routers(id,org_id,name,host,username,password_enc) VALUES(1,1,'Test router','router.test','x','x');
INSERT INTO packages(id,org_id,name,price,duration_minutes) VALUES(1,1,'Plan',2000,60);`);
const D1={
 prepare(sql){return {bind(...vals){const st=db.prepare(sql);return {first:async()=>st.get(...vals)||null,all:async()=>({results:st.all(...vals)}),run:async()=>{const r=st.run(...vals);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}};}};},
 async batch(stmts){db.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}
};
const env={DB:D1,JWT_SECRET:'test-secret-only',ENC_KEY:'12'.repeat(32),PAYMENTS_PROVIDER:'live',WEBHOOK_SECRET:'test-webhook'};
const base64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function jwt(id){const p=base64({id,tv:0,exp:Math.floor(Date.now()/1000)+3600}),h=base64({alg:'HS256',typ:'JWT'});return h+'.'+p+'.'+createHmac('sha256',env.JWT_SECRET).update(h+'.'+p).digest('base64url');}
async function call(path,method='GET',body,user=1,auth=null,headers={}){
 const h={'Content-Type':'application/json',...headers};if(auth)h.Authorization='Bearer '+auth;else if(user)h.Authorization='Bearer '+jwt(user);
 const ctx={tasks:[],waitUntil(p){this.tasks.push(p);}};
 const r=await worker.fetch(new Request('https://test.invalid/api'+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}),env,ctx);await Promise.all(ctx.tasks);return [r.status,await r.json()];
}
const ok=async(...args)=>{const [status,d]=await call(...args);assert(status>=200&&status<300,JSON.stringify({args,status,d}));return d;};
const denied=async(status,...args)=>assert.equal((await call(...args))[0],status,JSON.stringify(args));
db.exec(readFileSync(new URL('../migration-network-map.sql',import.meta.url),'utf8'));
db.exec(`INSERT INTO users(id,org_id,name,email,password_hash,role) VALUES(4,1,'Tech','tech@test.org','x','technician');
INSERT INTO routers(id,org_id,name,host,username,password_enc) VALUES(2,2,'Private router','other.test','x','x');
INSERT INTO ops_devices(id,org_id,name,kind,host,status,sampled_at) VALUES(7,1,'AP 1','ap','ap.test','online',${Date.now()}),(8,1,'OLT 1','olt','olt.test','online',${Date.now()}),(9,2,'Private AP','ap','other.test','online',${Date.now()});`);
await ok('/suite/router/1/settings','PUT',{name:'Router test',host:'router.test',port:443,username:'reader',password:'test-password'});
const mocks={
 '/rest/ip/hotspot/active':[{'user':'SECRET-VOUCHER','address':'192.168.88.10','mac-address':'AA:11:22:33:44:55'}],
 '/rest/ppp/active':[{name:'SECRET-PPP',service:'pppoe',address:'192.168.88.11','caller-id':'AA:11:22:33:44:66'},{name:'VPN-ADMIN',service:'sstp','caller-id':'AA:11:22:33:44:99'}],
 '/rest/ip/dhcp-server/lease':[{status:'bound',address:'192.168.88.10','mac-address':'aa:11:22:33:44:55','host-name':'Galaxy-A54'},{status:'bound',address:'192.168.88.12','mac-address':'AA:11:22:33:44:77','host-name':'DESKTOP-QW'},{status:'waiting',address:'192.168.88.13','mac-address':'AA:11:22:33:44:88'}]};
let broken=false;
globalThis.fetch=async(url,opts)=>{const u=new URL(url);assert.equal(u.hostname,'router.test');assert.equal(opts.method,'GET');if(broken&&u.pathname.includes('/ppp/'))return new Response('unavailable',{status:500});return Response.json(mocks[u.pathname]||[]);};
await denied(401,'/network-map','GET',undefined,0);
await denied(403,'/network-map','GET',undefined,3);
await denied(404,'/network-map?router=2');
db.exec('DROP TABLE topology_identity; DROP TABLE topology_links; DROP TABLE map_client_sites');
await ok('/network-map');
const link={device_id:7,parent_type:'device',parent_id:8};
await denied(403,'/network-map/link','PUT',link,4);
await denied(404,'/network-map/link','PUT',{...link,parent_id:9});
await ok('/network-map/link','PUT',link);
await denied(409,'/network-map/link','PUT',{...link,device_id:8,parent_id:7});
await denied(409,'/network-map/link','PUT',{...link,parent_id:7});
await ok('/network-map/link','PUT',{device_id:8,parent_type:'router',parent_id:1});
let d=await ok('/network-map');assert.equal(d.devices.length,3);assert.equal(d.clients.length,3);assert.equal(d.clients.filter(c=>c.activity==='active').length,2);assert.equal(d.clients.filter(c=>c.activity==='lease').length,1);assert(!d.config);assert.equal(d.devices.find(x=>x.id===7).parent,'device:8');assert.equal(d.partial,false);
const raw=JSON.stringify(d);for(const v of ['SECRET-VOUCHER','SECRET-PPP','AA:11:22:33:44:55','192.168.88.10','VPN-ADMIN','Private AP','Private router'])assert(!raw.includes(v),v);
const c=d.clients.find(c=>c.kind==='hotspot');assert.match(c.client_key,/^[a-f0-9]{64}$/);
assert.equal(c.label,'Galaxy-A54');assert.equal(c.category,'phone');
assert.equal(d.clients.find(x=>x.kind==='dhcp').category,'computer');
assert.equal(d.clients.find(x=>x.kind==='pppoe').category,'unknown');
const path='/network-map/identity',info={router_id:1,client_key:c.client_key,alias:'Ofisi',category:'computer'};
await denied(403,path,'PUT',info,4);
await denied(404,path,'PUT',{...info,router_id:2});
await denied(400,path,'PUT',{...info,category:'fake'});
await ok(path,'PUT',info);
const saved=(await ok('/network-map')).clients.find(x=>x.client_key===c.client_key);
assert.equal(saved.label,'Ofisi');assert.equal(saved.category,'computer');
await ok(path,'PUT',{...info,alias:'',category:'auto'});
assert.equal((await ok('/network-map')).clients.find(x=>x.client_key===c.client_key).label,'Galaxy-A54');
console.log('PASS: names, classification, role checks, override and reset');
const body={router_id:1,client_key:c.client_key,device_id:7,confirm:true};
await denied(403,'/network-map/assign','PUT',body,4);
await denied(404,'/network-map/assign','PUT',{...body,device_id:9});

await denied(400,'/network-map/assign','PUT',{...body,confirm:false});
await denied(409,'/network-map/assign','PUT',{...body,client_key:'0'.repeat(64)});
await ok('/network-map/assign','PUT',body);
d=await ok('/network-map?router=1');assert.equal(d.devices.find(v=>v.type==='device'&&v.id===7).active_clients,1);assert.equal(d.clients.find(v=>v.client_key===c.client_key).assigned_site.name,'AP 1');
assert.equal((await ok('/network-map','GET',undefined,4)).can_edit,false);
broken=true;d=await ok('/network-map');assert.equal(d.partial,true);assert.equal(d.errors[0].service,'pppoe');
await ok('/network-map/assign','PUT',{...body,device_id:null});
assert.equal((await ok('/network-map')).clients.find(v=>v.client_key===c.client_key).assigned_site,null);
console.log('Network map tests passed: permissions, tenant isolation, topology links and loops, masked client data, dedup, PPPoE-only, failure and assignments.');
const infra=await ok('/network-map/infrastructure');
assert(!infra.clients);assert.equal(infra.devices.length,2);
assert.equal(infra.devices.find(d=>d.kind==='ap').via,true);
assert.equal(infra.devices.find(d=>d.kind==='ap').parent,'router:1');
await denied(403,'/network-map/infrastructure','GET',undefined,3);
await denied(404,'/network-map/health/2');
globalThis.fetch=async()=>Response.json({uptime:'1d'});
assert.equal((await ok('/network-map/health/1')).status,'online');
globalThis.fetch=async()=>{throw new Error('network timeout')};
assert.equal((await ok('/network-map/health/1')).status,'offline');
globalThis.fetch=async()=>new Response('Denied',{status:403});
assert.equal((await ok('/network-map/health/1')).status,'unknown');
console.log('PASS: AP uplink via hidden OLT, RouterOS up, timeout, denied and tenant boundaries');
await denied(404,'/network-map/discover/2');
await denied(403,'/network-map/discover/1','GET',undefined,3);
const samples=[
 {identity:'RAP6262-G',address:'10.0.0.2'},
 {identity:'Kituo',address4:'10.0.0.3','system-caps-enabled':'bridge,wlan-ap'},
 {identity:'Android-AP',address:'10.0.0.4'}
];
const leases=[
 ...mocks['/rest/ip/dhcp-server/lease'],
 {status:'bound','host-name':'EAP650-Outdoor',address:'10.0.0.2'},
 {status:'bound',comment:'AP-Mfipa',address:'10.0.0.5'},
 {status:'bound','host-name':'GWN7600LR',address:'10.0.0.6'},
 {status:'waiting','host-name':'AP-Offline',address:'10.0.0.7'},
 {status:'bound','host-name':'iPhone-AP',address:'10.0.0.8'}
];
globalThis.fetch=async(url,opts)=>{assert.equal(opts.method,'GET');return Response.json(url.includes('neighbor')?samples:leases)};
const scan=await ok('/network-map/discover/1');
assert.deepEqual(scan.aps.map(x=>x.name),['RAP6262-G','Kituo','AP-Mfipa','GWN7600LR']);
assert.equal(scan.aps[0].ip,'10.0.0.2');
assert(!(await ok('/network-map/discover/1','GET',undefined,4)).aps.some(a=>a.ip));
db.exec("UPDATE ops_devices SET host='10.0.0.2' WHERE id=7");
assert.equal((await ok('/network-map/discover/1')).aps[0].registered,7);
globalThis.fetch=async url=>url.includes('neighbor')?new Response('',{status:403}):Response.json(leases);
assert.deepEqual((await ok('/network-map/discover/1')).warnings,['Neighbors']);
console.log('PASS: router discovery, isolation, deduplication, client filtering, permissions');
await denied(404,'/network-map/ports/2');
await denied(403,'/network-map/ports/1','GET',undefined,3);
const port={type:'ether',comment:'AP:10.0.0.5 AP-Mfipa',running:'true'};
globalThis.fetch=async url=>Response.json(url.includes('/interface?')?[port,{type:'bridge',comment:'AP:10.0.0.8 BAD'},{type:'ether',comment:'uplink'}]:url.includes('lease')?leases:[]);
const result=await ok('/network-map/discover/1');
const physical=result.aps.filter(a=>a.name==='AP-Mfipa');
assert.equal(physical.length,1);assert.equal(physical[0].port,'online');
port.running='false';
assert.deepEqual((await ok('/network-map/ports/1')).states,{[physical[0].id]:'offline'});
assert.equal((await ok('/network-map/discover/1')).aps.find(a=>a.name==='AP-Mfipa').port,'offline');
port.running=true;
assert.equal((await ok('/network-map/ports/1')).states[physical[0].id],'online');
console.log('PASS: only dedicated Ethernet, DHCP deduplication, down/up, tenant permissions');
const historyAP=async()=> (await ok('/network-map/infrastructure')).devices.find(d=>d.kind==='ap'&&d.id===7);
db.exec("UPDATE ops_devices SET status='online',sampled_at=12345 WHERE id=7;UPDATE ops_devices SET status='offline' WHERE id=7;DELETE FROM ops_samples");
assert((await historyAP()).confirmed);
const hide={device_id:7,hidden:true};
await denied(403,'/network-map/visibility','PUT',hide,4);
await denied(404,'/network-map/visibility','PUT',hide,2);
await ok('/network-map/visibility','PUT',hide);
db.exec("UPDATE ops_devices SET status='online' WHERE id=7");
assert((await historyAP()).hidden);
await ok('/network-map/visibility','PUT',{...hide,hidden:false});
assert(!(await historyAP()).hidden);
db.exec("UPDATE ops_devices SET host='other-ap.test',status='unknown',sampled_at=NULL WHERE id=7");
assert(!(await historyAP()).confirmed);
console.log('PASS: persistent AP history, tenant and role checks, hide, restore, host reassignment');
const checkPath='/network-map/check-aps';
db.exec("UPDATE ops_devices SET host='192.168.88.45',status='unknown',sampled_at=NULL WHERE id=7");
let pingCalls=0;
globalThis.fetch=async (url,options)=>{
 pingCalls++;
 assert.equal(new URL(url).pathname,'/rest/ping');
 assert.equal(options.method,'POST');
 assert.deepEqual(JSON.parse(options.body),{address:'192.168.88.45',count:'2',interval:'300ms'});
 return Response.json([{host:'192.168.88.45',time:'620us',received:'1',sent:'1'},{host:'192.168.88.45',time:'426us',received:'2',sent:'2'}]);
};
const runCheck=async()=> (await ok(checkPath,'POST',{ids:[7,8,9],address:'1.2.3.4'})).results;
await denied(403,checkPath,'POST',{ids:[7]},3);
await denied(400,checkPath,'POST',{ids:['192.168.88.45']});
assert.deepEqual((await runCheck()).map(x=>x.status),['online']);
assert.equal(pingCalls,1);assert((await historyAP()).confirmed);
globalThis.fetch=async()=>Response.json([{sent:'2',received:'0',status:'timeout'}]);
assert.equal((await runCheck())[0].status,'offline');assert((await historyAP()).confirmed);
globalThis.fetch=async()=>new Response('Denied',{status:403});
assert.match((await runCheck())[0].reason,/ruhusa/);
db.exec("UPDATE ops_devices SET host='8.8.8.8' WHERE id=7");
assert.match((await runCheck())[0].reason,/IPv4/);
console.log('PASS: registered-only MikroTik verification, persistent confirmation, timeout, denied and address scope');
