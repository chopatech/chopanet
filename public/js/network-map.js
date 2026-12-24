'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const defs=`<defs>
<linearGradient id="metal"><stop stop-color="#37728b"/><stop offset=".35" stop-color="#90c4d2"/><stop offset=".82" stop-color="#528fa8"/><stop offset="1" stop-color="#24546e"/></linearGradient>
<linearGradient id="lid" x2=".7" y2="1"><stop stop-color="#d5f4fa"/><stop offset="1" stop-color="#69aabe"/></linearGradient>
<linearGradient id="screen" x2="0" y2="1"><stop stop-color="#f0ffff"/><stop offset="1" stop-color="#a2d9ea"/></linearGradient>
</defs>`;
const symbols={
 router:`<g stroke="#87d8ff" stroke-linejoin="round"><path d="M-19 0V-15M19 0V-15" stroke-width="3"/><path d="M-22 1l6-7h32l6 7" fill="#3476a2"/><rect x="-22" y="1" width="44" height="13" rx="3" fill="#19496d"/><path d="M-16 8h15" stroke="#9ceaff" stroke-width="4" stroke-dasharray="3 2"/><circle cx="14" cy="8" r="2" fill="#72edbf"/><path d="M-9-11h18m-4-4 4 4-4 4M-5-15l-4 4 4 4" stroke-width="1.8" fill="none"/></g>`,
 ap:`<g class="ap-icon" stroke-linecap="round">
 <rect x="-19" y="2" width="38" height="18" rx="7" fill="#52ada6" stroke="#91e8d8"/>
 <rect x="-19" y="0" width="38" height="17" rx="7" fill="#e0fff9" stroke="#a6f5e5"/>
 <text x="0" y="13" fill="#074e51" font-weight="bold" font-size="12" stroke="none">AP</text>
 <path d="M-15-14Q0-27 15-14M-10-9Q0-18 10-9M-5-5Q0-9 5-5" stroke="#63f6cf" stroke-width="2.8" fill="none"/></g>`};
const dotColor=s=>s==='online'?'#50dba1':s==='offline'?'#ff7379':'#96a5b3';
function diagram(connected,unlinked){
 const items=[],wires=[],notes=[];
 const dx=182,dy=108;
 let base=0;
 function place(node,x,y){
   node.x=x;node.y=y;items.push(node);
 }
 function stack(parent,children,dir,y){
   for(const child of children){
     place(child,parent.x+dir*dx,y+child.height/2);
     if(!child.more)wires.push([parent,child]);
     stack(child,child.kids,dir,y);
     y+=child.height;
   }
 }
 function group(root){
   const sides=[[],[]],sum=[0,0];
   for(const n of root.kids){
     const side=sum[0]<=sum[1]?0:1;
     sides[side].push(n);sum[side]+=n.height;
   }
   const height=Math.max(dy,...sum);
   place(root,0,base+height/2);
   sides.forEach((a,i)=>stack(root,a,i?-1:1,root.y-sum[i]/2));
   base+=height+20;
 }
 connected.forEach(group);
 if(unlinked.length){
   notes.push(base+16);base+=34;
   unlinked.filter(n=>n.kids.length).forEach(group);
   const rest=unlinked.filter(n=>!n.kids.length),cols=Math.min(5,Math.ceil(Math.sqrt(rest.length*1.25)));
   rest.forEach((n,i)=>place(n,(i%cols-(Math.min(cols,rest.length)-1)/2)*dx,base+dy*(.5+Math.floor(i/cols))));
   if(cols)base+=Math.ceil(rest.length/cols)*dy;
 }
 if(!items.length)return 'Hakuna vifaa vinavyolingana na chaguo lako.';
 let left=0,right=0;
 for(const n of items){left=Math.min(left,n.x);right=Math.max(right,n.x);}
 const width=Math.max(notes.length?345:170,right-left+170),height=base+14;
 const dot=(x,y,status)=>`<circle cx="${x}" cy="${y}" r="4.6" fill="${dotColor(status)}" stroke="#0b1618" stroke-width="1.1"/>`;
 const edges=wires.map(([a,b])=>{
   const dir=Math.sign(b.x-a.x),offset=Math.max(-10,Math.min(10,(b.y-a.y)/9));
   const ax=a.x+dir*31,ay=a.y+offset,bx=b.x-dir*31,by=b.y-offset;
   const x=bx-ax,y=by-ay;
   a.linked=b.linked=true;
   const backbone=b.kind==='router';
   const step=backbone?`l${x*.43} ${y*.43} l${x*.06} ${y*.06-7} l${x*.03} ${y*.03+14} l${x*.06} ${y*.06-7} `:'';
   
   return `<path d="M${ax} ${ay} ${step}L${bx} ${by}" fill="none" stroke="${a.state==='offline'||b.state==='offline'?'#ff7379':backbone?'#70b7ff':'#39c3ad'}" stroke-width="2.2" ${b.indirect?'class="indirect" stroke-dasharray="8 5"':''}/>`+dot(ax,ay,a.state)+dot(bx,by,b.state);
 }).join('');
 const labels=items.map(n=>{
   const name=n.name.length>21?n.name.slice(0,19)+'…':n.name;
   const pad=Math.max(20,Math.max(n.label.length,name.length)*3.5+3);
   const attr=n.more?'data-more':'data-key';
   const tip=esc(n.name+' · '+n.label+(n.more?'':' · '+n.state));
   return `<g transform="translate(${n.x} ${n.y})" class="station" data-state="${esc(n.state)}" data-kind="${esc(n.kind)}" ${attr}="${esc(n.key)}" tabindex="0" role="button" aria-label="${tip}"><title>${tip}</title><rect class="hit" x="-73" y="-27" width="146" height="84" rx="10" fill="transparent"/>
   <circle r="26" fill="${n.state==='offline'?'#521f29':'#13282c'}" stroke="${dotColor(n.state)}" stroke-width="1.6"/><g stroke="#27576b" stroke-width="1.1" stroke-linejoin="round">${symbols[n.kind]}</g><g>${n.state==='offline'?'<circle cx="19" cy="-17" r="9" fill="#ed535e" stroke="#0b1618" stroke-width="1.5"/><path d="M16-20l6 6m0-6-6 6" stroke="white" stroke-width="2" stroke-linecap="round"/>':''}</g>
   ${n.more||n.linked?'':dot(22,-14,n.state)}
   <g><rect x="${-pad}" y="27" width="${2*pad}" height="29" rx="5" fill="#0b1618"/><text y="38" font-size="10" fill="${dotColor(n.state)}">${esc(n.label)}</text><text y="53" font-weight="bold" font-size="12" fill="#effffc">${esc(name)}</text></g></g>`;
 }).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" class="diagram" style="width:${width}px;height:${height}px" width="${width}" height="${height}" viewBox="${(left+right-width)/2} -10 ${width} ${height}" font-family="Arial,sans-serif" text-anchor="middle">${defs}<rect x="${(left+right-width)/2}" y="-10" width="${width}" height="${height}" fill="#0b1618"/>${edges}${labels}${notes.map(y=>`<text x="${(left+right)/2}" y="${y}" font-size="12" fill="#a4bdbc">Njia ya juu haijawekwa</text>`).join('')}</svg>`;
}
const ref=d=>d.type+':'+d.id;
const clock=at=>new Date(at).toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam'});
const title=d=>d.kind==='ap'?'AP':'Router';
let data,selected,busy=false,devices=new Map(),lastHtml,pending=false;
const problems=new Map(),recovered=new Map(),checks=new Map();
const valid=d=>d.kind==='router'||d.kind==='ap';
const stateLabel={online:'Online',offline:'Haijibu',stale:'Taarifa zimechelewa',unknown:'Haijathibitishwa',checking:'Inakaguliwa'};
const discovery=new Map(),inFlight=new Set();
async function discover(r){
 if(inFlight.has(r.id))return;
 inFlight.add(r.id);
 try{
   const result=await get('/network-map/discover/'+r.id);
   if(!Array.isArray(result.aps)||!result.sources?.length)throw Error();
   const old=discovery.get(r.id);
   // Preserve the faster poll over a concurrent slower DHCP response.
   for(const ap of result.aps){
     const previous=old?.aps.find(a=>a.id===ap.id);
     if(ap.port&&previous?.port)ap.port=previous.port;
   }
   if(old&&!result.sources.includes('Ethernet')){
     for(const ap of old.aps.filter(a=>a.port)){
       result.aps=result.aps.filter(a=>a.id!==ap.id);
       result.aps.push(ap);
     }
   }
   result.portError=old?.portError;
   discovery.set(r.id,result);
 }catch{
   discovery.set(r.id,{aps:discovery.get(r.id)?.aps||[],failed:true});
 }finally{
   inFlight.delete(r.id);draw();banner();
 }
}
const checkingPorts=new Set();
async function checkPorts(r){
 const scan=discovery.get(r.id);
 if(!scan?.aps.some(a=>a.port)||checkingPorts.has(r.id))return;
 checkingPorts.add(r.id);
 try{
   const {states}=await get('/network-map/ports/'+r.id);
   const current=discovery.get(r.id);if(!current)return;
   for(const ap of current.aps)if(ap.port)ap.port=states[ap.id]||'unknown';
   current.portError=false;
 }catch{const current=discovery.get(r.id);if(current)current.portError=true;}
 finally{checkingPorts.delete(r.id);draw();banner();}
}
function withDiscovered(){
 const all=data.devices.filter(valid);
 for(const d of all){
   if(d.inferred){d.parent=null;d.inferred=false;}
   delete d.port;
 }
 for(const r of data.routers){
   const scan=discovery.get(r.id);
   for(const ap of scan?.aps||[]){
     const parent='router:'+r.id;
     if(ap.registered){
       const d=all.find(x=>x.type==='device'&&x.id===ap.registered);
       if(d&&ap.port&&(!d.parent||d.parent===parent))d.port=ap.port==='offline'?'offline':scan.portError||scan.failed?'unknown':ap.port;
       if(d&&!d.parent&&!scan.failed){d.parent=parent;d.inferred=true;}
       continue;
     }
     all.push({...ap,type:'observed',parent,kind:'ap',via:!ap.port,status:ap.port==='offline'?'offline':scan.failed||scan.portError&&ap.port?'stale':ap.port||'unknown'});
   }
 }
 return all;
}
function discoveryHint(){
 const results=data.routers.map(r=>discovery.get(r.id));
 if(results.some(s=>!s))return 'Inasoma Neighbors na DHCP za MikroTik…';
 if(results.some(s=>s.failed))return 'Imeshindwa kusoma vifaa. Kagua ruhusa za RouterOS kwa IP → Neighbors na DHCP Server → Leases.';
 const warnings=[...new Set(results.flatMap(s=>s.warnings||[]))];
 if(warnings.length)return 'Taarifa hazijakamilika. Kagua '+warnings.join(', ')+' kwenye MikroTik.';
 return 'Hakuna AP iliyotambulika. Kwenye MikroTik, weka Comment kama AP-Mfipa kwenye DHCP lease ya AP, au tumia + AP kwa IP ya usimamizi.';
}
// Anchor expiry to server time so a misconfigured PC clock cannot keep a stale AP online.
const disconnectedAt=new Map();
let clockOffset=0;
const serverNow=()=>Date.now()+clockOffset;
function expireAPs(){
 let changed=false;
 for(const d of data?.devices||[]){
   if(d.kind!=='ap'||d.status!=='online')continue;
   if(!Number.isFinite(d.last_seen)||serverNow()-d.last_seen>=30000){
     d.status='stale';report(d);changed=true;
   }
 }
 if(changed){draw();banner();}
}
const routerReadings=new Map();
let testingAPs=false,offsetAP=0;
function needsRouter(d){
 return d.type==='device'&&d.kind==='ap'&&!d.hidden&&(!d.last_seen||serverNow()-d.last_seen>=30000||!['online','offline'].includes(d.status));
}
async function checkAPs(){
 if(!data||document.hidden||testingAPs)return;
 const targets=data.devices.filter(needsRouter);
 if(!targets.length)return;
 const ids=Array.from({length:Math.min(6,targets.length)},(_,i)=>targets[(offsetAP+i)%targets.length].id);
 offsetAP=(offsetAP+ids.length)%targets.length;
 testingAPs=true;
 try{
   const res=await fetch('/api/network-map/check-aps',{method:'POST',cache:'no-store',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('chopa_token')},
     body:JSON.stringify({ids}),signal:AbortSignal.timeout(6500)});
   if(!res.ok)throw Error();
   const {results}=await res.json();
   for(const row of results){
     const d=devices.get('device:'+row.id);
     if(!d||!needsRouter(d)||row.status==='skip'||row.at<=(disconnectedAt.get(d.id)||0)||d.port==='offline')continue;
     if(row.status==='online')d.confirmed=true;
     routerReadings.set(row.id,row);
   }
 }catch{
   for(const id of ids)routerReadings.set(id,{id,status:'unknown',reason:'Kagua mawasiliano ya seva na MikroTik',at:serverNow()});
 }finally{testingAPs=false;draw();banner();}
}
const effectiveAP=new Map();
function draw(){
 if(!data)return;
 const raw=withDiscovered();
 devices=new Map(raw.map(d=>[ref(d),d]));
 const all=raw.map(d=>{
   if(d.kind!=='ap')return d;
   if(d.type==='device'&&d.port==='offline')disconnectedAt.set(d.id,serverNow());
   if(d.port==='offline')return {...d,status:'offline',link:true};
   // Link up, DHCP and neighbor records alone never establish AP connectivity.
   if(d.type!=='device')return {...d,status:'unknown'};
   const reading=routerReadings.get(d.id);
   if(needsRouter(d)&&reading&&serverNow()-reading.at<15000&&reading.at>(disconnectedAt.get(d.id)||0)){
     return {...d,parent:d.parent||(data.routers.length===1?'router:'+data.routers[0].id:null),via:d.via||!d.parent,confirmed:d.confirmed||reading.status==='online',status:reading.status,last_seen:reading.at,routerPing:true,reason:reading.reason,ping_ms:null,link:false};
   }
   if(d.status==='stale'&&d.last_down&&d.port!=='online')return {...d,status:'offline',link:true};
   if(d.status==='online'&&((disconnectedAt.get(d.id)||0)>=d.last_seen||!Number.isFinite(d.last_seen)||serverNow()-d.last_seen>=30000||d.last_seen>serverNow()+5000))return {...d,status:'stale'};
   return d;
 });
 const q=$('search').value.trim().toLowerCase(),view=$('view').value,filter=$('routers').value;
 // Keep pending records for enrollment and future live events, never as stations.
 for(const d of all)if(d.kind==='ap'&&d.type==='device'&&d.status==='online')devices.get(ref(d)).confirmed=true;
 effectiveAP.clear();
 for(const d of all)if(d.kind==='ap'&&d.type==='device'){
   effectiveAP.set(ref(d),d);
   report(d);
 }
 const shown=all.filter(d=>d.kind!=='ap'||(d.type==='device'&&!d.hidden&&d.confirmed));
 const hidden=data.devices.filter(d=>d.kind==='ap'&&d.hidden&&d.confirmed);
 $('restoreBox').hidden=!data.can_edit||!hidden.length;
 const opts=hidden.map(d=>'<option value="'+d.id+'">'+esc(d.name)+'</option>').join('');
 if($('hiddenAP').innerHTML!==opts)$('hiddenAP').innerHTML=opts;
 const shownKeys=new Set(shown.map(ref));
 const children=new Map(),roots=[],loose=[];
 for(const d of shown){
   if(d.type==='router'){if(!filter||String(d.id)===filter)roots.push(d);}
   else if(shownKeys.has(d.parent)){
     if(!children.has(d.parent))children.set(d.parent,[]);
     children.get(d.parent).push(d);
   }else loose.push(d);
 }
 let visibleAP=0;
 function branch(d,hit=false){
   const k=ref(d);
   hit=hit||!q||(d.name+' '+title(d)).toLowerCase().includes(q);
   const kids=(children.get(k)||[]).map(x=>branch(x,hit)).filter(Boolean);
   if(!kids.length&&(!hit||(view==='issues'&&d.status==='online')||(view==='ap'&&d.kind!=='ap')))return null;
   if(d.kind==="ap")visibleAP++;
   return {key:k,name:d.name,kind:d.kind,state:d.status,indirect:d.via,label:d.type==='observed'&&!d.port?(d.status==='stale'?'AP · Zamani':'AP · '+d.source):d.kind==='ap'&&d.status==='offline'?'DISCONNECTED':d.kind==='ap'&&d.status==='online'?'CONNECTED':title(d)+' · '+stateLabel[d.status],kids,height:Math.max(108,kids.reduce((a,b)=>a+b.height,0))};
 }
 const html=diagram(roots.map(d=>branch(d)).filter(Boolean),loose.map(d=>branch(d)).filter(Boolean));
 const totalAP=shown.filter(d=>d.kind==='ap').length;
 const pendingAP=shown.filter(d=>d.kind==='ap'&&d.status!=='online');
 const missing=data.inventory_ready===false;
 $('addAp').hidden=missing||!data.can_edit;
 $('clearFilters').hidden=visibleAP===totalAP;
 $('apHelp').hidden=!missing&&totalAP>0&&visibleAP===totalAP&&view!=='issues';
 $('apHint').textContent=missing?'Jedwali la vifaa (ops_devices) halipo. Msimamizi aendeshe migration-isp-operations.sql kwenye D1.':
   view==='issues'&&pendingAP.length?pendingAP.map(d=>d.name+' · '+stateLabel[d.status]).join('  •  '):
   !totalAP&&hidden.length?'AP zilizofichwa zinaweza kurudishwa kwenye menyu ya kutafuta.':
   !totalAP&&all.some(d=>d.kind==='ap'&&d.type==='device')?
     all.filter(d=>d.kind==='ap'&&d.type==='device'&&!d.hidden).map(d=>d.name+' · '+(d.reason||'Inasubiri kipimo cha MikroTik')).join('  •  '):
   !totalAP&&all.some(d=>d.kind==='ap')?'AP imetambuliwa. Bonyeza + AP, hakiki IP ya usimamizi kisha uhifadhi ili MikroTik ipime muunganisho.':
   !totalAP?discoveryHint():
   'Vichujio vinaonyesha AP '+visibleAP+' kati ya '+totalAP+'.';
 if(lastHtml!==html){
   lastHtml=html;
   const focus=document.activeElement?.dataset?.key;
   $('tree').innerHTML=html;layout();
   if(focus)$('tree').querySelector('[data-key="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
 }
 const counts=[[all.filter(d=>d.kind==='router').length,'Router'],[totalAP,'AP'],[shown.filter(d=>d.status==='online').length,'Online'],[shown.filter(d=>d.status==='offline').length,'Offline']];
 $('filters').classList.toggle('filtered',!!(q||filter||view==='issues'||view==='ap'));
 $('counts').innerHTML=counts.map(([n,label])=>'<span><b>'+n+'</b>'+label+'</span>').join('');
 if($('detail').open)detailInfo();
}
function detailInfo(){
 const d=effectiveAP.get(selected)||devices.get(selected);
 $('info').textContent=d?[d.kind==='ap'?'AP ID '+d.id:'',stateLabel[d.status],d.ping_ms!=null?d.ping_ms+' ms':'',d.last_seen?new Date(d.last_seen).toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'}):'',d.via?'Inapitia kifaa kingine':''].filter(Boolean).join(' · '):'Kifaa kimeondolewa kwenye orodha.';
 $('adopt').hidden=!(d?.type==='observed'&&d.ip&&data.can_edit&&data.inventory_ready!==false&&d.status!=='stale');
 if(d?.type==='device'&&d.kind==='ap')$('info').textContent+=' · '+(d.routerPing?'MikroTik ping':d.link?'Controller':'Monitoring Agent')+(d.port?' · Port '+stateLabel[d.port]:'');
 else if(d?.type==='observed')$('info').textContent=[d.source,d.ip,'Inaweza kuwa AP. Thibitisha kifaa kabla ya kukisajili. Hali ya muunganisho haijathibitishwa.'].filter(Boolean).join(' · ');
 $('save').disabled=!d;
}
function openNode(key){
 const d=devices.get(key);if(!d)return;
 selected=key;$('name').textContent=d.name;$('type').textContent=title(d);
 detailInfo();
 $('hideAP').hidden=!data.can_edit||d.kind!=='ap'||!d.confirmed;
 $('edit').hidden=!data.can_edit||d.type!=='device';$('error').textContent='';
 if(!$('edit').hidden){
  const choices=data.devices.filter(x=>valid(x)&&ref(x)!==key&&(x.kind!=='ap'||x.confirmed&&!x.hidden||d.parent===ref(x)));
  $('parent').innerHTML='<option value="">Haijawekwa</option>'+choices.map(x=>'<option value="'+ref(x)+'">'+esc(x.name)+' · '+title(x)+'</option>').join('');
  if(d.via)$('parent').innerHTML+='<option value="keep">Endelea na njia iliyopo</option>';
  $('parent').value=d.via?'keep':d.parent||'';
 }
 $('detail').showModal();
}
$('tree').onkeydown=e=>{
 if(e.key==='Enter'||e.key===' '){e.preventDefault();const b=e.target.closest('[data-key]');if(b)openNode(b.dataset.key);}
};
$('tree').onclick=e=>{const b=e.target.closest('[data-key]');if(b)openNode(b.dataset.key);};
async function setHidden(device_id,hidden){
 const error=hidden?'error':'restoreError';
 $(error).textContent='';
 try{
   await Api.put('/network-map/visibility',{device_id,hidden});
   if(hidden)$('detail').close();
   await refresh(true);
 }catch(e){$(error).textContent=e.message;}
}
$('hideAP').onclick=()=>setHidden(devices.get(selected)?.id,true);
$('restoreAP').onclick=()=>setHidden(Number($('hiddenAP').value),false);
$('close').onclick=()=>$('detail').close();
$('edit').onsubmit=async e=>{
 e.preventDefault();
 const d=devices.get(selected),[type,n]=$('parent').value.split(':');
 if(!d||d.type!=='device')return;
 $('save').disabled=true;
 try{
   if(type!=='keep')await Api.put('/network-map/link',{device_id:d.id,parent_type:type,parent_id:n?+n:null});
   $('detail').close();await refresh(true);
 }catch(err){$('error').textContent=err.message;}
 finally{$('save').disabled=false;}
};
let failure='',socket=null,retry=null;
function banner(){
 const now=Date.now();
 for(const [key,row] of recovered)if(now-row.at>15000)recovered.delete(key);
 const portAlerts=[];
 for(const r of data?.routers||[]){
   const scan=discovery.get(r.id);
   if(scan?.portError)portAlerts.push(r.name+' · Hali ya port haijathibitishwa');
   else for(const ap of scan?.aps||[])if(ap.port==='offline'&&devices.get('device:'+ap.registered)?.confirmed&&!devices.get('device:'+ap.registered)?.hidden)portAlerts.push(ap.name+' · Port imekatika');
 }
 const list=[...portAlerts,failure,...problems.values(),...[...recovered.values()].map(r=>r.message)].filter(Boolean);
 const text=list.join('   •   ');
 for(const id of ['notice','dialogAlert']){
   if($(id).textContent!==text)$(id).textContent=text;
   $(id).hidden=!text;
   $(id).dataset.level=failure||portAlerts.length||problems.size?'bad':'ok';
 }
}
function report(d){
 const key=ref(d),name=title(d)+' '+d.name;
 if(d.status==='checking')return;
 if(d.kind==='ap'&&(d.hidden||(!d.confirmed&&d.status!=='online'))){
   problems.delete(key);recovered.delete(key);return;
 }
 if(d.kind==='ap'&&d.status==='unknown'&&!d.last_seen){
   problems.delete(key);recovered.delete(key);return;
 }
 if(d.status==='online'){
   if(problems.delete(key))recovered.set(key,{at:Date.now(),message:'Imerejea · '+name+' · '+clock(d.last_seen||Date.now())});
 }else{
   recovered.delete(key);
   const reason=d.reason|| (d.status==='offline'?(d.type==='router'?'RouterOS haijibu':d.link?'DISCONNECTED':'Ping haijajibiwa'):d.type==='router'?'Kagua API ya router':d.status==='stale'?'Taarifa zimechelewa, kagua agent':'Hakuna kipimo, kagua agent');
   problems.set(key,name+' — '+reason+(d.kind==='ap'&&d.status==='offline'&&d.last_seen?' · '+clock(d.last_seen):''));
 }
}
function sync(){
 $('sync').textContent=failure?'Hakuna mawasiliano':(socket?.readyState===1?'● LIVE · ':'● Auto · ')+new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam'});
}
async function probe(r){
 if(checks.has(r.id))return;
 checks.set(r.id,true);
 try{
   const status=await get('/network-map/health/'+r.id);
   const d=devices.get('router:'+r.id);
   if(d){d.status=status.status;d.last_seen=status.last_seen;report(d);draw();banner();}
 }catch{
   const d=devices.get('router:'+r.id);
   if(d){d.status='unknown';report(d);draw();banner();}
 }finally{checks.delete(r.id);}
}
async function get(path){
 const r=await fetch('/api'+path,{headers:{Authorization:'Bearer '+localStorage.getItem('chopa_token')},cache:'no-store',signal:AbortSignal.timeout(7000)});
 if(r.status===401)location.replace('login.html');
 if(!r.ok)throw Error('HTTP '+r.status);
 return r.json();
}
async function refresh(force=false){
 if(busy){pending=pending||force;return;}
 busy=true;
 try{
   const result=await get('/network-map/infrastructure');
   if(Number.isFinite(result.generated_at))clockOffset=result.generated_at-Date.now();
   result.devices=result.devices.filter(valid);
   const present=new Set(result.devices.map(ref));
   for(const [key,d] of devices)if(d.type!=='observed'&&!present.has(key)){
     problems.set(key,d.name+' — kimeondolewa kwenye orodha');recovered.delete(key);
   }
   for(const d of result.devices){
     const previous=devices.get(ref(d));
     if(d.kind==='ap'&&previous?.last_seen>d.last_seen&&d.last_seen!=null){
       d.confirmed=previous.confirmed||d.confirmed;d.status=previous.status;d.last_down=previous.last_down;d.link=previous.link;d.last_seen=previous.last_seen;d.ping_ms=previous.ping_ms;
     }
     if(d.type==='router'){
       const old=devices.get(ref(d));
       d.status=old?.status||'checking';d.last_seen=old?.last_seen;
     }
     if(d.kind!=='ap')report(d);
   }
   const firstLoad=!data;
   data=result;failure='';
   for(const id of routerReadings.keys())if(!present.has('device:'+id))routerReadings.delete(id);
   for(const k of discovery.keys())if(!data.routers.some(r=>r.id===k))discovery.delete(k);
   for(const r of data.routers)if(!discovery.has(r.id))void discover(r);
   const opts='<option value="">Router zote</option>'+data.routers.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
   if($('routers').dataset.opts!==opts){
     const r=$('routers').value;
     $('routers').innerHTML=opts;$('routers').value=data.routers.some(x=>String(x.id)===r)?r:'';
     $('routers').dataset.opts=opts;
   }
   draw();sync();banner();if(firstLoad)void checkAPs();
   for(const r of data.routers)if(devices.get('router:'+r.id)?.status==='checking')void probe(r);
 }catch(err){failure='Taarifa hazijasasishwa. Kagua mawasiliano na seva. '+err.message;sync();banner();}
 finally{busy=false;if(pending){pending=false;void refresh();}}
}
function connect(){
 if(typeof WebSocket==='undefined'||socket||!localStorage.getItem('chopa_token'))return;
 try{
   const url=new URL('/api/network-map/live',location.href);
   if(url.protocol!=='https:')return;
   url.protocol='wss:';
   socket=new WebSocket(url,['chopa-live','session.'+localStorage.getItem('chopa_token')]);
   socket.onopen=()=>{sync();refresh(true);};
   socket.onmessage=e=>{
     if(e.data==='changed'){refresh(true);data?.routers.forEach(discover);return;}
     let pulse;
     try{pulse=JSON.parse(e.data);}catch{return;}
     if(!pulse||!Number.isSafeInteger(pulse.id)||!Number.isFinite(pulse.at)||!['online','offline','unknown'].includes(pulse.status))return;
     const d=devices.get('device:'+pulse.id);
     if(d?.kind!=='ap'){refresh(true);return;}
     if(pulse.at<(d.last_seen||0)||pulse.at>serverNow()+5000)return;
     if(pulse.status==='online'&&serverNow()-pulse.at>=30000)return;
     if(pulse.status==='online')d.confirmed=true;
     d.status=pulse.status;d.last_down=pulse.status==='offline';d.link=pulse.link===true;d.last_seen=pulse.at;d.ping_ms=null;
     report(d);draw();banner();sync();
   };
   socket.onclose=()=>{socket=null;sync();clearTimeout(retry);retry=setTimeout(connect,10000);};
 }catch{socket=null;}
}
function clearFilters(){
 $('search').value='';$('routers').value='';$('view').value='all';
 mode='fit';draw();layout(true);
}
$('clearFilters').onclick=clearFilters;
$('addAp').onclick=()=>{
 const choices=[...devices.values()].filter(d=>d.type==='observed'&&d.ip&&d.status!=='stale');
 $('candidateLabel').hidden=!choices.length;
 $('candidate').innerHTML='<option value="">Weka mwenyewe</option>'+choices.map(d=>'<option value="'+esc(ref(d))+'">'+esc(d.name)+' · '+esc(d.ip)+'</option>').join('');
 $('apError').textContent='';$('registerAp').showModal();
};
$('candidate').onchange=()=>{
 const d=devices.get($('candidate').value);
 $('apName').value=d?.name||'';$('apHost').value=d?.ip||'';
};
$('adopt').onclick=()=>{
 const d=devices.get(selected);
 if(!d?.ip||d.type!=='observed')return;
 $('detail').close();$('apName').value=d.name;$('apHost').value=d.ip;$('addAp').onclick();
};
$('cancelAp').onclick=()=>$('registerAp').close();
$('apForm').onsubmit=async e=>{
 e.preventDefault();
 const name=$('apName').value.trim(),host=$('apHost').value.trim();
 if(!name||!host){$('apError').textContent='Weka jina na IP au hostname.';return;}
 if($('submitAp').disabled)return;
 $('submitAp').disabled=true;
 try{
   await Api.post('/ops/devices',{name,host,kind:'ap',snmp:false});
   $('registerAp').close();
   $('apName').value=$('apHost').value='';
   clearFilters();await refresh(true);void checkAPs();data?.routers.forEach(discover);
 }catch(err){$('apError').textContent=err.message;}
 finally{$('submitAp').disabled=false;}
};
$('search').oninput=draw;$('view').onchange=draw;
$('routers').onchange=draw;
$('refresh').onclick=()=>{refresh(true);data?.routers.forEach(discover);data?.routers.forEach(probe);};
function toggleTools(open){
 $('tools').hidden=!open;
 $('filters').setAttribute('aria-expanded',String(open));
 if(open)$('search').focus();
 else $('filters').focus();
}
$('filters').onclick=()=>toggleTools($('tools').hidden);
$('apply').onclick=()=>{toggleTools(false);mode='fit';layout(true);};
$('search').onkeydown=e=>{if(e.key==='Enter')$('apply').onclick();};
document.addEventListener('pointerdown',e=>{
 if(!$('tools').hidden&&!e.target.closest('#tools,#filters,dialog'))toggleTools(false);
});
const viewport=$('viewport'),stage=$('stage'),tree=$('tree');
let zoom=1,mode='fit',drag=null;
function layout(center=false){
 const w=viewport.clientWidth,h=viewport.clientHeight;
 if(!w||!h||!tree.offsetWidth||!tree.offsetHeight)return;
 const x=(viewport.scrollLeft+w/2-stage.offsetWidth/2)/zoom;
 const y=(viewport.scrollTop+h/2-stage.offsetHeight/2)/zoom;
 const fit=Math.min(w/tree.offsetWidth,h/tree.offsetHeight);
 if(mode==='fit')zoom=Math.min(2,fit);
 const width=mode==='fit'?w:Math.max(w,Math.ceil(tree.offsetWidth*zoom));
 const height=mode==='fit'?h:Math.max(h,Math.ceil(tree.offsetHeight*zoom));
 stage.style.width=width+'px';stage.style.height=height+'px';
 tree.style.setProperty('--zoom',zoom);
 $('scale').textContent=(zoom<.01?'<1':Math.round(zoom*100))+'%';
 $('plus').disabled=zoom>=2;$('minus').disabled=zoom<=.15;
 if(center||mode==='fit'){viewport.scrollLeft=0;viewport.scrollTop=0;}
 else if(mode==='manual'){
   viewport.scrollLeft=width/2+x*zoom-w/2;viewport.scrollTop=height/2+y*zoom-h/2;
 }
}
function changeZoom(delta){
 const prev=zoom;
 mode='manual';zoom=Math.min(2,Math.max(.15,zoom+delta));
 const left=(viewport.scrollLeft+viewport.clientWidth/2-stage.offsetWidth/2)/prev;
 const top=(viewport.scrollTop+viewport.clientHeight/2-stage.offsetHeight/2)/prev;
 layout();
 viewport.scrollLeft=stage.offsetWidth/2+left*zoom-viewport.clientWidth/2;
 viewport.scrollTop=stage.offsetHeight/2+top*zoom-viewport.clientHeight/2;
}
$('minus').onclick=()=>changeZoom(-.15);
$('plus').onclick=()=>changeZoom(.15);
$('scale').onclick=()=>changeZoom(1-zoom);
$('fit').onclick=()=>{mode='fit';layout(true);};
viewport.onpointerdown=e=>{
 if(e.pointerType==='touch'||e.button!==0||e.target.closest('[data-key],[data-more]'))return;
 drag={id:e.pointerId,x:e.clientX+viewport.scrollLeft,y:e.clientY+viewport.scrollTop};
 viewport.setPointerCapture(e.pointerId);viewport.classList.add('drag');
};
viewport.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 viewport.scrollLeft=drag.x-e.clientX;viewport.scrollTop=drag.y-e.clientY;
};
viewport.onlostpointercapture=()=>{drag=null;viewport.classList.remove('drag');};
let focused=false;
function focusMode(on){
 focused=on;
 document.body.classList.toggle('focus',on);
 $('full').setAttribute('aria-pressed',String(on));
 $('fullLabel').textContent=on?'Toka Full Screen':'Full Screen';
 $('corners').setAttribute('d',on?'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5':'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5');
 layout();
}
const inFull=()=>document.fullscreenElement||document.webkitFullscreenElement;
$('full').onclick=async()=>{
 const root=document.documentElement;
 if(focused){
   const exit=document.exitFullscreen||document.webkitExitFullscreen;
   if(inFull()&&exit){try{await exit.call(document);}catch{}}
   focusMode(false);return;
 }
 if(!$('tools').hidden)toggleTools(false);
 focusMode(true);
 const request=root.requestFullscreen||root.webkitRequestFullscreen;
 // Keep the in-window layout when native fullscreen is unavailable or denied.
 if(request){try{await request.call(root);}catch{}}
};
for(const event of ['fullscreenchange','webkitfullscreenchange'])
 document.addEventListener(event,()=>focusMode(Boolean(inFull())));
document.addEventListener('keydown',e=>{
 if($('detail').open)return;
 if(e.key==='Escape'&&!$('tools').hidden){toggleTools(false);return;}
 if(e.key==='Escape'&&focused&&!inFull())focusMode(false);
});
if(typeof ResizeObserver==='function')new ResizeObserver(()=>layout()).observe(viewport);
else window.addEventListener('resize',()=>layout());
if(!localStorage.getItem('chopa_token'))location.replace('login.html');
else{
 refresh();connect();
 setInterval(()=>{expireAPs();if(!document.hidden&&routerReadings.size)draw();},1000);
 setInterval(checkAPs,3000);
 setInterval(()=>{if(!document.hidden)data?.routers.forEach(checkPorts);},1000);
 setInterval(()=>{if(!document.hidden)data?.routers.forEach(discover);},10000);
 setInterval(()=>{if(!document.hidden){data?.routers.forEach(probe);banner();}},3000);
 setInterval(()=>{if(!document.hidden&&socket?.readyState!==1)refresh();},1000);
 setInterval(()=>{if(!document.hidden&&socket?.readyState===1)refresh();},10000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){expireAPs();refresh(true);connect();data?.routers.forEach(discover);data?.routers.forEach(probe);}});
 window.addEventListener('offline',()=>{failure='Kivinjari kimepoteza mtandao. Hali ya vifaa haijathibitishwa.';sync();banner();});
 window.addEventListener('online',()=>{refresh(true);connect();});
}
