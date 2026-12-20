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
 '/rest/ip/dhcp-server/lease':[{status:'bound',address:'192.168.88.10','mac-address':'aa:11:22:33:44:55'},{status:'bound',address:'192.168.88.12','mac-address':'AA:11:22:33:44:77'},{status:'waiting',address:'192.168.88.13','mac-address':'AA:11:22:33:44:88'}]};
let broken=false;
globalThis.fetch=async(url,opts)=>{const u=new URL(url);assert.equal(u.hostname,'router.test');assert.equal(opts.method,'GET');if(broken&&u.pathname.includes('/ppp/'))return new Response('unavailable',{status:500});return Response.json(mocks[u.pathname]||[]);};
await denied(401,'/network-map','GET',undefined,0);
await denied(403,'/network-map','GET',undefined,3);
await denied(404,'/network-map?router=2');
await denied(400,'/network-map/config','PUT',{browser_key:'invalid',map_id:'id'});
await denied(400,'/network-map/config','PUT',{browser_key:'AIzaABCDEFGHIJK0123456789',map_id:''});
await denied(403,'/network-map/config','PUT',{browser_key:'',map_id:''},4);
await ok('/network-map/config','PUT',{browser_key:'AIzaABCDEFGHIJK0123456789',map_id:'test_map_id'});
await denied(400,'/network-map/location','PUT',{entity_type:'device',entity_id:7,lat:-100,lng:39,site_name:'AP'});
await denied(404,'/network-map/location','PUT',{entity_type:'device',entity_id:9,lat:-6.8,lng:39,site_name:'AP'});
await ok('/network-map/location','PUT',{entity_type:'device',entity_id:7,lat:-6.8,lng:39,site_name:'Site A',coverage_m:150});
await ok('/network-map/location','PUT',{entity_type:'router',entity_id:1,lat:-6.81,lng:39.05,site_name:'Core'});
let d=await ok('/network-map');assert.equal(d.devices.length,3);assert.equal(d.clients.length,3);assert.equal(d.clients.filter(c=>c.activity==='active').length,2);assert.equal(d.clients.filter(c=>c.activity==='lease').length,1);assert.equal(d.config.map_id,'test_map_id');assert.equal(d.partial,false);
const raw=JSON.stringify(d);for(const v of ['SECRET-VOUCHER','SECRET-PPP','AA:11:22:33:44:55','192.168.88.10','VPN-ADMIN','Private AP','Private router'])assert(!raw.includes(v),v);
const c=d.clients.find(c=>c.kind==='hotspot');assert.match(c.client_key,/^[a-f0-9]{64}$/);
const body={router_id:1,client_key:c.client_key,device_id:7,confirm:true};
await denied(403,'/network-map/assign','PUT',body,4);
await denied(404,'/network-map/assign','PUT',{...body,device_id:9});
await denied(409,'/network-map/assign','PUT',{...body,device_id:8});
await denied(400,'/network-map/assign','PUT',{...body,confirm:false});
await denied(409,'/network-map/assign','PUT',{...body,client_key:'0'.repeat(64)});
await ok('/network-map/assign','PUT',body);
d=await ok('/network-map?router=1');assert.equal(d.devices.find(v=>v.type==='device'&&v.id===7).active_clients,1);assert.equal(d.clients.find(v=>v.client_key===c.client_key).assigned_site.name,'AP 1');
assert.equal((await ok('/network-map','GET',undefined,4)).can_edit,false);
broken=true;d=await ok('/network-map');assert.equal(d.partial,true);assert.equal(d.errors[0].service,'pppoe');
await ok('/network-map/location','PUT',{entity_type:'device',entity_id:7,remove:true});d=await ok('/network-map');assert.equal(d.clients.find(v=>v.client_key===c.client_key).assigned_site.mapped,false);
await ok('/network-map/assign','PUT',{...body,device_id:null});
assert.equal((await ok('/network-map')).clients.find(v=>v.client_key===c.client_key).assigned_site,null);
console.log('Network map tests passed: permissions, tenant isolation, coordinates, masked client data, dedup, PPPoE-only, failure and assignments.');
