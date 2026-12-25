import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('public/operations.html'),nodes={};
const noop=()=>{};
for(const m of html.matchAll(/id="([^"]+)"/g)){
 const elements=new Proxy({}, {get:(o,k)=>o[k]??(o[k]={value:'',checked:false})});
 nodes[m[1]]={hidden:false,innerHTML:'',textContent:'',elements,scrollIntoView:noop,classList:{toggle:noop}};
}
const sections=['overview','monitor','speed','support','technicians','inventory','alerts'];
let timer,loadCount=0,deliveryCount=0;
const location={hash:'#overview'},calls=[];
const context={
 document:{hidden:false,getElementById:id=>nodes[id],querySelectorAll:s=>s==='.tab'?sections.map(id=>Object.assign(nodes[id],{id})):[],addEventListener:noop},
 window:{addEventListener:noop},location,localStorage:{getItem:()=> 'token'},
 Api:{get:async path=>{calls.push(path);if(path==='/auth/me')return {user:{role:'owner'}};if(path==='/ops/overview'){loadCount++;return {config:{},devices:[],tickets:{open:0},stock:{total:loadCount,low:0},events:[]};}if(path==='/ops/config')return {sms_user:'server-value'};if(path==='/ops/deliveries')return [{channel:'SMS',message:'delivery '+(++deliveryCount),state:'accepted'}];throw Error(path);}},
 setInterval:(fn,ms)=>{assert.equal(ms,5000);timer=fn;return 1;},Date,console
};
vm.createContext(context);vm.runInContext(read('public/js/operations.js'),context);
const settle=async()=>{for(let i=0;i<20;i++){await new Promise(r=>setImmediate(r));if(!vm.runInContext('loading',context))return;}throw Error('load never settled');};
await settle();assert.equal(loadCount,1);assert(nodes.summary.innerHTML.includes('Stock items'));
timer();await settle();assert.equal(loadCount,2);
context.document.hidden=true;timer();await settle();assert.equal(loadCount,2);context.document.hidden=false;
location.hash='#alerts';vm.runInContext('nav()',context);await settle();
assert.equal(nodes['alerts-form'].elements.sms_user.value,'server-value');
nodes['alerts-form'].elements.sms_user.value='unsaved-edit';timer();await settle();
assert.equal(nodes['alerts-form'].elements.sms_user.value,'unsaved-edit');assert(nodes['delivery-list'].innerHTML.includes('delivery 2'));
const noc=read('public/js/noc.js'),dashboard=read('public/dashboard.html');
assert(noc.includes('if(!document.hidden)refresh();},5000)'));
assert(dashboard.includes('setInterval(load, 5000)')&&dashboard.includes('setInterval(loadN, 5000)')&&dashboard.includes('render(true)'));
for(const match of dashboard.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
console.log('PASS: 5-second operations refresh, hidden-page pause, unsaved alert settings preserved, NOC and dashboard refresh wiring and syntax.');
