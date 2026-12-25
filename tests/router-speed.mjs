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
const path='/ops/router-speed';
await denied(503,path);
env.APP_URL="https://chopanet.test";
await denied(503,path,'GET',undefined,2);
await denied(403,path,'POST',{},3);
const iv=crypto.getRandomValues(new Uint8Array(12));
const k=await crypto.subtle.importKey('raw',Buffer.from(env.ENC_KEY,'hex'),'AES-GCM',false,['encrypt']);
const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,Buffer.from('test'));
db.prepare('UPDATE routers SET password_enc=?').run(Buffer.from(iv).toString('base64')+'.'+Buffer.from(cipher).toString('base64'));
let format='normal';
globalThis.FixedLengthStream=class extends TransformStream {
 constructor(n){let count=0;super({transform(chunk,c){count+=chunk.length;c.enqueue(chunk)},flush(){assert.equal(count,n)}});}
};
let online=true,broken=false,tests=0;
globalThis.fetch=async(url,opt)=>{
 assert(url.startsWith('https://router.test:443/rest/'));
 if(!online)throw Error('network');
 if(url.endsWith('/resource'))return Response.json({uptime:'33s'});
 if(url.endsWith('/ping'))return Response.json([{time:'4ms'},{time:'6ms'}]);
 assert(url.endsWith('/tool/fetch'));
 const b=JSON.parse(opt.body);
 assert.equal(b.output,'none');
 assert(b.url.startsWith('https://chopanet.test/api/ops/router-probe/'));
 if(format==='permission')return Response.json({detail:'not enough permissions '+b.url},{status:403});
 if(format==='missing')return Response.json([{status:'finished'}]);
 const probe=()=>worker.fetch(new Request(b.url),env,{});
 const res=await probe();
 assert.equal(res.status,200);
 assert.equal((await probe()).status,404);
 let bytes=0;
 for await(const data of res.body)bytes+=data.length;
 assert(bytes<=48*1048576);
 tests++;
 clock+=bytes/1048576*500;
 if(format==='units')return Response.json({status:'finished',downloaded:bytes===1048576?'1.0 MiB':bytes/1024+' KiB'});
 if(format==='empty')return Response.json([{status:'finished'}]);
 return Response.json([{status:'finished',downloaded:String(bytes/1024-(broken?1:0))}]);
};
let clock=Date.now();Date.now=()=>clock;
assert.equal((await ok(path)).status,'ready');
const x=await ok(path,'POST',{url:'ignored'});
assert.deepEqual([x.down,x.size,x.ping,x.jitter],[16.777216,7,5,2]);
await ok(path,'POST',{});assert.equal(tests,2);
online=false;await denied(503,path);
online=true;assert.equal((await ok(path)).down,null);
db.exec('DELETE FROM ops_events');broken=true;
assert.match((await ok(path,'POST',{})).reason,/^SIZE/);
broken=false;
for(const [mode,code] of [['permission','AUTH'],['missing','ROUTE'],['empty','COUNT'],['units','ok']]){
 format=mode;clock+=61000;
 const v=await ok(path,'POST',{});
 if(code==='ok')assert.equal(v.down,16.777216);
 else {assert(v.reason.startsWith(code));assert(!v.reason.includes('https://') && !/[a-f0-9]{48}/i.test(v.reason));assert.equal(v.down,undefined);}
}
assert.equal(db.prepare("SELECT count(*) n FROM ops_events WHERE event_key LIKE 'browser-speed:probe:%'").get().n,0);
const setup=path+'-config', choice={id:1,endpoint:'router.test:443'};
await denied(403,setup,'PUT',choice,3);
await denied(400,setup,'PUT',choice,2);
await denied(400,setup,'PUT',{...choice,endpoint:'wrong'});
await ok(setup,'PUT',choice);
db.exec("UPDATE routers SET host='changed.test'");
await denied(503,path);
console.log('PASS router download, byte count, one-use probes, isolation, lock, partial and offline');
