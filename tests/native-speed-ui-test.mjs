// DOM/API simulation for the new on-page speed test. No real internet traffic.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../public/operations.html',import.meta.url),'utf8');
const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
const noop=()=>{};
const nodes=Object.fromEntries(ids.map(id=>[id,{textContent:'',hidden:false,disabled:false,style:{width:'',setProperty:noop},classList:{toggle:noop},parentElement:{setAttribute:noop}}]));
const seen=[];
let timer=0,fail=false,now=Date.now(),tick;
const values=new Map([['chopa_token','jwt']]);
class FakeDate extends Date{static now(){return now;}}
const context={document:{hidden:false,addEventListener:noop,getElementById:id=>nodes[id],querySelector:()=>({style:{setProperty:noop}})},window:{addEventListener:noop},location:{hash:'#speed'},localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},fetch:async (path,opts)=>{
  if(path==='/api/ops/speed-history')return Response.json([]);
  assert(path.startsWith('/api/ops/browser-speed/'),'external request');
  seen.push(path);if(fail)return Response.json({error:'Test server unavailable'},{status:503});
  const u=new URL('https://test.invalid'+path),name=u.pathname.split('/').pop();
  if(name==='start')return Response.json({session:'signed-token'});
  if(name==='health')return Response.json({ok:true});
  assert.equal(opts.headers['X-Chopa-Speed-Session'],'signed-token');
  if(name==='ping')return Response.json({ok:true});
  const size=+u.searchParams.get('bytes');
  if(name==='download')return new Response(new Uint8Array(size), {headers:{'Content-Type':'application/octet-stream'}});
  assert.equal(opts.body.size,size);
  return Response.json({bytes:size});
},performance:{now:()=>{timer+=80;return timer;}},AbortController,AbortSignal,DOMException,crypto,Uint8Array,Blob,Date:FakeDate,setTimeout:(f,ms)=>ms===250?0:setTimeout(f,ms),clearTimeout,setInterval:f=>{tick=f;return 1;},console};
vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('../public/js/native-speed.js',import.meta.url),'utf8'),context);
await nodes['native-start'].onclick();
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
for(const id of ['native-down','native-up','native-ping','native-jitter'])assert(Number.isFinite(Number(nodes[id].textContent)));
assert.equal(nodes['native-progress'].style.width,'100%');
assert.equal(seen.filter(p=>p.includes('/download?')).length,5);
assert.equal(seen.filter(p=>p.includes('/upload?')).length,5);
fail=true;await nodes['native-start'].onclick();
assert.equal(nodes['native-down'].textContent,'—');assert.equal(nodes['speed-phase'].textContent,'TEST FAILED');
assert.equal(nodes['native-start'].disabled,false);
console.log('PASS: same-origin Start Test, numeric measurements, progress, finished state and error handling.');

// Automatic periodic test, real auto byte limits, health polling, pause and hidden-page protection.
fail=false;assert.equal(nodes['live-interval'].value,'5');now+=4000;await tick();assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,0);now+=1000;await tick();
for(let i=0;i<100&&nodes['native-start'].disabled;i++)await new Promise(r=>setTimeout(r,10));
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,1);
assert.equal(nodes['live-connection'].textContent,'Online');
assert.equal(nodes['live-count'].textContent,'2 samples');
const recent=seen.slice(seen.lastIndexOf('/api/ops/browser-speed/start?mode=auto'));
for(const p of recent.filter(p=>p.includes('/download?')||p.includes('/upload?')))assert(+new URL('https://test.invalid'+p).searchParams.get('bytes')<=(p.includes('/download?')?131072:65536));
assert.equal(recent.filter(p=>p.includes('/download?')).length,1);
assert.equal(recent.filter(p=>p.includes('/upload?')).length,1);
assert.equal(recent.filter(p=>p.includes('/ping?')).length,1);
// Second auto sample starts at the 5-second boundary, not 15 minutes later.
now+=4000;await tick();assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,1);
now+=1000;await tick();
for(let i=0;i<100&&nodes['native-start'].disabled;i++)await new Promise(r=>setTimeout(r,10));
assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,2);
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
nodes['live-toggle'].onclick();await new Promise(r=>setTimeout(r,10));now+=6000;await tick();assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,2);
context.document.hidden=true;nodes['live-toggle'].onclick();await tick();assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,2);
context.document.hidden=false;await tick();
for(let i=0;i<100&&nodes['native-start'].disabled;i++)await new Promise(r=>setTimeout(r,10));
assert.equal(seen.filter(p=>p.includes('start?mode=auto')).length,3);
console.log('PASS: automatic re-test, lightweight periodic health, capped auto transfers, pause, resume and hidden-page suspension.');
