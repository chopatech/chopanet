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
await denied(401,'/ops/overview','GET',undefined,0);
await denied(403,'/ops/config','GET',undefined,3);
await ok('/ops/config','PUT',{speed_url:'https://speedtest.example.com'});
await denied(400,'/ops/config','PUT',{speed_url:'javascript:alert(1)'});
const {token}=await ok('/ops/agent-token','POST',{});
await ok('/ops/devices','POST',{name:'OLT test',kind:'olt',host:'192.168.88.10',snmp:true});
await ok('/ops/devices','POST',{name:'WAN test',kind:'wan',host:'1.1.1.1',snmp:false});
const devices=await ok('/ops/agent/targets','GET',undefined,0,token);assert.equal(devices.devices.length,2);
await denied(401,'/ops/agent/targets','GET',undefined,0,'ab'.repeat(32));
await denied(404,'/ops/devices/1','DELETE',undefined,2);
await ok('/ops/agent/report','POST',{samples:[{id:1,ping_ms:1.5,jitter_ms:.3,loss_pct:0,snmp_state:'ok',sysname:'OLT',uptime:'10 days'},{id:2,ping_ms:22,jitter_ms:3,loss_pct:0}]},0,token);
const samples=await ok('/ops/devices/1/history');assert.equal(samples.length,1);assert.equal(samples[0].ping_ms,1.5);
await ok('/ops/agent/speed','POST',{status:'ok',download_mbps:245,upload_mbps:235,ping_ms:18,jitter_ms:1},0,token);
await denied(429,'/ops/agent/speed','POST',{status:'failed'},0,token);
let o=await ok('/ops/overview');assert.equal(o.officeSpeed.download_mbps,245);assert.equal(o.devices[0].status,'online');
assert.equal((await ok('/ops/overview','GET',undefined,2)).devices.length,0);
await ok('/ops/technicians','POST',{name:'Fundi test',phone:'0712345678',area:'Kibaha'});
const ticket=await ok('/ops/support/1','POST',{customer:'Test customer',phone:'0712345678',subject:'Slow',body:'Connection slow'},0,null,{'CF-Connecting-IP':'192.0.2.1'});assert(ticket.reference.startsWith('SUP-'));
db.exec('DROP TABLE ops_ticket_reads'); // Existing deployment
const unreadCount=async (user=1)=>(await ok('/notifications','GET',undefined,user)).find(x=>x.go==='support')?.count||0;
assert.equal(await unreadCount(),1);
assert.equal(await unreadCount(2),0);
const tickets=await ok('/ops/tickets');assert.equal(tickets.length,1);
assert.equal(tickets[0].unread,1);
const readPath='/ops/tickets/'+tickets[0].id+'/read';
await denied(404,readPath,'POST',{},2);
await denied(401,readPath,'POST',{},0);
await ok(readPath,'POST',{});
await ok(readPath,'POST',{});
assert.equal(await unreadCount(),0);
assert.equal(await unreadCount(3),1);
assert.equal((await ok('/ops/tickets'))[0].status,'open');
assert.equal((await ok('/ops/tickets'))[0].unread,0);

