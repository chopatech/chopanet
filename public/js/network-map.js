'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const defs=`<defs>
 <linearGradient id="top" x2=".7" y2="1"><stop stop-color="#ecffff"/><stop offset=".45" stop-color="#96dfef"/><stop offset="1" stop-color="#3d86a4"/></linearGradient>
 <linearGradient id="face"><stop stop-color="#346882"/><stop offset=".48" stop-color="#0a2949"/><stop offset="1" stop-color="#1c4a66"/></linearGradient>
 <linearGradient id="disc" x2=".4" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#9be3f8"/></linearGradient>
 <radialGradient id="halo"><stop stop-color="#16eaff" stop-opacity=".35"/><stop offset="1" stop-color="#00aaff" stop-opacity="0"/></radialGradient>
</defs>`;
const symbols={
 router:`<g stroke-linejoin="round">
 <path d="M-47-3L-35-22H35L47-3Z" fill="url(#top)" stroke="#bef5ff"/>
 <path d="M-30-15h13m-15 4h13m-15 4h13m42-8h9m-7 4h9m-7 4h9" stroke="#356e85" stroke-width="1.6"/>
 <path d="M-9-14H7l-3-3M9-9H-7l3 3" fill="none" stroke="#145376" stroke-width="1.8"/>
 <rect x="-47" y="-3" width="94" height="19" rx="3" fill="url(#face)" stroke="#7fd7ff"/>
 ${Array.from({length:8},(_,i)=>`<g transform="translate(${-42+i*9} 2)"><rect width="7" height="8" fill="#03111f" stroke="#6199b3"/><path d="M1 1h4" stroke="#ffd97d"/><path d="M1 10h2" stroke="#67ffcc"/></g>`).join('')}
 <rect x="33" y="2" width="10" height="8" rx="1" fill="#0e1a32" stroke="#91d1ef"/><path d="M35 6h6" stroke="#00eaff" stroke-width="2"/></g>`,
 ap:`<g class="ap-icon" stroke-linecap="round">
 <path d="M-26 3V10a26 10 0 0 0 52 0V3" fill="url(#face)" stroke="#65cbf8"/>
 <ellipse cy="3" rx="26" ry="10" fill="url(#disc)" stroke="#f4ffff"/>
 <ellipse cy="3" rx="15" ry="5" fill="none" stroke="#73bbd4"/>
 <path d="M-6 16h12" stroke="currentColor" stroke-width="2.5"/>
 <g fill="none" stroke="#071c38" stroke-width="5"><path d="M-17 -19Q0 -33 17 -19M-11 -13Q0 -22 11 -13M-5 -7Q0 -11 5 -7"/></g>
 <path d="M-17 -19Q0 -33 17 -19M-11 -13Q0 -22 11 -13M-5 -7Q0 -11 5 -7" stroke="currentColor" stroke-width="3" fill="none"/></g>`};
const dotColor=s=>s==='online'?'#51f2cb':s==='offline'?'#ff7887':'#a2b6ca';
const narrow=window.matchMedia?.('(max-width: 600px) and (orientation: portrait)');
narrow?.addEventListener?.('change',()=>draw());
function diagram(connected,unlinked){
 const items=[],wires=[],notes=[],dx=196,dy=108;
 let base=0;
 function place(n,x,y){n.x=x;n.y=y;items.push(n)}
 function stack(parent,children,dir,y,gap){
   for(const n of children){
     place(n,parent.x+dir*gap,y+n.height/2);
     if(!n.more)wires.push([parent,n]);
     stack(n,n.kids,dir,y,dx);
     y+=n.height;
   }
 }
 function group(root,first=false){
   const sides=[[],[]],sum=[0,0];
   for(const n of root.kids){
     const side=sum[0]<=sum[1]?0:1;
     sides[side].push(n);sum[side]+=n.height;
   }
   const height=Math.max(first?366:dy,...sum);
   const mid=base+height/2;
   place(root,0,first?Math.max(284,mid+42):mid);
   sides.forEach((a,i)=>stack(root,a,i?-1:1,mid-sum[i]/2,248));
   base+=height+18;
 }
 const portrait=narrow?.matches&&connected.length===1&&connected[0].kids.every(n=>!n.kids.length);
 if(portrait){
   const root=connected[0];
   place(root,0,277);
   root.kids.forEach((n,i)=>{
     place(n,i%2?94:-94,397+108*Math.floor(i/2));
     wires.push([root,n]);
   });
   base=362+108*Math.ceil(root.kids.length/2);
 }else connected.forEach((root,i)=>group(root,!i));
 if(unlinked.length){
   notes.push(base+16);base+=34;
   unlinked.filter(n=>n.kids.length).forEach(n=>group(n));
   const rest=unlinked.filter(n=>!n.kids.length),cols=Math.min(5,Math.ceil(Math.sqrt(rest.length*1.25)));
   rest.forEach((n,i)=>place(n,(i%cols-(cols-1)/2)*dx,base+dy*(.5+Math.floor(i/cols))));
   if(cols)base+=Math.ceil(rest.length/cols)*dy;
 }
 if(!items.length)return 'Hakuna vifaa vinavyolingana na chaguo lako.';
 let extent=portrait?94:110;
 for(const n of items)extent=Math.max(extent,Math.abs(n.x));
 const width=2*extent+182,height=base+14;
 // Keep the original link type and paint live packets above all static wiring.
 const packets=[];
 function line(d,color,active,indirect=false){
   if(active){
     // Dash lengths use diagram units so shared parts of a branch stay in sync.
     packets.push(`<g class="data-flow" aria-hidden="true" fill="none" stroke-linecap="round" pointer-events="none">
       <path class="signal down-halo" d="${d}"/>
       <path class="signal down-tail" d="${d}"/>
       <path class="signal down-head" d="${d}"/>
       <path class="signal up-halo" d="${d}"/>
       <path class="signal up-head" d="${d}"/>
     </g>`);
   }
   return `<path d="${d}" fill="none" stroke="${color}" opacity=".13" stroke-width="5"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.4" ${indirect?'class="indirect" stroke-dasharray="8 5"':''}/>`;
 }
 const edges=wires.map(([a,b])=>{
   const dir=Math.sign(b.x-a.x),axis=a.x+(b.x-a.x)*.5;
   const off=a.state==='offline'||b.state==='offline',live=a.state==='online'&&b.state==='online';
   const d=portrait&&a===connected[0]?`M0 ${a.y+62}V${b.y-10}Q0 ${b.y} ${dir*10} ${b.y}H${b.x}`:`M${a.x} ${a.y}H${axis-dir*11}Q${axis} ${a.y} ${axis} ${a.y+Math.sign(b.y-a.y)*Math.min(10,Math.abs(b.y-a.y)/2)}V${b.y-Math.sign(b.y-a.y)*Math.min(10,Math.abs(b.y-a.y)/2)}Q${axis} ${b.y} ${axis+dir*11} ${b.y}H${b.x}`;
   return line(d,off?'#ff7379':live?'#2adbe9':'#8195aa',live,b.indirect);
 }).join('');
 const labels=items.map(n=>{
   const name=n.name.length>21?n.name.slice(0,19)+'…':n.name;
   const attr=n.more?'data-more':'data-key',color=dotColor(n.state),router=n.kind==='router';
   const tip=esc(n.name+' · '+n.label+(n.more?'':' · '+n.state));
   return `<g transform="translate(${n.x} ${n.y})" class="station" stroke-width="1" data-state="${esc(n.state)}" data-kind="${esc(n.kind)}" ${attr}="${esc(n.key)}" tabindex="0" role="button" aria-label="${tip}" color="${color}"><title>${tip}</title>
   <rect class="hit" x="-79" y="-38" width="158" height="99" rx="12" fill="transparent"/>
   <ellipse cy="12" rx="${router?81:64}" ry="33" fill="url(#halo)"/>
   <ellipse cy="12" rx="${router?61:37}" ry="13" fill="#061528" stroke="${color}" opacity=".86"/>
   ${symbols[n.kind]}
   <rect x="-80" y="29" width="160" height="33" rx="7" fill="#051424" fill-opacity=".94" stroke="#1a3e55"/>
   <text y="43" font-size="12" font-weight="bold" fill="#f1fbff">${esc(name)}</text>
   <text y="56" font-size="9" font-weight="bold" letter-spacing=".8" fill="${color}">● ${esc(router?n.label:'AP · '+n.label)}</text></g>`;
 }).join('');
 const globe=connected.length?`<canvas id="earth" role="img" aria-label="Earth · Internet"></canvas>`:'';
 const uplinks=connected.map((r,i)=>line(i?`M-68 166H-99V${r.y}H0`:`M0 178V${r.y}`,r.state==='offline'?'#ff7379':r.state==='online'?'#4fc9ff':'#8195aa',r.state==='online')).join('');
 const orbit=globe?`<circle cy="100" r="142" fill="url(#halo)"/><ellipse cy="199" rx="80" ry="10" fill="url(#halo)"/><ellipse cy="199" rx="46" ry="6" fill="none" stroke="#46e2ff" opacity=".6"/><rect y="211" x="-46" width="92" height="19" rx="9" fill="#06192f" stroke="#246084"/><text y="224" fill="#92eeff" letter-spacing="2" font-size="10" font-weight="bold">INTERNET</text>`:'';
 return `<svg xmlns="http://www.w3.org/2000/svg" class="diagram" style="width:${width}px;height:${height}px" width="${width}" height="${height}" viewBox="${-width/2} 0 ${width} ${height}" font-family="Arial,sans-serif" text-anchor="middle">${defs}${uplinks}${edges}${packets.join('')}${orbit}${labels}${notes.map(y=>`<text y="${y}" font-size="12" fill="#a4bdbc">Njia ya juu haijawekwa</text>`).join('')}</svg>${globe}`;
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
   $('tree').innerHTML=html;window.mountEarth?.();layout();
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
