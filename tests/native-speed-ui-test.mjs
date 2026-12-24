import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../public/'+p,import.meta.url),'utf8');
export async function check(page){
 const noop=()=>{}, nodes={};
 for(const [,id] of read(page+'.html').matchAll(/id="([^"]+)"/g)){
  nodes[id]={style:{setProperty:noop},classList:{toggle:noop},setAttribute:noop,parentElement:{setAttribute:noop},children:[],prepend:noop};
 }
 let tick, now=Date.now(),fail=false;
 const requests=[];
 class Clock extends Date{static now(){return now;}}
 const context={Date:Clock,AbortSignal,location:{hash:'#speed'},localStorage:{getItem:()=>''},window:{addEventListener:noop},
 document:{body:{dataset:{speedView:page}},getElementById:id=>nodes[id],createElement:()=>({}),querySelector:()=>nodes['native-progress'],addEventListener:noop},
 setInterval:f=>tick=f,fetch:async (path,{method})=>{
   requests.push([path,method]);
   return fail?Response.json({error:'Offline'},{status:503}):Response.json({router:'Ofisi',status:'ok',measured:now,down:301,up:90,ping:7,jitter:1});
 }};
 vm.runInNewContext(read('js/router-only-v16.js'),context);
 await new Promise(r=>setImmediate(r));
 assert.equal(nodes['native-down'].textContent,'301.0');
 await nodes['native-start'].onclick();
 assert.equal(nodes['native-up'].textContent,'90.0');
 fail=true;now+=11000;await tick();
 for(const id of ['native-down','native-up','meter-speed','native-ping'])assert.equal(nodes[id].textContent,'—');
 assert.deepEqual(requests,['GET','POST','GET'].map(m=>['/api/ops/router-speed',m]));
 console.log('PASS '+page+' router results, no browser test and offline clearing');
}
await check('operations');
