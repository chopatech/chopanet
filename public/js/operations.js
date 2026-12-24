'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=v=>{if(!v)return '—';const d=new Date(typeof v==='number'?v:String(v).replace(' ','T')+(String(v).includes('Z')?'':'Z'));return Number.isNaN(+d)?'—':d.toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});};
const val=(v,u='')=>typeof v==='number'&&Number.isFinite(v)?v.toFixed(1)+u:'—';
const pill=(t,k='')=>'<span class="pill '+k+'">'+esc(t)+'</span>';
const status=v=>pill(String(v||'unknown').replace(/_/g,' '),['online','ok','active','resolved','accepted'].includes(v)?'good':['offline','failed','closed','failed_or_unknown'].includes(v)?'bad':['open','stale','in_progress','sending','unknown'].includes(v)?'warn':'');
const empty=(n,msg='No records yet.')=>'<tr><td class="empty" colspan="'+n+'">'+esc(msg)+'</td></tr>';
const payload=f=>Object.fromEntries(new FormData(f));
const btn=(action,id,label,more='')=>'<button type="button" class="button secondary small" data-action="'+action+'" data-id="'+Number(id)+'" '+more+'>'+esc(label)+'</button>';
let role='',current='',D={devices:[],tickets:[],techs:[],stock:{items:[],moves:[]},config:{}},dialogSave=null,loadId=0,loading=0,quality=[],historyId=null;
const isAdmin=()=>['owner','admin'].includes(role),canTech=()=>['owner','admin','manager','technician'].includes(role);
const titles={overview:['ISP Operations','Network, support and equipment overview.'],monitor:['Network Monitoring','SNMP, ping, jitter and packet loss from your local monitoring agent.'],speed:['Live Speed Monitoring','Pima kasi ya Internet na fuatilia connection kiotomatiki.'],support:['Customer Support','Customer complaints, priorities and work orders.'],technicians:['Technician Management','Manage field technicians and their assigned tickets.'],inventory:['Equipment Inventory','Manage assets in stock and track each movement.'],alerts:['SMS & Phone Alerts','Configure office notifications and view provider delivery responses.']};
function notice(t,bad=false){const e=$('notice');e.textContent=t;e.className=bad?'error':'';e.hidden=false;e.scrollIntoView({block:'nearest'});}
function resetNotice(){$('notice').hidden=true;}
function nav(){let page=location.hash.slice(1)||'overview';if(!titles[page]||page==='alerts'&&!isAdmin())page='overview';current=page;document.querySelectorAll('.tab').forEach(e=>e.hidden=e.id!==page);document.querySelectorAll('#nav a').forEach(a=>a.classList.toggle('on',a.hash==='#'+page));$('page-title').textContent=titles[page][0];$('page-desc').textContent=titles[page][1];resetNotice();load();}
async function load(auto=false){
 auto=auto===true;if(auto&&(loading||document.hidden||!current||current==='speed'))return;
 const serial=++loadId,section=current;loading++;
 try{
  if(section==='overview'){const d=await Api.get('/ops/overview');if(serial!==loadId)return;D.config=d.config;renderOverview(d);}
  else if(section==='monitor'){const d=await Api.get('/ops/devices');if(serial!==loadId)return;D.devices=d;renderDevices();if(auto&&historyId&&!$('history-panel').hidden)await history(historyId,false);}
  else if(section==='speed'){const d=await Api.get('/ops/overview');if(serial!==loadId)return;D.config=d.config;D.officeSpeed=d.officeSpeed;renderSpeed();}
  else if(section==='support'||section==='technicians'){const [t,x]=await Promise.all([Api.get('/ops/tickets'),Api.get('/ops/technicians')]);if(serial!==loadId)return;D.tickets=t;D.techs=x;renderTickets();renderTech();}
  else if(section==='inventory'){const d=await Api.get('/ops/stock');if(serial!==loadId)return;D.stock=d;renderStock();}
  else if(section==='alerts'){const [c,d]=await Promise.all([Api.get('/ops/config'),Api.get('/ops/deliveries')]);if(serial!==loadId)return;D.config=c;renderAlertConfig(d,auto);}
 if(serial===loadId) $('ops-live-time').textContent=(current==='speed'?'Ofisi · 10s · ':'Auto · 5s · ')+new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam'});
 }catch(e){if(serial===loadId){$('ops-live-time').textContent='Refresh failed · last data';if(!auto)notice(e.message+(String(e.message).includes('Server error')?' — Apply migration-isp-operations.sql before deployment.':''),true);}}finally{loading--;}
}
function renderOverview(o){
 const ds=o.devices||[],online=ds.filter(d=>d.status==='online').length;
 $('summary').innerHTML=[['Online devices',online+'/'+ds.length,'Latest ICMP samples'],['Open tickets',o.tickets.open,'Support requests'],['Stock items',o.stock.total,'Unique inventory SKUs'],['Low stock',o.stock.low,'At or below threshold']].map(x=>'<article class="metric-card"><small>'+esc(x[0])+'</small><strong>'+esc(x[1])+'</strong><span>'+esc(x[2])+'</span></article>').join('');
 $('recent-devices').innerHTML=ds.length?ds.slice(0,8).map(x=>'<div><span><b>'+esc(x.name)+'</b><br><small class="muted">'+esc(x.kind)+' · '+esc(x.host)+'</small></span>'+status(x.status)+'</div>').join(''):'<p class="empty">No registered devices.</p>';
 $('recent-events').innerHTML=o.events.length?o.events.map(x=>'<div><span>'+esc(x.message)+'</span><small class="muted">'+esc(time(x.created_at))+'</small></div>').join(''):'<p class="empty">No recent events.</p>';
 const c=o.config;$('setup-status').innerHTML=[['Monitoring agent',c.agent_configured?'Token configured':'Not configured'],['LibreSpeed',c.speed_url?'URL configured':'Not configured'],['SMS',c.sms_enabled?'Enabled':'Disabled'],['Telegram',c.telegram_enabled?'Enabled':'Disabled']].map(([k,v])=>'<div><b>'+esc(k)+'</b>'+pill(v,['Enabled','URL configured','Token configured'].includes(v)?'good':'warn')+'</div>').join('');
}
function renderDevices(){
 $('device-list').innerHTML=D.devices.length?D.devices.map(d=>'<tr><td><b>'+esc(d.name)+'</b><small>'+esc(d.kind)+' · '+esc(d.host)+'</small><small>'+esc(d.sysname||'')+' '+esc(d.uptime||'')+'</small></td><td>'+status(d.status)+'</td><td>'+status(d.status==='stale'&&d.snmp?'stale':d.snmp_state)+'</td><td>'+val(d.ping_ms,' ms')+'</td><td>'+val(d.jitter_ms,' ms')+'</td><td>'+val(d.loss_pct,'%')+'</td><td>'+esc(time(d.sampled_at))+'</td><td><div class="actions">'+btn('history',d.id,'History')+(isAdmin()?btn('edit-device',d.id,'Edit')+btn('delete-device',d.id,'Disable'):'')+'</div></td></tr>').join(''):empty(8,'Register a device and start the LAN monitoring agent.');
}
function renderSpeed(){const o=D.officeSpeed;for(const [id,k] of [['office-down','download_mbps'],['office-up','upload_mbps'],['office-ping','ping_ms']])$(id).textContent=o?.status==='ok'?val(o[k]):'—';$('office-speed-time').textContent=o?(Date.now()-o.measured_at<15000?'Latest office test ':'STALE office test ')+o.status+' · '+time(o.measured_at)+' EAT':'Washa monitoring agent ya ofisini kwa vipimo vya 24/7.';const u=D.config.speed_url;const l=$('run-speed');l.hidden=!u;if(u){try{const x=new URL(u);if(x.protocol!=='https:')throw Error();l.href=x.href;}catch{l.hidden=true;}}$('speed-status').textContent=u?'Optional external server configured.':'No optional LibreSpeed server configured.';if(isAdmin())$('speed-form').elements.speed_url.value=u||'';}
function renderTickets(){const filter=$('ticket-filter').value,rows=D.tickets.filter(t=>!filter||t.status===filter);
 $('ticket-list').innerHTML=rows.length?rows.map(t=>'<tr><td><b>'+esc(t.ref)+'</b>'+(t.unread?'<strong style="color:#be123c"> · Mpya</strong>':'')+'<small>'+esc(time(t.created_at))+' · '+esc(t.source)+'</small></td><td>'+esc(t.customer)+'<small>'+esc(t.phone)+'</small></td><td>'+esc(t.subject)+'<small>'+esc(t.priority)+'</small></td><td>'+status(t.status)+'</td><td>'+esc(t.technician||'Unassigned')+'</td><td>'+btn('ticket',t.id,'Manage')+'</td></tr>').join(''):empty(6,'No matching tickets.');
}
function renderTech(){ $('tech-list').innerHTML=D.techs.length?D.techs.map(t=>'<tr><td><b>'+esc(t.name)+'</b></td><td>'+esc(t.phone||'—')+'</td><td>'+esc(t.area||'—')+'</td><td>'+D.tickets.filter(x=>x.tech_id===t.id&&['open','in_progress'].includes(x.status)).length+'</td><td>'+pill(t.active?'Active':'Inactive',t.active?'good':'warn')+'</td><td>'+(canTech()?btn('edit-tech',t.id,'Edit'):'')+'</td></tr>').join(''):empty(6,'No technicians registered.');}
function renderStock(){const {items,moves}=D.stock;
 $('stock-list').innerHTML=items.length?items.map(x=>'<tr><td><b>'+esc(x.name)+'</b><small>'+esc(x.sku)+' · '+esc(x.category)+'</small></td><td>'+esc(x.location||'—')+'</td><td><b>'+esc(x.quantity)+' '+esc(x.unit)+'</b></td><td>'+esc(x.minimum)+'</td><td>'+pill(x.quantity<=x.minimum?'Low stock':'In stock',x.quantity<=x.minimum?'warn':'good')+'</td><td><div class="actions">'+(canTech()?btn('edit-stock',x.id,'Edit')+btn('stock-in',x.id,'+ In')+btn('stock-out',x.id,'− Out'):'')+'</div></td></tr>').join(''):empty(6,'No stock items.');
 $('stock-moves').innerHTML=moves.length?moves.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+pill((x.delta>0?'+':'')+x.delta,x.delta>0?'good':'warn')+'</td><td>'+esc(x.note)+'</td><td>'+esc(x.actor_name||'Staff')+'</td><td>'+esc(time(x.created_at))+'</td></tr>').join(''):empty(5,'No stock movements.');
}
function renderAlertConfig(deliveries,auto=false){const f=$('alerts-form');if(!auto){for(const k of ['sms_user','sms_to','sms_sender','telegram_chat'])f.elements[k].value=D.config[k]||'';for(const k of ['sms_enabled','sms_sandbox','telegram_enabled'])f.elements[k].checked=!!D.config[k];f.elements.sms_api_key.value='';f.elements.telegram_token.value='';}
 $('delivery-list').innerHTML=deliveries.length?deliveries.map(x=>'<tr><td>'+esc(time(x.created_at))+'</td><td>'+esc(x.channel)+'</td><td>'+esc(x.message)+'</td><td>'+status(x.state)+'</td><td>'+esc(x.detail)+'</td></tr>').join(''):empty(5,'No delivery attempts.');
}
function fill(form,data){for(const el of form.elements){if(!el.name)continue;if(el.type==='checkbox')el.checked=!!data[el.name];else el.value=data[el.name]??'';}}
function formHandler(id,handler,clear=true){const f=$(id);f.onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;try{await handler(payload(f),f);if(clear){f.reset();if(f.elements.id)f.elements.id.value='';}notice('Saved successfully.');await load();}catch(err){notice(err.message,true);}finally{submit.disabled=false;}};}
formHandler('device-form',async(b,f)=>{b.snmp=f.elements.snmp.checked;return b.id?Api.put('/ops/devices/'+b.id,b):Api.post('/ops/devices',b);});
formHandler('tech-form',async(b,f)=>{b.active=f.elements.active.checked;return b.id?Api.put('/ops/technicians/'+b.id,b):Api.post('/ops/technicians',b);});
formHandler('stock-form',async b=>{b.minimum=Number(b.minimum);return b.id?Api.put('/ops/stock/'+b.id,b):Api.post('/ops/stock',b);});
formHandler('ticket-form',b=>Api.post('/ops/tickets',b));
formHandler('speed-form',b=>Api.put('/ops/config',b),false);
formHandler('alerts-form',(b,f)=>{for(const k of ['sms_enabled','sms_sandbox','telegram_enabled'])b[k]=f.elements[k].checked;return Api.put('/ops/config',b);},false);
$('rotate').onclick=async()=>{if(!confirm('Generate a new agent token? Existing agents must update their token.'))return;try{const r=await Api.post('/ops/agent-token',{});$('agent-token').value=r.token;$('token-box').hidden=false;notice('Copy the token into the local agent .env file. It will not be shown again.');}catch(e){notice(e.message,true);}};
$('copy-token').onclick=async()=>{try{await navigator.clipboard.writeText($('agent-token').value);notice('Agent token copied.');}catch{notice('Copy the token manually.',true);}};
$('ticket-filter').onchange=renderTickets;$('close-history').onclick=()=>{historyId=null;$('history-panel').hidden=true;};
function dialog(title,html,save){$('dialog-title').textContent=title;$('dialog-body').innerHTML=html;dialogSave=save;$('dialog').showModal();}
$('dialog-close').onclick=()=>$('dialog').close();
$('dialog-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await dialogSave(payload(e.currentTarget));$('dialog').close();notice('Saved successfully.');await load();}catch(err){notice(err.message,true);$('dialog').close();}finally{b.disabled=false;}};
function drawQuality(){const c=$('quality-chart'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr);const max=Math.max(10,...quality.flatMap(x=>[x.ping_ms||0,x.jitter_ms||0])),l=44,r=12,t=12,b=25,pw=w-l-r,ph=h-t-b;ctx.font='11px system-ui';ctx.textAlign='right';for(let i=0;i<=4;i++){const y=t+ph*(1-i/4);ctx.strokeStyle='#dde7f1';ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(w-r,y);ctx.stroke();ctx.fillStyle='#64748b';ctx.fillText((max*i/4).toFixed(0),l-5,y+3);}for(const [k,color] of [['ping_ms','#1747b7'],['jitter_ms','#008575']]){ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2;ctx.beginPath();let started=false;quality.forEach((x,i)=>{if(x[k]===null){started=false;return;}const px=l+pw*(quality.length<2?.5:i/(quality.length-1)),py=t+ph*(1-x[k]/max);if(!started){ctx.moveTo(px,py);started=true;}else ctx.lineTo(px,py);});ctx.stroke();if(quality.length===1&&quality[0][k]!=null){ctx.beginPath();ctx.arc(l+pw/2,t+ph*(1-quality[0][k]/max),3,0,Math.PI*2);ctx.fill();}}}
async function history(id,scroll=true){historyId=id;const samples=await Api.get('/ops/devices/'+id+'/history');if(current!=='monitor'||historyId!==id)return;quality=samples;$('history-title').textContent='Quality history · '+(D.devices.find(x=>x.id===id)?.name||'Device');$('quality-list').innerHTML=quality.length?[...quality].reverse().slice(0,15).map(x=>'<tr><td>'+esc(time(x.sampled_at))+'</td><td>'+val(x.ping_ms,' ms')+'</td><td>'+val(x.jitter_ms,' ms')+'</td><td>'+val(x.loss_pct,'%')+'</td><td>'+status(x.snmp_state)+'</td></tr>').join(''):empty(5,'No samples received yet.');$('history-panel').hidden=false;drawQuality();if(scroll)$('history-panel').scrollIntoView({behavior:'smooth',block:'start'});}
window.addEventListener('resize',drawQuality);
document.addEventListener('click',async e=>{
 const a=e.target.closest('[data-action]'),test=e.target.closest('[data-test]');
 if(test){if(!confirm('Send a test message to the saved office destination? Live SMS can incur charges.'))return;test.disabled=true;try{const r=await Api.post('/ops/test-notification',{channel:test.dataset.test});notice(r.detail);}catch(err){notice(err.message,true);}finally{test.disabled=false;}return;}
 if(!a)return;const id=+a.dataset.id,action=a.dataset.action;
 try{
  if(action==='history')await history(id);
  if(action==='edit-device'){fill($('device-form'),D.devices.find(x=>x.id===id));$('device-form').scrollIntoView({behavior:'smooth'});}
  if(action==='delete-device'&&confirm('Disable monitoring for this device?')){await Api.del('/ops/devices/'+id);notice('Device disabled.');load();}
  if(action==='edit-tech'){fill($('tech-form'),D.techs.find(x=>x.id===id));$('tech-form').scrollIntoView({behavior:'smooth'});}
  if(action==='edit-stock'){fill($('stock-form'),D.stock.items.find(x=>x.id===id));$('stock-form').scrollIntoView({behavior:'smooth'});}
  if(action==='stock-in'||action==='stock-out'){const item=D.stock.items.find(x=>x.id===id),sgn=action==='stock-in'?1:-1;dialog((sgn===1?'Stock In · ':'Stock Out · ')+item.name,'<label>Quantity<input name="quantity" type="number" min="1" max="1000000" required></label><label>Reason / destination<input name="note" maxlength="180" required></label>',b=>Api.post('/ops/stock/'+id+'/move',{delta:sgn*Number(b.quantity),note:b.note}));}
  if(action==='ticket'){const t=D.tickets.find(x=>x.id===id);dialog(t.ref,'<p><b>'+esc(t.customer)+' · '+esc(t.phone)+'</b><br>'+esc(t.subject)+'<br>'+esc(t.body)+'</p><label>Status<select name="status">'+['open','in_progress','resolved','closed'].map(x=>'<option '+(t.status===x?'selected':'')+' value="'+x+'">'+x.replace('_',' ')+'</option>').join('')+'</select></label><label>Priority<select name="priority">'+['low','normal','urgent'].map(x=>'<option '+(t.priority===x?'selected':'')+'>'+x+'</option>').join('')+'</select></label><label>Assigned technician<select name="tech_id"><option value="">Unassigned</option>'+D.techs.filter(x=>x.active).map(x=>'<option '+(x.id===t.tech_id?'selected':'')+' value="'+x.id+'">'+esc(x.name)+'</option>').join('')+'</select></label><label>Resolution / staff notes<textarea name="notes" rows="4" maxlength="2000">'+esc(t.notes)+'</textarea></label>',b=>Api.put('/ops/tickets/'+id,{...b,tech_id:b.tech_id?+b.tech_id:null}));
   if(t.unread){
    await Api.post('/ops/tickets/'+id+'/read',{});
    const row=D.tickets.find(x=>x.id===id);
    if(row){row.unread=0;renderTickets();}
   }
  }
 }catch(err){notice(err.message,true);}
});
$('refresh').onclick=load;window.addEventListener('hashchange',nav);
(async()=>{if(!localStorage.getItem('chopa_token')){location.replace('login.html');return;}try{const u=await Api.get('/auth/me');role=u.user.role;document.querySelectorAll('[data-admin]').forEach(e=>e.hidden=!isAdmin());document.querySelectorAll('[data-tech]').forEach(e=>e.hidden=!canTech());nav();}catch(e){notice(e.message,true);}})();

setInterval(()=>{void load(true);},5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load(true);});