await ok('/ops/tickets/'+tickets[0].id,'PUT',{status:'in_progress',priority:'urgent',tech_id:1,notes:'Visit planned'});
await denied(400,'/ops/tickets/'+tickets[0].id,'PUT',{status:'in_progress',priority:'urgent',tech_id:999});
assert.equal((await ok('/ops/tickets','GET',undefined,2)).length,0);
await ok('/ops/stock','POST',{name:'ONU',sku:'ONU1',category:'Fiber',minimum:2,location:'Store',unit:'pcs'});
await ok('/ops/stock/1/move','POST',{delta:10,note:'Delivery'});
await ok('/ops/stock/1/move','POST',{delta:-3,note:'Installation'});
await denied(409,'/ops/stock/1/move','POST',{delta:-8,note:'Excess'});
await denied(404,'/ops/stock/1/move','POST',{delta:1,note:'Invalid tenant'},2);
const stock=await ok('/ops/stock');assert.equal(stock.items[0].quantity,7);assert.equal(stock.moves.length,2);
assert.equal((await ok('/ops/portal/1','GET',undefined,0)).speed_url,'https://speedtest.example.com/');
await ok('/ops/config','PUT',{sms_enabled:true,sms_user:'sandbox',sms_api_key:'test',sms_to:'0712345678',sms_sandbox:true,telegram_enabled:true,telegram_token:'123:fake_test',telegram_chat:'123'});
const conf=await ok('/ops/config');assert.equal(conf.sms_api_key,undefined);assert.equal(conf.sms_secret,undefined);
let sent=0;globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');assert(new URL(url).hostname==='api.sandbox.africastalking.com'||new URL(url).hostname==='api.telegram.org');sent++;return Response.json(String(url).includes('telegram')?{ok:true}:{SMSMessageData:{Recipients:[{statusCode:101}]}});};
await ok('/ops/test-notification','POST',{channel:'telegram'});assert.equal(sent,1);
await denied(429,'/ops/test-notification','POST',{channel:'telegram'});
// Existing payment webhook route must create event without changing unrelated payments.
db.exec("INSERT INTO payments(id,org_id,package_id,router_id,reference,phone,amount,status) VALUES(1,1,1,1,'TEST123','255712345678',2000,'pending')");
const hook={merchant_reference:'TEST123',event:'collection.failed'};
const sig=createHmac('sha256',env.WEBHOOK_SECRET).update(JSON.stringify(hook)).digest('hex');
await ok('/pay/webhook','POST',hook,0,null,{'X-Infinity-Signature':sig});
assert.equal(db.prepare('SELECT status FROM payments WHERE id=1').get().status,'failed');
assert.equal(db.prepare("SELECT COUNT(*) n FROM ops_events WHERE event_key='payment:1'").get().n,1);
await ok('/pay/webhook','POST',hook,0,null,{'X-Infinity-Signature':sig});
assert.equal(db.prepare("SELECT COUNT(*) n FROM ops_events WHERE event_key='payment:1'").get().n,1);
const schedule=async()=>{const ctx={jobs:[],waitUntil(p){this.jobs.push(p);}};await worker.scheduled({},env,ctx);await Promise.allSettled(ctx.jobs);};
await schedule();const n=sent;assert(n>1,'scheduler did not deliver');await schedule();assert.equal(sent,n,'duplicate notification');
assert.equal((await ok('/ops/deliveries')).filter(x=>x.state==='accepted').length>0,true);
console.log('PASS: tenant isolation, auth, device ingest/history, optional speed results, public support, work assignment, guarded inventory, encrypted settings, notification test + deduplication, existing failed-payment webhook.');

// In-app binary speed probe. Real handler, token permissions and exactly-once byte caps.
// No external HTTP calls are made by the native test.
await denied(401,'/ops/browser-speed/start','POST',{},0);
const speedSession=await ok('/ops/browser-speed/start','POST',{});
assert(speedSession.session.includes('.'));
await denied(429,'/ops/browser-speed/start','POST',{});
async function speedCall(route,{method='GET',body,token=speedSession.session}={}){
 const headers={'X-Chopa-Speed-Session':token};
 if(body)headers['Content-Type']='application/octet-stream';
 return worker.fetch(new Request('https://test.invalid/api/ops/browser-speed/'+route,{method,headers,body}),env,{waitUntil(){}});
}
assert.equal((await speedCall('ping?part=0',{token:'invalid'})).status,401);
assert.equal((await speedCall('ping?part=0')).status,200);
assert.equal((await speedCall('ping?part=0')).status,409);
assert.equal((await speedCall('ping?part=9')).status,400);
assert.equal((await speedCall('download?part=0&bytes=1048577')).status,413);
const received=await speedCall('download?part=0&bytes=65536');assert.equal(received.status,200);assert.equal((await received.arrayBuffer()).byteLength,65536);assert(received.headers.get('Cache-Control').includes('no-store'));
const downloadFull=await speedCall('download?part=1&bytes=16777216');assert.equal(downloadFull.status,200);assert.equal((await downloadFull.arrayBuffer()).byteLength,16777216);
assert.equal((await speedCall('download?part=1&bytes=65536')).status,409);
const data=new Uint8Array(65536);data.fill(255);
const upload=await speedCall('upload?part=0&bytes=65536',{method:'POST',body:data});assert.equal(upload.status,200);assert.equal((await upload.json()).bytes,65536);
assert.equal((await speedCall('upload?part=1&bytes=8388609',{method:'POST',body:data})).status,413);
assert.equal((await speedCall('upload?part=1&bytes=65537',{method:'POST',body:data})).status,400);
assert(!(await ok('/ops/overview')).events.some(x=>x.message==='Browser speed test quota'));
console.log('PASS: in-app speed session, authentication, per-minute start quota, signed token, replay protection, binary download/upload sizes, oversize rejection, hidden quota records.');

