// Run real NOC and shared native speed UI scripts against a simulated DOM and network.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('public/noc.html');
const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);
const noop=()=>{};
const styles={};
const nodes=Object.fromEntries(ids.map(id=>[id,{textContent:'',hidden:false,disabled:false,value:'',style:{width:'',setProperty:(k,v)=>{(styles[id]??={})[k]=v}},classList:{toggle:noop},parentElement:{setAttribute:noop},setAttribute:noop,addEventListener:noop,replaceChildren:noop,getContext:()=>({}),clientWidth:0,clientHeight:0}]));
let now=Date.now(),elapsed=0,rx=0,tx=0,starts=0,fail=false,held=false;
const timers=[],events={};
const payload=Buffer.from(JSON.stringify({id:101,tv:0,exp:Math.floor(now/1000)+86400})).toString('base64url');
const values=new Map([['chopa_token','mock.'+payload+'.sig'],['chopa_noc_wan',JSON.stringify(['1','ether1'])]]);
class FakeDate extends Date{static now(){return now;}}
const writes=[];
let requestedLocks=0;
const context={
 document:{body:{dataset:{speedView:'noc'},classList:{toggle:noop}},hidden:false,getElementById:id=>nodes[id],querySelector:()=>({style:{setProperty:noop}}),querySelectorAll:()=>[],addEventListener:(n,f)=>{(events[n]??=[]).push(f)}},
 window:{addEventListener:(n,f)=>{(events[n]??=[]).push(f)},devicePixelRatio:1},location:{hash:'#overview',replace:noop},localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>{values.set(k,v);writes.push(k)},removeItem:k=>values.delete(k)},
 navigator:{locks:{request:async(name,opts,fn)=>{requestedLocks++;assert.equal(name,'chopanet-speed:101:0');assert(opts.ifAvailable);if(held)return fn(null);held=true;try{return await fn({name})}finally{held=false}}}},
 fetch:async(path,opts)=>{
  if(path==='/api/noc/summary')return Response.json({generatedAt:new Date(now).toISOString(),devices:[{id:1,name:'ChopaNet',status:'online',resources:{board:'Test',cpuLoad:4},hotspot:[],pppoe:[],interfaces:[{name:'ether1',running:true,rx,tx}],errors:[]}],activeUsers:0,hotspotUsers:0,pppoeUsers:0});
  if(path==='/api/notifications')return Response.json([]);
  if(path==='/api/ops/overview')return Response.json({devices:[],events:[],officeSpeed:{status:'ok',measured_at:now,download_mbps:50,upload_mbps:25}});
  assert(path.startsWith('/api/ops/browser-speed/'),'unexpected API '+path);
  if(fail)return new Response(JSON.stringify({error:'Offline'}),{status:503});
  const url=new URL('https://test.invalid'+path),name=url.pathname.split('/').pop();
  if(name==='health')return Response.json({ok:true});
  if(name==='start'){starts++;assert(!url.searchParams.has('mode'));return Response.json({session:'signed-token'})}
  assert.equal(opts.headers['X-Chopa-Speed-Session'],'signed-token');
  if(name==='ping')return Response.json({ok:true});
  const size=Number(url.searchParams.get('bytes'));
  if(name==='download'){assert(size>=262144&&size<=16*1024*1024);return new Response(new Uint8Array(size));}
  assert(size>=262144&&size<=8*1024*1024);assert.equal(opts.body.size,size);return Response.json({bytes:size});
 },
 Date:FakeDate,Intl,performance:{now:()=>{elapsed+=80;return elapsed}},crypto,Uint8Array,Blob,AbortController,AbortSignal,DOMException,Option:class{},atob,
 setTimeout:(f,ms)=>ms===250||ms===0?0:ms<=1000?setImmediate(()=>{elapsed+=ms;f()}):setTimeout(f,ms),clearTimeout,setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length},console
};
vm.createContext(context);
vm.runInContext(read('public/js/noc.js'),context);
vm.runInContext(read('public/js/native-speed.js'),context);
const speedTick=timers.at(-1).fn, summaryTick=timers.find(x=>x.ms===5000).fn;
async function settle(){for(let i=0;i<100;i++){await new Promise(r=>setImmediate(r));if(!held)return;}throw Error('test did not settle');}
await settle();
assert.equal(starts,1,'starts without a click or an interval');assert.equal(requestedLocks,1);
assert.equal(nodes['speed-phase'].textContent,'TEST COMPLETE');
assert(Number(nodes['native-down'].textContent)>0);assert(Number(nodes['native-up'].textContent)>0);assert.equal(nodes['meter-unit'].textContent,'Mbps');
const sample=JSON.parse(values.get('chopa-speed-last-v2:101:0'));assert.equal(sample.mode,'auto');
assert.equal(nodes['meter-speed'].textContent,sample.download_mbps.toFixed(1));
const rates=[0,10,25,50,100,200,300,500,1000];
const r=Math.min(1000,sample.download_mbps),i=rates.findIndex(v=>v>=r);
const expectedArc=i<=0?0:(i-1+(r-rates[i-1])/(rates[i]-rates[i-1]))*260/8;
assert(Math.abs(parseFloat(styles['speed-dial']['--speed-arc'])-expectedArc)<1e-8);
assert(Math.abs(parseFloat(styles['speed-dial']['--needle-angle'])-(expectedArc-130))<1e-8);
assert.equal(styles['speed-dial']['--needle-opacity'],'1');
assert.equal(nodes['availability'].textContent,'100%');assert(nodes['office-speed-noc'].textContent.includes('50'));
const originalDown=nodes['native-down'].textContent;now+=5000;rx=625000;tx=312500;summaryTick();await settle();
assert.equal(nodes.down.textContent,'1');assert.equal(nodes.up.textContent,'0.5');
assert.equal(nodes['native-down'].textContent,originalDown,'WAN counters must not overwrite speed tests');
await speedTick();await settle();assert.equal(starts,1);
assert.match(nodes['live-next'].textContent,/sekunde 55$/);now+=54000;await speedTick();await settle();assert.equal(starts,1);
assert.equal(nodes['native-down'].textContent,originalDown);
assert.match(nodes['live-next'].textContent,/sekunde 1$/);now+=1000;await speedTick();await settle();assert.equal(starts,2);
nodes['live-toggle'].onclick();await settle();now+=60000;await speedTick();assert.equal(starts,2);
assert.equal(nodes['live-state'].textContent,'PAUSED');
context.document.hidden=true;nodes['live-toggle'].onclick();await speedTick();assert.equal(starts,2);
context.document.hidden=false;await speedTick();await settle();assert.equal(starts,3);
now+=80000;fail=true;await speedTick();await settle();
assert.equal(nodes['native-down'].textContent,'—');
assert.equal(nodes['native-up'].textContent,'—');
assert.equal(nodes['speed-phase'].textContent,'TEST FAILED');
assert.equal(styles['speed-dial']['--speed-arc'],'0deg');
assert.equal(styles['speed-dial']['--needle-opacity'],'.22');
await speedTick();assert.equal(nodes['live-state'].textContent,'NO RESPONSE');
assert.equal(starts,3);
// Fresh completed sample shared from the Speed Test tab updates NOC dial immediately.
// Check exact tick alignment at 300 Mbps and honest numeric readout above scale max.
for(const [rate,arc] of [[300,195],[1300,260]]){
  now+=1000;values.set('chopa-speed-last-v2:101:0',JSON.stringify({...sample,at:now,download_mbps:rate}));
  for(const handler of events.storage||[])handler({key:'chopa-speed-last-v2:101:0'});
  assert.equal(nodes['meter-speed'].textContent,rate.toFixed(1));
  assert.equal(styles['speed-dial']['--speed-arc'],arc+'deg');
}
console.log('PASS: NOC uses automatic full speed tests every minute, real bounded uploads/downloads, distinct WAN metrics, router availability, office data, pause, hidden-page protection, and account-scoped cross-tab cache.');
