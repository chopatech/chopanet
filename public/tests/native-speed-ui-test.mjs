// DOM/API simulation for the new on-page speed test. No real internet traffic.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../public/operations.html',import.meta.url),'utf8');
const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
const noop=()=>{};
const nodes=Object.fromEntries(ids.map(id=>[id,{textContent:'',hidden:false,disabled:false,style:{width:'',setProperty:noop},classList:{toggle:noop},parentElement:{setAttribute:noop}}]));
const seen=[],starts=[];
let timer=0,fail=false,now=Date.now(),tick;
const values=new Map([['chopa_token','jwt'],['chopa_live_enabled','0']]);
class FakeDate extends Date{static now(){return now;}}
const context={document:{hidden:false,addEventListener:noop,getElementById:id=>nodes[id],querySelector:()=>({style:{setProperty:noop}})},window:{addEventListener:noop},location:{hash:'#speed'},localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},fetch:async (path,opts)=>{
  if(path==='/api/ops/speed-history')return Response.json([]);
  assert(path.startsWith('/api/ops/browser-speed/'),'external request');
  seen.push(path);if(path.split("?")[0].endsWith("/start"))starts.push(now);if(fail)return Response.json({error:'Test server unavailable'},{status:503});
  const u=new URL('https://test.invalid'+path),name=u.pathname.split('/').pop();
  if(name==='start')return Response.json({session:'signed-token'});
  if(name==='health')return new Promise(()=>{});
  assert.equal(opts.headers['X-Chopa-Speed-Session'],'signed-token');
  if(name==='ping')return Response.json({ok:true});
  const size=+u.searchParams.get('bytes');
  if(name==='download')return new Response(new Uint8Array(size), {headers:{'Content-Type':'application/octet-stream'}});
  assert.equal(opts.body.size,size);
  return Response.json({bytes:size});
},performance,AbortController,AbortSignal,DOMException,crypto,Uint8Array,Blob,Date:FakeDate,setTimeout:(f,ms)=>ms===250?0:setTimeout(f,ms),clearTimeout,setInterval:f=>{tick=f;return 1;},console};
vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('../public/js/native-speed.js',import.meta.url),'utf8'),context);
assert.equal(starts.length,1,'automatic at load despite stored pause and stalled health');
assert.equal(nodes['native-start'].hidden,true);
await new Promise(r=>setImmediate(r));
assert.match(nodes['live-next'].textContent,/sekunde 60$/);
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
for(const id of ['native-down','native-up','native-ping','native-jitter'])assert(Number.isFinite(Number(nodes[id].textContent)));
assert.equal(nodes['native-progress'].style.width,'100%');
assert.equal(seen.filter(p=>p.includes('/download?')).length,5);
assert.equal(seen.filter(p=>p.includes('/upload?')).length,5);
nodes['live-toggle'].onclick();now+=60000;fail=true;await nodes['native-start'].onclick();
assert.equal(nodes['native-down'].textContent,'—');assert.equal(nodes['speed-phase'].textContent,'TEST FAILED');
assert.equal(nodes['native-start'].disabled,true);
console.log('PASS: same-origin Start Test, numeric measurements, progress, finished state and error handling.');

fail=false;assert.equal(nodes['live-interval'].value,'60');
const advance=async ms=>{
  now+=ms;await tick();
  for(let i=0;i<100;i++){
    await new Promise(r=>setImmediate(r));
    if(nodes['native-cancel'].hidden)return;
  }
  throw Error('measurement still running');
};
seen.length=starts.length=0;nodes['live-toggle'].onclick();
await advance(60000);
assert.equal(starts.length,1);
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
assert.equal(seen.filter(x=>x.includes('/download?')).length,5);
assert.equal(seen.filter(x=>x.includes('/upload?')).length,5);
assert.equal(seen.filter(x=>x.includes('/ping?')).length,6);
assert(!seen.some(x=>x.includes('mode=auto')));
for(let seconds=59;seconds>=1;seconds--){
  await advance(1000);
  assert.equal(nodes['live-next'].textContent,'Full Test ijayo baada ya sekunde '+seconds);
  assert.equal(starts.length,1);
}
await advance(1000);assert.equal(starts.length,2);
assert.equal(starts[1]-starts[0],60000);
nodes['live-toggle'].onclick();await advance(60000);assert.equal(starts.length,2);
context.document.hidden=true;nodes['live-toggle'].onclick();await advance(1000);assert.equal(starts.length,2);
context.document.hidden=false;await advance(1000);assert.equal(starts.length,3);
console.log('PASS: automatic full tests every 60 seconds, pause and hidden-page protection.');