await denied(401,'/ops/browser-speed/health','GET',undefined,0);
assert.equal((await ok('/ops/browser-speed/health')).ok,true);
const auto=await ok('/ops/browser-speed/start?mode=auto','POST',{});
assert.equal(auto.maxDownloadBytes,262144);
assert.equal(auto.maxUploadBytes,131072);
await denied(429,'/ops/browser-speed/start?mode=auto','POST',{});
assert.equal((await speedCall('download?part=1&bytes=131073',{token:auto.session})).status,413);
assert.equal((await speedCall('upload?part=1&bytes=65537',{method:'POST',body:data,token:auto.session})).status,413);
await denied(401,'/ops/browser-speed/start?mode=office','POST',{});
const office=await ok('/ops/browser-speed/start?mode=office','POST',{},0,token);
assert.equal((await speedCall('ping?part=0',{token:office.session})).status,200);
assert.equal((await speedCall('download?part=1&bytes=131073',{token:office.session})).status,413);
await denied(429,'/ops/browser-speed/start?mode=office','POST',{},0,token);
assert.equal((await ok('/ops/speed-history')).length,1);
assert.equal((await speedCall('download?part=3&bytes=65536',{token:auto.session})).status,400);
assert.equal((await speedCall('ping?part=6',{token:auto.session})).status,400);
// Advance wall clock exactly 10 seconds; both quick sessions and office report must be permitted.
const realNow=Date.now,future=Date.now()+10000;
Date.now=()=>future;
try{
 const later=await ok('/ops/browser-speed/start?mode=auto','POST',{});
 assert.notEqual(later.session,auto.session);
 await ok('/ops/browser-speed/start?mode=office','POST',{},0,token);
 await ok('/ops/agent/speed','POST',{status:'ok',download_mbps:100,upload_mbps:50,ping_ms:20,jitter_ms:2},0,token);
 assert.equal((await ok('/ops/speed-history')).length,2);
 const deviceReport=await ok('/ops/agent/report','POST',{samples:[{id:1,ping_ms:2.5,jitter_ms:.4,loss_pct:0,snmp_state:'ok',sysname:'OLT',uptime:'10 days'}]},0,token);
 assert.equal(deviceReport.accepted,1);
 const recentDevice=await ok('/ops/devices/1/history');assert.equal(recentDevice.at(-1).ping_ms,2.5);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ops_samples WHERE device_id=1').get().n,1,'routine device history should be downsampled');
 await denied(429,'/ops/agent/speed','POST',{status:'failed'},0,token);
}finally{Date.now=realNow;}
assert.equal((await ok('/ops/speed-history','GET',undefined,2)).length,0);
console.log('PASS: live health auth, automatic mode limits, office token isolation and quota, tenant-scoped speed history.');
const messages=[];
const {TopologyLive}=await import('../src/worker.js');
const hub=new TopologyLive({getWebSockets:()=>[{send:m=>messages.push(m)}]});
env.TOPOLOGY_LIVE={idFromName:name=>name,get:name=>{assert.equal(name,'org-1');return {fetch:(url,opts)=>hub.fetch(new Request(url,opts))}}};
await ok('/ops/devices','POST',{name:'Wifi',kind:'ap',host:'192.168.88.20',snmp:false});
const access=db.prepare("SELECT id FROM ops_devices WHERE name='Wifi'").get();
for(const loss_pct of [0,100,0]){
 await ok('/ops/agent/report','POST',{samples:[{id:access.id,loss_pct}]},0,token);
 const snapshot=await ok('/network-map/infrastructure');
 assert(snapshot.devices.every(d=>['ap','router'].includes(d.kind)));
 assert.equal(snapshot.devices.find(d=>d.kind==='ap').status,loss_pct?'offline':'online');
 assert(!snapshot.clients);
}
assert.equal(messages.shift(),'changed');
assert.deepEqual(messages.map(m=>JSON.parse(m).status),['online','offline','online']);
const apHook='/ops/agent/ap-link';
await denied(401,apHook,'POST',{id:access.id,state:'connected'},0);
await denied(404,apHook,'POST',{id:1,state:'connected'},0,token);
await denied(400,apHook,'POST',{id:access.id,state:'other'},0,token);
for(const state of ['disconnected','connected']){
 const r=await ok(apHook,'POST',{id:access.id,state},0,token);
 const msg=JSON.parse(messages.at(-1));
 assert.equal(msg.id,access.id);assert.equal(msg.status,state==='connected'?'online':'offline');assert.equal(msg.status,r.status);
}
assert.equal((await worker.fetch(new Request('https://test.invalid/api/network-map/live',{headers:{Upgrade:'websocket',Origin:'https://untrusted.invalid'}}),env,{})).status,403);
console.log('PASS: organization-scoped push, immediate loss and recovery, isolated roster');

const join={host:'192.168.88.201',name:'AP new',state:'connected'};
await denied(404,apHook,'POST',join,0,token);
env.AP_JOIN_NETWORKS='1@192.168.88.0/24';
await denied(404,apHook,'POST',{...join,host:'192.168.89.1'},0,token);
const joined=await ok(apHook,'POST',join,0,token);
assert.equal((await ok(apHook,'POST',join,0,token)).id,joined.id);
assert.equal((await ok('/network-map/infrastructure')).devices.find(x=>x.id===joined.id&&x.kind==='ap').status,'online');
console.log('PASS: optional AP enrollment on approved LAN, deduplication');
