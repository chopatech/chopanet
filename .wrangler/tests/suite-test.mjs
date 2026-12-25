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
db.exec(readFileSync(new URL('../migration-management-suite.sql',import.meta.url),'utf8'));
await denied(401,'/suite/profile','GET',undefined,0);
await denied(403,'/suite/router/1/dhcp','GET',undefined,3);
await denied(404,'/suite/router/1/dhcp','GET',undefined,2);
await ok('/suite/phone','PUT',{phone:'0712345678'});
assert.equal((await ok('/suite/profile')).phone,'255712345678');
await ok('/settings','PUT',{brand:'Test WiFi',template:'tiles',color:'#087b70',secondary:'#ffeeaa',background:'#eeeeee',headline:'Hello',font:'serif',gateway_enabled:false,manual_info:true,pay_number:'0712345678'});
await ok('/suite/site-brand','PUT',{router_id:1,brand:'Site WiFi'});
const portal=await ok('/pay/packages/1','GET',undefined,0);
assert.equal(portal.brand,'Site WiFi');assert.equal(portal.template,'tiles');assert.equal(portal.gateway_enabled,false);assert.equal(portal.pay_number,'0712345678');
await denied(409,'/pay/checkout','POST',{phone:'0712345678',router_id:1,package_id:1},0);
await denied(400,'/settings','PUT',{logo:'data:image/svg+xml;base64,abc'});
await denied(404,'/suite/site-brand','PUT',{router_id:1,brand:'Other'},2);
const reg=await ok('/auth/register','POST',{business:'Alias business',name:'Alias Owner',email:'alias@example.com',password:'test-password123'},0);
await ok('/suite/username','PUT',{username:'alias-owner',password:'test-password123'},0,reg.token);
const login=await ok('/auth/login','POST',{username:'alias-owner',password:'test-password123'},0);assert.equal(login.user.email,'alias@example.com');
await denied(403,'/suite/username','PUT',{username:'wrong-alias',password:'wrong'},0,reg.token);
await ok('/suite/router/1/settings','PUT',{name:'Router test',host:'router.test',port:443,username:'reader',password:'test-password'});
// Emulate the older Worker runtime that rejects redirect:'error'.
let testCalls=0;
globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');assert.equal(new URL(url).hostname,'router.test');testCalls++;return Response.json({'board-name':'TEST',version:'7.20',uptime:'1h'})};
assert.equal((await ok('/routers/1/test','POST',{})).ok,true);
assert.equal(testCalls,1);
assert.equal(db.prepare('SELECT status FROM routers WHERE id=1').get().status,'online');
globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');assert.equal(new URL(url).hostname,'router.test');testCalls++;return new Response(null,{status:302,headers:{Location:'https://other.example/rest/system/resource'}})};
let [redirectStatus,redirectResult]=await call('/routers/1/test','POST',{});
assert.equal(redirectStatus,502);
assert.match(redirectResult.error,/redirect.*not followed/i);
assert.equal(testCalls,2,'redirect must not be followed');
assert.equal(db.prepare('SELECT status FROM routers WHERE id=1').get().status,'offline');
globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');return new Response('<html>login</html>',{headers:{'Content-Type':'text/html'}})};
let [htmlStatus,htmlResult]=await call('/routers/1/test','POST',{});
assert.equal(htmlStatus,502);assert.match(htmlResult.error,/REST JSON/);
console.log('PASS: old Cloudflare redirect compatibility, safe redirect rejection, and non-REST login page detection');
let mocked=[];
globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');let u=new URL(url);mocked.push([u.pathname,opts.method]);assert.equal(u.hostname,'router.test');if(opts.method==='DELETE')return new Response(null,{status:204});assert(u.searchParams.has('.proplist'));if(u.pathname.endsWith('/system/resource'))return Response.json({'cpu-load':'5','board-name':'TEST',password:'not-returned'});if(u.pathname.endsWith('/ip/hotspot/active'))return Response.json([{'.id':'*A',user:'test-user',address:'192.0.2.2',password:'not-returned'}]);if(u.pathname.endsWith('/ip/dhcp-server/lease'))return Response.json([{address:'192.0.2.2','host-name':'test-device',status:'bound'}]);return Response.json([])};
const dash=await ok('/suite/router/1/dashboard');assert.equal(dash.tables.resource[0]['cpu-load'],'5');assert.equal(dash.tables.resource[0].password,undefined);
assert.equal((await ok('/suite/router/1/dhcp')).tables.dhcp[0]['host-name'],'test-device');
assert.equal((await ok('/suite/sessions')).rows[0].username,'test-user');
await denied(400,'/suite/router/1/disconnect','POST',{kind:'hotspot',id:'*A',username:'test-user'});
await ok('/suite/router/1/disconnect','POST',{kind:'hotspot',id:'*A',username:'test-user',confirm:true});assert(mocked.some(x=>x[1]==='DELETE'));
const {token}=await ok('/suite/radius-token','POST',{});
const now=Date.now(),sample={router_id:1,session_id:'abc',username:'test-user',ip:'192.0.2.2',started_at:now-1000,updated_at:now,status:'interim',input_bytes:100,output_bytes:200};
await ok('/suite/radius-ingest','POST',{samples:[sample]},0,token);
let rad=await ok('/suite/radius');assert.equal(rad.stats.online,1);assert.equal(rad.stats.total_bytes,300);
await ok('/suite/radius-ingest','POST',{samples:[{...sample,status:'stop',updated_at:now+50,input_bytes:200}]},0,token);
await ok('/suite/radius-ingest','POST',{samples:[sample]},0,token);
rad=await ok('/suite/radius');assert.equal(rad.stats.online,0);assert.equal(rad.stats.total_bytes,400);
assert.equal((await ok('/suite/radius','GET',undefined,2)).rows.length,0);
await denied(400,'/suite/radius-ingest','POST',{samples:[{...sample,router_id:200}]},0,token);
await denied(401,'/suite/radius-ingest','POST',{samples:[sample]},0,'00'.repeat(32));
await ok('/ops/config','PUT',{sms_enabled:true,sms_user:'sandbox',sms_api_key:'test',sms_to:'0712345678',sms_sandbox:true});
await ok('/suite/contacts','POST',{contacts:[{phone:'0712345678',name:'Test contact',consent:true}]});
await ok('/suite/template','POST',{name:'Test',message:'Hello'});
let hits=0;globalThis.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');assert.equal(new URL(url).hostname,'api.sandbox.africastalking.com');hits++;return Response.json({SMSMessageData:{Recipients:[{statusCode:101}]}})};
await denied(400,'/suite/sms-send','POST',{phones:['0711111111'],message:'Hello',confirm:true,request_id:'request-test-1'});
let msg={phones:['0712345678'],message:'Hello',confirm:true,request_id:'request-test-2'};
assert.equal((await ok('/suite/sms-send','POST',msg)).results[0].state,'accepted');
assert.equal((await ok('/suite/sms-send','POST',msg)).results[0].state,'duplicate');assert.equal(hits,1);
assert.equal((await ok('/suite/sms')).contacts.length,1);assert.equal((await ok('/suite/sms','GET',undefined,2)).contacts.length,0);
db.exec("INSERT INTO payments(org_id,package_id,router_id,reference,phone,amount,status) VALUES(1,1,1,'PAID123','255712345678',2000,'paid')");
assert.equal((await ok('/suite/receipts'))[0].amount,2000);assert.equal((await ok('/suite/receipts','GET',undefined,2)).length,0);
console.log('PASS: management routes, tenant/role isolation, username, portal publishing, gateway off, router config/read/disconnect, RADIUS ingest/dedup, SMS consent/dedup, receipt export');
