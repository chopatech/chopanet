'use strict';
const $ = id => document.getElementById(id);
const token = localStorage.getItem('chopa_token');
if (!token) location.replace('login.html');
const set = (id, value) => { $(id).textContent = value; };
const fmt = n => Number.isFinite(n) ? n.toLocaleString('en-US', {maximumFractionDigits:1}) : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eat = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Dar_es_Salaam',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const chartData = [];
let previous = null, activeKey = localStorage.getItem('chopa_noc_wan') || '', busy = false, lastDevices = [], lastNotices = null, revealPhones = false, lastGood = null, lastSummary = null;
async function api(path){
  const response = await fetch('/api'+path,{headers:{Authorization:'Bearer '+token,'Cache-Control':'no-cache'},cache:'no-store'});
  const data = await response.json().catch(()=>null);
  if(response.status===401){localStorage.removeItem('chopa_token');location.replace('login.html');throw Error('Session imeisha');}
  if(!response.ok||data===null)throw Error(data?.error||'API haipatikani');
  return data;
}
function tick(){set('clock',eat.format(new Date())+' EAT');}
tick();setInterval(tick,1000);
function statusLabel(kind,text){$('connection').className='connection '+kind;set('connection-text',text);}
function draw(){
  const canvas=$('traffic'), ctx=canvas.getContext('2d'), w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const scale=window.devicePixelRatio||1;canvas.width=w*scale;canvas.height=h*scale;ctx.scale(scale,scale);
  const left=40,right=14,top=8,bottom=24,pw=Math.max(1,w-left-right),ph=Math.max(1,h-top-bottom);
  const raw=Math.max(10,...chartData.flatMap(p=>[p.down,p.up])), unit=Math.pow(10,Math.floor(Math.log10(raw/4))), step=Math.ceil(raw/4/unit)*unit,max=step*4;
  ctx.font='10px system-ui';ctx.textAlign='right';ctx.textBaseline='middle';
  for(let i=0;i<=4;i++){const y=top+ph*(1-i/4);ctx.strokeStyle='#2a4244';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();ctx.fillStyle='#93aeac';ctx.fillText(fmt(max*i/4),left-6,y);}
  ctx.fillStyle='#8ca7a5';ctx.textBaseline='top';ctx.textAlign='left';if(chartData.length){ctx.fillText(eat.format(new Date(chartData[0].time)).slice(0,5),left,h-16);ctx.textAlign='right';ctx.fillText(eat.format(new Date(chartData.at(-1).time)).slice(0,5),w-right,h-16);}
  for(const [key,color] of [['down','#50dba1'],['up','#70b7ff']]){
    if(!chartData.length)continue;
    const first=chartData[0].time,last=chartData.at(-1).time;
    const points=chartData.map((p,i)=>[left+(last===first?.5:(p.time-first)/(last-first))*pw,top+ph*(1-p[key]/max)]);
    if(points.length>1){const g=ctx.createLinearGradient(0,top,0,top+ph);g.addColorStop(0,color+'36');g.addColorStop(1,color+'00');ctx.beginPath();ctx.moveTo(points[0][0],top+ph);points.forEach(p=>ctx.lineTo(...p));ctx.lineTo(points.at(-1)[0],top+ph);ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));ctx.strokeStyle=color;ctx.lineWidth=2.25;ctx.lineJoin='round';ctx.stroke();}
    const end=points.at(-1);ctx.beginPath();ctx.arc(end[0],end[1],3.5,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
  }
}
const keyOf=(router,iface)=>JSON.stringify([String(router.id),iface.name]);
function selectable(devices){return devices.flatMap(r=>(r.interfaces||[]).map(i=>({key:keyOf(r,i),r,i}))).filter(x=>x.i.name);}
function updateSelect(devices){
  const available=selectable(devices),sel=$('wan-select');
  const options=[new Option('Chagua uplink ya Internet','')];
  for(const {key,r,i} of available)options.push(new Option(r.name+' / '+i.name+(i.running?'':' (not running)'),key));
  // Retain saved selection while a router is temporarily unreachable.
  if(activeKey&&!available.some(x=>x.key===activeKey))options.push(new Option('WAN iliyochaguliwa (unavailable)',activeKey));
  sel.replaceChildren(...options);sel.value=activeKey;
}
function clearTraffic(message){
  set('down','—');set('up','—');set('down-caption',message);set('up-caption',message);
  $('chart-empty').hidden=chartData.length>0;set('chart-empty',message);draw();
}
function updateTraffic(devices, timestamp){
  const found=selectable(devices).find(x=>x.key===activeKey);
  if(!activeKey){previous=null;clearTraffic('Chagua WAN interface');return;}
  if(!found||!found.i.running||found.r.status!=='online'){previous=null;clearTraffic('WAN haipatikani');return;}
  const {i,r}=found,rx=i.rx,tx=i.tx;
  if(!Number.isFinite(rx)||!Number.isFinite(tx)){previous=null;clearTraffic('Byte counters hazipatikani');return;}
  const last=previous;previous={key:activeKey,rx,tx,time:timestamp};
  const sec=last?(timestamp-last.time)/1000:0;
  if(!last||last.key!==activeKey||sec<=0||sec>120||rx<last.rx||tx<last.tx){clearTraffic('Inasubiri kipimo kingine');return;}
  const down=(rx-last.rx)*8/sec/1e6,up=(tx-last.tx)*8/sec/1e6;
  set('down',fmt(down));set('up',fmt(up));set('down-caption',r.name+' / '+i.name);set('up-caption',r.name+' / '+i.name);
  chartData.push({down,up,time:timestamp});while(chartData.length>120)chartData.shift();
  $('chart-empty').hidden=true;draw();set('chart-note','RX = download · TX = upload · si Speed Test');
}
$('wan-select').addEventListener('change',e=>{activeKey=e.target.value;localStorage.setItem('chopa_noc_wan',activeKey);previous=null;chartData.length=0;clearTraffic(activeKey?'Inasubiri vipimo viwili':'Chagua WAN interface');if(lastGood&&Date.now()-lastGood<30000)updateTraffic(lastDevices,lastGood);});
function drawAlerts(notices){
  if(!Array.isArray(notices)){set('failed-count','—');set('alert-subtitle','Notification feed unavailable');$('alerts').innerHTML='<div class="empty">Taarifa za notifications hazipatikani kwa sasa.</div>';return;}
  const failed=notices.filter(n=>/Malipo yameshindwa/i.test(n.text||'')).length;
  set('failed-count',failed===8?'8+':fmt(failed));set('alert-subtitle',notices.length+' recent notifications');
  // Keep customer numbers private on the office TV unless the operator explicitly reveals them.
  const masked=text=>revealPhones?text:String(text).replace(/(?:\+?255[67]\d{8}|0[67]\d{8})/g,p=>p.slice(0,3)+'••••'+p.slice(-3));
  const ordered=[...notices].sort((a,b)=>({bad:0,warn:1,info:2}[a.type]??3)-({bad:0,warn:1,info:2}[b.type]??3));
  $('alerts').innerHTML=ordered.length?ordered.map(n=>{const type=['bad','warn','info'].includes(n.type)?n.type:'info';return '<div class="alert-item '+type+'"><div class="alert-icon">'+(type==='bad'?'!':type==='warn'?'△':'i')+'</div><div><div class="alert-text">'+esc(masked(n.text||''))+'</div><div class="alert-type">'+(type==='bad'?'Action required':type==='warn'?'Attention':'Information')+'</div></div></div>';}).join(''):'<div class="empty">Hakuna alert mpya.</div>';
}
$('privacy').onclick=()=>{revealPhones=!revealPhones;$('privacy').setAttribute('aria-pressed',String(revealPhones));$('privacy').title=revealPhones?'Ficha namba za simu':'Onyesha namba kamili';set('privacy-status',revealPhones?'Phone numbers visible':'Phone numbers masked');drawAlerts(lastNotices);};
function hasError(r,prefix){return (r.errors||[]).some(e=>String(e).startsWith(prefix+':'));}
function renderSummary(data){
  const devices=Array.isArray(data.devices)?data.devices:[],total=devices.length,online=devices.filter(r=>r.status==='online').length,offline=devices.filter(r=>r.status==='offline').length;
  lastDevices=devices;
  const hotValid=devices.length&&devices.every(r=>r.status==='online'&&!hasError(r,'Hotspot')),pppValid=devices.length&&devices.every(r=>r.status==='online'&&!hasError(r,'PPPoE'));
  set('hot',hotValid?fmt(data.hotspotUsers):'—');set('ppp',pppValid?fmt(data.pppoeUsers):'—');
  set('users',hotValid&&pppValid?fmt(data.activeUsers):'—');
  set('routers',total?online+'/'+total:'0/0');set('online-count',online);set('offline-count',offline);
  set('health-online',online);set('health-offline',offline);set('health-total',total);set('errors',devices.filter(r=>r.errors?.length).length);
  const share=total?online/total:null;
  set('availability',share===null?'—':Math.round(share*100)+'%');set('availability-caption',!total?'No routers':online===total?'API reachable':online?'Partial availability':'API unavailable');
  set('health-note',!total?'Ongeza router kupitia Router Manager.':'RouterOS API; si Internet uptime.');
  const selected=selectable(devices).find(x=>x.key===activeKey)?.r||devices[0];
  $('top-router').className='node router-node '+(selected?.status==='online'?'good':selected?.status==='offline'?'bad':'');
  set('top-router-name',selected?.name||'MikroTik CCR2004');set('top-router-detail',selected?.resources?.board||'RouterOS API');
  set('top-router-status',selected?(selected.status==='online'?'API online':selected.status==='offline'?'API offline':'Unverified'):'Not configured');
  $('devices').innerHTML=devices.length?devices.map(r=>{const res=r.resources,cpu=Number.isFinite(res?.cpuLoad)?fmt(res.cpuLoad)+'%':'—',mem=res?.totalMemory>0&&Number.isFinite(res.freeMemory)?fmt(Math.max(0,Math.min(100,(1-res.freeMemory/res.totalMemory)*100)))+'%':'—',sessions=r.status==='online'&&!hasError(r,'Hotspot')&&!hasError(r,'PPPoE')?(r.hotspot||[]).length+(r.pppoe||[]).length:'—';return '<tr><td><b>'+esc(r.name)+'</b><small>'+esc(res?.board||'RouterOS')+'</small></td><td><span class="status '+(r.status==='online'?'':'off')+'"><i class="tiny-dot"></i>'+esc(r.status||'unknown')+'</span></td><td>'+cpu+'</td><td>'+mem+'</td><td>'+sessions+'</td></tr>';}).join(''):'<tr><td colspan="5" class="empty">Hakuna router iliyosajiliwa.</td></tr>';
  statusLabel(total&&online===total?'live':'warn',!total?'No routers':online===total?'Monitoring live':online?'Partial outage':'Routers offline');
  updateSelect(devices);
}
function markStale(error){
  statusLabel('off','Data unavailable');$('err').hidden=false;set('err','Monitoring API: '+error.message+'. '+(lastGood?'Takwimu za mwisho zinaweza kuwa zimepitwa na wakati.':'Hakikisha Worker imedeployiwa na router imeunganishwa.'));
  if(lastGood)set('updated','Last successful poll: '+eat.format(new Date(lastGood))+' · STALE');
  else set('updated','Hakuna data iliyopatikana');set('availability-caption','API unavailable · data stale');previous=null;clearTraffic('API unavailable');
}
function renderOps(o){
  const devices=Array.isArray(o?.devices)?o.devices:[];
  for(const [kind,id] of [['wan','wan-probe-state'],['switch','switch-probe-state'],['olt','olt-probe-state'],['ap','ap-probe-state']]){
    const group=devices.filter(d=>d.kind===kind),el=$(id),up=group.filter(d=>d.status==='online').length,offline=group.filter(d=>d.status==='offline').length;
    el.className='node-state '+(!group.length?'':up===group.length?'measured-good':offline?'measured-bad':'measured-warn');
    el.textContent=group.length?up+'/'+group.length+' ICMP online'+(group.some(d=>d.snmp)?' · '+group.filter(d=>d.status!=='stale'&&d.snmp_state==='ok').length+' SNMP ok':''):'Not configured';
  }
  const p=devices.find(d=>d.kind==='wan'&&d.status==='online')||devices.find(d=>d.kind==='wan');
  set('probe-name',p?' · '+p.name:'');
  set('probe-live',p?p.status==='online'?'Live sample':p.status==='offline'?'ICMP unreachable':p.status==='stale'?'Stale sample':'Unknown':'Probe required');
  const usable=p&&p.status!=='stale'&&p.status!=='unknown';
  set('probe-ping',usable&&Number.isFinite(p.ping_ms)?fmt(p.ping_ms)+' ms':'—');
  set('probe-jitter',usable&&Number.isFinite(p.jitter_ms)?fmt(p.jitter_ms)+' ms':'—');
  set('probe-loss',usable&&Number.isFinite(p.loss_pct)?fmt(p.loss_pct)+'%':'—');
  const speed=o?.officeSpeed;set('office-speed-noc',speed?.status==='ok'?(Date.now()-speed.measured_at<15000?' · Last ':' · STALE ')+ '↓ '+fmt(speed.download_mbps)+' ↑ '+fmt(speed.upload_mbps)+' Mbps · '+eat.format(new Date(speed.measured_at)):(speed?' · Last test failed':o?' · No agent result yet':' · API unavailable'));
 $('speed-launch').textContent='Live speed ↗';
}
async function refresh(){
  if(!token||busy)return;busy=true;$('refresh').disabled=true;
  const [summary,notices,ops]=await Promise.allSettled([api('/noc/summary'),api('/notifications'),api('/ops/overview')]);
  try{
    if(summary.status==='fulfilled'){lastSummary=summary.value;const stamp=Date.parse(lastSummary.generatedAt);lastGood=Number.isFinite(stamp)?stamp:Date.now();$('err').hidden=true;renderSummary(lastSummary);updateTraffic(lastDevices,lastGood);set('updated','Last poll '+eat.format(new Date(lastGood)));}
    else markStale(summary.reason);
    const operations=ops.status==='fulfilled'?ops.value:null;renderOps(operations);lastNotices=notices.status==='fulfilled'?notices.value:null;if(lastNotices&&operations){lastNotices=[...lastNotices,...operations.events.filter(x=>['device','snmp','support'].includes(x.kind)).map(x=>({type:x.kind==='support'?'warn':'bad',text:x.message}))].slice(0,30);}drawAlerts(lastNotices);
  }catch(error){markStale(error);}finally{busy=false;$('refresh').disabled=false;}
}
function syncFullscreen(){const fs=!!document.fullscreenElement;document.body.classList.toggle('kiosk',fs);$('kiosk').innerHTML=fs?'⛶ <span>Exit full screen</span>':'⛶ <span>Big Screen</span>';draw();}
$('kiosk').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else{document.body.classList.toggle('kiosk');$('kiosk').textContent=document.body.classList.contains('kiosk')?'Exit Big Screen':'Big Screen';draw();}}catch{document.body.classList.toggle('kiosk');$('kiosk').textContent=document.body.classList.contains('kiosk')?'Exit Big Screen':'Big Screen';draw();}};
document.addEventListener('fullscreenchange',syncFullscreen);
$('refresh').onclick=refresh;window.addEventListener('resize',draw);
document.querySelectorAll('.rail-link[href^="#"]').forEach(a=>a.onclick=()=>{document.querySelectorAll('.rail-link').forEach(b=>b.classList.toggle('selected',a===b));});
draw();refresh();setInterval(()=>{if(!document.hidden)refresh();},5000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
