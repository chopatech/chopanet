import {notifyTopology} from './topology-live.js';
// ChopaNet Operations: D1-backed office modules and local monitoring relay.
// No SNMP/ICMP from the edge; probes run only on authorized LAN hosts via our agent.
export function operations(H) {
const {J,E,first,all,run,sha,encrypt,decrypt,rand,hex,phoneTZ,str}=H;
const ADM=['owner','admin'], OPS=['owner','admin','manager','technician','cashier'], TECH=['owner','admin','manager','technician'];
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max?v:null;
const metric=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
const s=(v,max=250)=>typeof v==='string'?v.trim().slice(0,max):'';
const requireText=(v,max)=>str(v,1,max);
const mask=p=>String(p||'').replace(/(?:\+?255[67]\d{8}|0[67]\d{8})/g,v=>v.slice(0,3)+'••••'+v.slice(-3));
const safeNetHost=v=>typeof v==='string'&&v.length<=253&&/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(v)&&!v.includes('..');
const utc=()=>new Date().toISOString();
const validURL=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&u.hostname&&u.href.length<=500?u.href:null;}catch{return null;}};
const config=async(env,org)=>{await run(env,'INSERT OR IGNORE INTO ops_config(org_id) VALUES(?)',org);return first(env,'SELECT * FROM ops_config WHERE org_id=?',org);};
const publicConfig=c=>({speed_url:c?.speed_url||'',agent_configured:!!c?.agent_hash,sms_enabled:!!c?.sms_enabled,sms_user:c?.sms_user||'',sms_configured:!!c?.sms_secret,sms_to:c?.sms_to||'',sms_sender:c?.sms_sender||'',sms_sandbox:!!c?.sms_sandbox,telegram_enabled:!!c?.telegram_enabled,telegram_configured:!!c?.telegram_secret,telegram_chat:c?.telegram_chat||''});
const event=async(env,org,key,kind,msg)=>run(env,'INSERT OR IGNORE INTO ops_events(org_id,event_key,kind,message) VALUES(?,?,?,?)',org,key,kind,msg);
const stateOf=d=>!d.sampled_at?'unknown':Date.now()-d.sampled_at>180000?'stale':d.status;
async function overview({env,user}){
 const org=user.org,c=await config(env,org);
 const devices=(await all(env,'SELECT * FROM ops_devices WHERE org_id=? AND active=1 ORDER BY kind,name',org)).map(d=>({...d,status:stateOf(d)}));
 const tickets=await first(env,"SELECT COUNT(*) total,SUM(CASE WHEN status IN ('open','in_progress') THEN 1 ELSE 0 END) open FROM ops_tickets WHERE org_id=?",org);
 const stock=await first(env,'SELECT COUNT(*) total,SUM(CASE WHEN quantity<=minimum THEN 1 ELSE 0 END) low FROM ops_stock WHERE org_id=?',org);
 const notices=await all(env,"SELECT kind,message,created_at FROM ops_events WHERE org_id=? AND event_key NOT LIKE 'browser-speed:%' AND created_at>=datetime('now','-1 day') ORDER BY id DESC LIMIT 15",org);
 const officeSpeed=await first(env,'SELECT status,measured_at,download_mbps,upload_mbps,ping_ms,jitter_ms FROM ops_speed_results WHERE org_id=? ORDER BY measured_at DESC LIMIT 1',org);
 return J({officeSpeed,config:{speed_url:c.speed_url,agent_configured:!!c.agent_hash,sms_enabled:!!c.sms_enabled,telegram_enabled:!!c.telegram_enabled},devices,tickets:{total:tickets.total,open:tickets.open||0},stock:{total:stock.total,low:stock.low||0},events:notices.map(v=>({...v,message:mask(v.message)}))});
}
async function configGet({env,user}){return J(publicConfig(await config(env,user.org)));}
async function configSet({env,user,body:b}){
 if(!b||typeof b!=='object')return E('Invalid input');
 const c=await config(env,user.org),oldSms=c.sms_enabled,oldTelegram=c.telegram_enabled;
 if(b.speed_url!==undefined){const v=s(b.speed_url,500);if(v&&!validURL(v))return E('Speed Test URL must use HTTPS');c.speed_url=v?validURL(v):'';}
 if(b.sms_user!==undefined)c.sms_user=s(b.sms_user,100);
 if(b.sms_to!==undefined){const p=phoneTZ(b.sms_to);if(b.sms_to&&!p)return E('Enter a valid Tanzanian office phone');c.sms_to=p||'';}
 if(b.sms_sender!==undefined)c.sms_sender=s(b.sms_sender,11);
 if(b.sms_api_key!==undefined&&s(b.sms_api_key,1000))c.sms_secret=await encrypt(env,s(b.sms_api_key,1000));
 if(b.telegram_token!==undefined&&s(b.telegram_token,200)){
   if(!/^\d+:[\w-]+$/.test(s(b.telegram_token,200)))return E('Invalid Telegram bot token');c.telegram_secret=await encrypt(env,s(b.telegram_token,200));}
 if(b.telegram_chat!==undefined){const v=s(b.telegram_chat,100);if(v&&!/^-?\d+$/.test(v))return E('Use a numeric Telegram chat ID');c.telegram_chat=v;}
 if(b.sms_enabled!==undefined)c.sms_enabled=b.sms_enabled===true?1:0;
 if(b.sms_sandbox!==undefined)c.sms_sandbox=b.sms_sandbox===true?1:0;
 if(b.telegram_enabled!==undefined)c.telegram_enabled=b.telegram_enabled===true?1:0;
 if(c.sms_enabled&&(!c.sms_user||!c.sms_to||!c.sms_secret||(!c.sms_sandbox&&!c.sms_sender)))return E('Complete the SMS settings, including Sender ID for live mode.');
 if(c.telegram_enabled&&(!c.telegram_chat||!c.telegram_secret))return E('Complete Telegram settings.');
 const reset=(!oldSms&&c.sms_enabled)||(!oldTelegram&&c.telegram_enabled);
 await run(env,`UPDATE ops_config SET speed_url=?,sms_enabled=?,sms_user=?,sms_secret=?,sms_to=?,sms_sender=?,sms_sandbox=?,telegram_enabled=?,telegram_secret=?,telegram_chat=?,alert_since=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE alert_since END WHERE org_id=?`,c.speed_url,c.sms_enabled,c.sms_user,c.sms_secret,c.sms_to,c.sms_sender,c.sms_sandbox,c.telegram_enabled,c.telegram_secret,c.telegram_chat,reset?1:0,user.org);
 return J(publicConfig(c));
}
async function rotate({env,user}){await config(env,user.org);const token=hex(rand(32));await run(env,'UPDATE ops_config SET agent_hash=? WHERE org_id=?',await sha(token),user.org);return J({token});}
async function agentAuth(req,env){const t=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');if(!/^[a-f0-9]{64}$/.test(t))return null;return first(env,'SELECT org_id FROM ops_config WHERE agent_hash=?',await sha(t));}
async function agentTargets({req,env}){const a=await agentAuth(req,env);if(!a)return E('Unauthorized agent',401);return J({devices:await all(env,'SELECT id,name,kind,host,snmp FROM ops_devices WHERE org_id=? AND active=1 ORDER BY id LIMIT 200',a.org_id)});}
async function agentReport({req,env,body:b,ctx}){
 const a=await agentAuth(req,env);if(!a)return E('Unauthorized agent',401);
 if(!Array.isArray(b?.samples)||b.samples.length>8)return E('Invalid sample list');
 const now=Date.now();let count=0;
 for(const x of b.samples){
   if(!x||!Number.isInteger(x.id))continue;
   const d=await first(env,'SELECT * FROM ops_devices WHERE id=? AND org_id=? AND active=1',x.id,a.org_id);if(!d)continue;

   if(x.host!==undefined&&x.host!==d.host)continue;
   const ping=metric(x.ping_ms,60000),jitter=metric(x.jitter_ms,60000),loss=metric(x.loss_pct,100);
   const status=loss===null?'unknown':loss===100?'offline':'online',snmp=!d.snmp?'disabled':x.snmp_state==='ok'?'ok':x.snmp_state==='failed'?'failed':'unknown';
   if(d.sampled_at&&now-d.sampled_at<3000&&status===d.status)continue;
   await env.DB.batch([
    env.DB.prepare('UPDATE ops_devices SET status=?,sampled_at=?,ping_ms=?,jitter_ms=?,loss_pct=?,snmp_state=?,sysname=?,uptime=?,note=? WHERE org_id=? AND id=?').bind(status,now,ping,jitter,loss,snmp,s(x.sysname,120),s(x.uptime,120),s(x.note,200),a.org_id,d.id),
    env.DB.prepare('INSERT INTO ops_samples(org_id,device_id,sampled_at,ping_ms,jitter_ms,loss_pct,snmp_state,status) SELECT ?,?,?,?,?,?,?,? WHERE ?=1 OR NOT EXISTS (SELECT 1 FROM ops_samples WHERE org_id=? AND device_id=? AND sampled_at>?)').bind(a.org_id,d.id,now,ping,jitter,loss,snmp,status,status!==d.status||snmp!==d.snmp_state?1:0,a.org_id,d.id,now-30000)
   ]);
   if((d.kind==='ap'||d.kind==='router')&&(status!==d.status||!d.sampled_at||now-d.sampled_at>30000))ctx.waitUntil(notifyTopology(env,a.org_id,d.kind==='ap'?{id:d.id,status,at:now}:null));
   if(status==='offline'&&d.status!=='offline')await event(env,a.org_id,'device-down:'+d.id+':'+now,'device','Network alert: '+d.name+' failed ICMP probe.');
   if(status==='online'&&(d.status==='offline'||(d.sampled_at&&now-d.sampled_at>180000)))await event(env,a.org_id,'device-up:'+d.id+':'+now,'device',d.name+' recovered (ICMP).');
   if(snmp==='failed'&&d.snmp_state!=='failed')await event(env,a.org_id,'snmp:'+d.id+':'+now,'snmp','SNMP unavailable: '+d.name);
   count++;
 }
 return J({accepted:count,received_at:utc()});
}
// Optional link-state input for a trusted switch/controller adapter.
async function apLink({req,env,body:b,ctx}){
 const a=await agentAuth(req,env);if(!a)return E('Unauthorized agent',401);
 if(!['connected','disconnected'].includes(b?.state))return E('Invalid AP event');
 let id=b.id;
 if(id==null&&typeof b.host==='string'){
   const host=b.host.trim();
   if(!safeNetHost(host))return E('Invalid host');
   const matches=await all(env,"SELECT id FROM ops_devices WHERE org_id=? AND kind='ap' AND host=? AND active=1",a.org_id,host);
   if(matches.length>1)return E('Use the AP ID',409);
   id=matches[0]?.id;
   // New devices can only join from an explicitly approved management /24.
   if(!id&&b.state==='connected'){
     const parts=host.split('.');
     const privateIP=parts.length===4&&parts.every(x=>String(+x)===x&&Number.isInteger(+x)&&+x>=0&&+x<=255)
       &&+parts[3]>0&&+parts[3]<255&&(parts[0]==='10'||host.startsWith('192.168.')||(parts[0]==='172'&&+parts[1]>=16&&+parts[1]<=31));
     const allowed=String(env.AP_JOIN_NETWORKS||'').split(',').map(x=>x.trim());
     if(!privateIP||!allowed.includes(a.org_id+'@'+parts.slice(0,3).join('.')+'.0/24'))return E('AP not registered',404);
     const name=requireText(b.name,80);
     if(!name)return E('AP name required');
     const inserted=await run(env,`INSERT INTO ops_devices(org_id,name,kind,host,snmp)
       SELECT ?,?,'ap',?,0 WHERE NOT EXISTS(SELECT 1 FROM ops_devices WHERE org_id=? AND host=?)
       AND (SELECT COUNT(*) FROM ops_devices WHERE org_id=? AND active=1)<200`,a.org_id,name,host,a.org_id,host,a.org_id);
     if(!inserted.meta.changes)return E('Check target inventory and capacity',409);
     id=inserted.meta.last_row_id;
   }
 }
 if(!Number.isSafeInteger(id)||id<=0)return E('Invalid AP ID');
 const d=await first(env,"SELECT id,name,status,sampled_at FROM ops_devices WHERE org_id=? AND id=? AND kind='ap' AND active=1",a.org_id,id);
 if(!d)return E('AP not found',404);
 const now=Date.now(),status=b.state==='connected'?'online':'offline';
 const updated=await run(env,"UPDATE ops_devices SET status=?,sampled_at=?,ping_ms=NULL,jitter_ms=NULL,loss_pct=NULL,note=? WHERE org_id=? AND id=? AND active=1 AND kind='ap' AND (sampled_at IS NULL OR sampled_at<=?)",status,now,'AP link: '+b.state,a.org_id,d.id,now);
 if(updated.meta.changes&&status!==d.status){
   ctx.waitUntil(notifyTopology(env,a.org_id,{id:d.id,status,at:now,link:true}));
   await event(env,a.org_id,'ap-link:'+d.id+':'+now+':'+status,'device',d.name+' · '+b.state);
 }
 return J({ok:true,id:d.id,status});
}
async function speedHistory({env,user}){
 return J((await all(env,'SELECT status,measured_at,download_mbps,upload_mbps,ping_ms,jitter_ms FROM ops_speed_results WHERE org_id=? ORDER BY measured_at DESC LIMIT 96',user.org)).reverse());
}
async function agentSpeed({req,env,body:b}){
 const a=await agentAuth(req,env);if(!a)return E('Unauthorized agent',401);
 if(!['ok','failed'].includes(b?.status))return E('Invalid speed result');
 const d=metric(b.download_mbps,100000),u=metric(b.upload_mbps,100000),p=metric(b.ping_ms,60000),j=metric(b.jitter_ms,60000);
 if(b.status==='ok'&&[d,u,p,j].some(v=>v===null))return E('Missing measured speed values');
 const now=Date.now();
 const inserted=await run(env,'INSERT INTO ops_speed_results(org_id,measured_at,status,download_mbps,upload_mbps,ping_ms,jitter_ms) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM ops_speed_results WHERE org_id=? AND measured_at>?)',a.org_id,now,b.status,b.status==='ok'?d:null,b.status==='ok'?u:null,b.status==='ok'?p:null,b.status==='ok'?j:null,a.org_id,now-3000);
 return inserted.meta.changes?J({ok:true}):E('Speed report too frequent',429);
}
async function deviceList({env,user}){return J((await all(env,'SELECT * FROM ops_devices WHERE org_id=? AND active=1 ORDER BY name',user.org)).map(d=>({...d,status:stateOf(d)})));}
async function deviceSave({env,user,body:b,params,ctx}){
 const name=requireText(b?.name,80),kind=b?.kind,host=s(b?.host,253);
 if(!name||!['olt','ap','switch','router','wan','other'].includes(kind)||!safeNetHost(host))return E('Enter a name, device type and IP/hostname (no URL).');
 if(params[0]){
  const x=await run(env,"UPDATE ops_devices SET name=?,kind=?,host=?,snmp=?,status='unknown',sampled_at=NULL,ping_ms=NULL,jitter_ms=NULL,loss_pct=NULL,snmp_state='unknown',sysname='',uptime='',note='' WHERE id=? AND org_id=? AND active=1",name,kind,host,b.snmp===true?1:0,+params[0],user.org);if(x.meta.changes)ctx.waitUntil(notifyTopology(env,user.org));return x.meta.changes?J({ok:true}):E('Not found',404);
 }
 const n=await first(env,'SELECT COUNT(*) n FROM ops_devices WHERE org_id=? AND active=1',user.org);if(n.n>=200)return E('Maximum 200 active monitoring targets');
 await run(env,'INSERT INTO ops_devices(org_id,name,kind,host,snmp) VALUES(?,?,?,?,?)',user.org,name,kind,host,b.snmp===true?1:0);ctx.waitUntil(notifyTopology(env,user.org));return J({ok:true},201);
}
async function deviceDelete({env,user,params,ctx}){const r=await run(env,'UPDATE ops_devices SET active=0 WHERE org_id=? AND id=?',user.org,+params[0]);if(r.meta.changes)ctx.waitUntil(notifyTopology(env,user.org));return r.meta.changes?J({ok:true}):E('Not found',404);}
async function samples({env,user,params}){const id=+params[0],latest=await first(env,'SELECT sampled_at,ping_ms,jitter_ms,loss_pct,status,snmp_state FROM ops_devices WHERE org_id=? AND id=? AND active=1',user.org,id);if(!latest)return E('Not found',404);const rows=(await all(env,'SELECT sampled_at,ping_ms,jitter_ms,loss_pct,status,snmp_state FROM ops_samples WHERE org_id=? AND device_id=? ORDER BY sampled_at DESC LIMIT 120',user.org,id)).reverse();if(latest.sampled_at&&latest.sampled_at>(rows.at(-1)?.sampled_at||0))rows.push(latest);return J(rows.slice(-120));}
async function techList({env,user}){return J(await all(env,'SELECT * FROM ops_techs WHERE org_id=? ORDER BY active DESC,name',user.org));}
async function techSave({env,user,body:b,params}){
 const name=requireText(b?.name,80),ph=b?.phone?phoneTZ(b.phone):'',area=s(b?.area,80);if(!name||ph===null)return E('Enter name and valid phone');
 if(params[0]){const r=await run(env,'UPDATE ops_techs SET name=?,phone=?,area=?,active=? WHERE org_id=? AND id=?',name,ph,area,b.active===false?0:1,user.org,+params[0]);return r.meta.changes?J({ok:true}):E('Not found',404);}
 await run(env,'INSERT INTO ops_techs(org_id,name,phone,area) VALUES(?,?,?,?)',user.org,name,ph,area);return J({ok:true},201);
}
// Upgrade existing databases on first use. Reads are scoped to the signed-in staff member.
async function withReads(env,query){
 try{return await query();}catch(e){
  if(!/no such table:\s*(?:main\.)?ops_ticket_reads\b/i.test(e.message))throw e;
  await run(env,`CREATE TABLE IF NOT EXISTS ops_ticket_reads (
 org_id INTEGER NOT NULL, user_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL,
 PRIMARY KEY(org_id,user_id,ticket_id),
 FOREIGN KEY(ticket_id) REFERENCES ops_tickets(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
)`);
  return query();
 }
}
const unseen=`t.source='portal' AND t.status IN ('open','in_progress') AND NOT EXISTS (
 SELECT 1 FROM ops_ticket_reads r WHERE r.org_id=t.org_id AND r.user_id=? AND r.ticket_id=t.id)`;
async function supportAlert(env,user){
 if(!OPS.includes(user.role))return null;
 const row=await withReads(env,()=>first(env,`SELECT COUNT(*) n, MAX(t.id) latest FROM ops_tickets t WHERE t.org_id=? AND ${unseen}`,user.org,user.id));
 if(!row.n)return null;
 return {go:'support',type:'warn',count:row.n,latest:row.latest,text:'Customer Support · '+(row.n===1?'Lalamiko 1 halijasomwa':'Malalamiko '+row.n+' hayajasomwa')};
}
async function readTicket({env,user,params}){
 const id=Number(params[0]);
 const ticket=await first(env,"SELECT id FROM ops_tickets WHERE org_id=? AND id=? AND source='portal'",user.org,id);
 if(!ticket)return E('Ticket not found',404);
 await withReads(env,()=>run(env,'INSERT OR IGNORE INTO ops_ticket_reads(org_id,user_id,ticket_id) VALUES(?,?,?)',user.org,user.id,id));
 return J({ok:true});
}
async function ticketList({env,user}){return J(await withReads(env,()=>all(env,`SELECT (${unseen}) unread,t.id,t.ref,t.customer,t.phone,t.subject,t.body,t.status,t.priority,t.tech_id,t.created_at,t.updated_at,t.notes,t.source,x.name technician FROM ops_tickets t LEFT JOIN ops_techs x ON x.id=t.tech_id AND x.org_id=t.org_id WHERE t.org_id=? ORDER BY unread DESC,t.id DESC LIMIT 500`,user.id,user.org)));}
async function createTicket(env,org,router,b,source,ipHash=''){
 const customer=requireText(b?.customer,80),ph=phoneTZ(b?.phone),subject=requireText(b?.subject,100),body=requireText(b?.body,1500);
 if(!customer||!ph||!subject||!body)return E('Enter name, Tanzanian phone, subject and description.');
 const ref='SUP-'+hex(rand(6)).toUpperCase();
 await run(env,'INSERT INTO ops_tickets(org_id,router_id,ref,customer,phone,subject,body,priority,source,ip_hash) VALUES(?,?,?,?,?,?,?,?,?,?)',org,router,ref,customer,ph,subject,body,source==='office'&&['low','normal','urgent'].includes(b.priority)?b.priority:'normal',source,ipHash);
 await event(env,org,'ticket:'+ref,'support','New support ticket '+ref+' · '+mask(ph));
 return J({ok:true,reference:ref},201);
}
async function officeTicket({env,user,body}){return createTicket(env,user.org,null,body,'office');}
async function publicTicket({env,req,body:b,params}){
 const router=await first(env,'SELECT id,org_id FROM routers WHERE id=?',+params[0]);if(!router)return E('Unknown hotspot',404);
 const p=phoneTZ(b?.phone);if(!p)return E('Weka namba sahihi ya simu.');
 const ipHash=await sha((env.JWT_SECRET||'')+'|'+(req.headers.get('CF-Connecting-IP')||'unknown'));
 const count=await first(env,"SELECT COUNT(*) n FROM ops_tickets WHERE org_id=? AND source='portal' AND created_at>=datetime('now','-15 minutes') AND (phone=? OR ip_hash=?)",router.org_id,p,ipHash);
 const cap=await first(env,"SELECT COUNT(*) n FROM ops_tickets WHERE org_id=? AND source='portal' AND created_at>=datetime('now','-15 minutes')",router.org_id);
 if(count.n>=3||cap.n>=40)return E('Maombi mengi, subiri dakika 15.',429);
 return createTicket(env,router.org_id,router.id,b,'portal',ipHash);
}
async function ticketUpdate({env,user,body:b,params}){
 if(!b||!['open','in_progress','resolved','closed'].includes(b.status)||!['low','normal','urgent'].includes(b.priority))return E('Invalid ticket state');
 let tech=null;if(b.tech_id!==null&&b.tech_id!==undefined&&b.tech_id!==''){tech=integer(b.tech_id,1,2147483647);if(!tech||!await first(env,'SELECT id FROM ops_techs WHERE id=? AND org_id=? AND active=1',tech,user.org))return E('Invalid technician');}
 const r=await run(env,'UPDATE ops_tickets SET status=?,priority=?,tech_id=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE org_id=? AND id=?',b.status,b.priority,tech,s(b.notes,2000),user.org,+params[0]);return r.meta.changes?J({ok:true}):E('Not found',404);
}
async function stockList({env,user}){return J({items:await all(env,'SELECT * FROM ops_stock WHERE org_id=? ORDER BY name',user.org),moves:await all(env,'SELECT m.*,i.name,u.name actor_name FROM ops_stock_moves m JOIN ops_stock i ON i.id=m.stock_id AND i.org_id=m.org_id LEFT JOIN users u ON u.id=m.actor AND u.org_id=m.org_id WHERE m.org_id=? ORDER BY m.id DESC LIMIT 50',user.org)});}
async function stockSave({env,user,body:b,params}){
 const name=requireText(b?.name,100),sku=requireText(b?.sku,50),category=requireText(b?.category,50),minimum=integer(b?.minimum,0,1000000),unit=s(b?.unit,20)||'pcs';if(!name||!sku||!category||minimum===null)return E('Enter item name, SKU, category and valid minimum stock');
 try{if(params[0]){const r=await run(env,'UPDATE ops_stock SET name=?,sku=?,category=?,minimum=?,unit=?,location=? WHERE org_id=? AND id=?',name,sku,category,minimum,unit,s(b.location,100),user.org,+params[0]);return r.meta.changes?J({ok:true}):E('Not found',404);}
 await run(env,'INSERT INTO ops_stock(org_id,name,sku,category,minimum,unit,location) VALUES(?,?,?,?,?,?,?)',user.org,name,sku,category,minimum,unit,s(b.location,100));return J({ok:true},201);}catch(e){if(/UNIQUE/i.test(e.message))return E('SKU already exists',409);throw e;}
}
async function stockMove({env,user,body:b,params}){
 const delta=integer(b?.delta,-1000000,1000000),note=requireText(b?.note,180),id=+params[0];if(!delta||!note)return E('Enter stock in/out quantity and reason');
 // A single INSERT triggers a guarded stock update in D1, so no negative stock or unmatched moves.
 try{const r=await run(env,'INSERT INTO ops_stock_moves(org_id,stock_id,delta,note,actor) SELECT org_id,id,?,?,? FROM ops_stock WHERE org_id=? AND id=?',delta,note,user.id,user.org,id);return r.meta.changes?J({ok:true}):E('Not found',404);}catch(e){if(/stock quantity/i.test(e.message))return E('Insufficient stock or quantity exceeds limit',409);throw e;}
}
async function channelSend(env,c,channel,msg){
 if(channel==='sms'){
  if(!c.sms_secret||!c.sms_user||!c.sms_to)throw Error('SMS not configured');
  const endpoint=c.sms_sandbox?'https://api.sandbox.africastalking.com/version1/messaging':'https://api.africastalking.com/version1/messaging';
  const form=new URLSearchParams({username:c.sms_user,to:'+'+c.sms_to,message:msg});if(c.sms_sender)form.set('from',c.sms_sender);
  const r=await fetch(endpoint,{method:'POST',headers:{apiKey:await decrypt(env,c.sms_secret),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:form,redirect:'manual',signal:AbortSignal.timeout(8000)});
  const d=await r.json().catch(()=>null);const ok=d?.SMSMessageData?.Recipients?.some(x=>Number(x.statusCode)===101||Number(x.statusCode)===102||String(x.status).toLowerCase()==='success');
  if(!r.ok||!ok)throw Error('SMS provider did not accept request (HTTP '+r.status+')');return 'Accepted by SMS gateway; delivery not confirmed';
 }
 if(!c.telegram_secret||!c.telegram_chat)throw Error('Telegram not configured');
 const bot=await decrypt(env,c.telegram_secret);
 if(!/^\d+:[\w-]+$/.test(bot))throw Error('Invalid Telegram token');
 const r=await fetch('https://api.telegram.org/bot'+bot+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:c.telegram_chat,text:msg}),redirect:'manual',signal:AbortSignal.timeout(8000)});
 const d=await r.json().catch(()=>null);if(!r.ok||!d?.ok)throw Error('Telegram did not accept request (HTTP '+r.status+')');return 'Accepted by Telegram; phone push depends on app settings';
}
async function channelTest({env,user,body:b}){
 const c=await config(env,user.org),channel=b?.channel;if(!['sms','telegram'].includes(channel))return E('Invalid notification channel');
 // Restrict test to once per minute per organization.
 const k='test:'+channel+':'+Math.floor(Date.now()/60000),row=await event(env,user.org,k,'test','ChopaNet notification test');
 if(!row.meta.changes)return E('Wait one minute before another test',429);
 try{return J({ok:true,detail:await channelSend(env,c,channel,'ChopaNet: office notification test. No customer data.')});}catch{return E('Provider could not accept the test. Verify credentials, account balance and recipient.',502);}
}
async function deliveries({env,user}){return J(await all(env,'SELECT d.channel,d.state,d.detail,d.created_at,e.kind,e.message FROM ops_delivery d JOIN ops_events e ON e.id=d.event_id AND e.org_id=d.org_id WHERE d.org_id=? ORDER BY d.id DESC LIMIT 100',user.org));}
async function tick(env){
 // Graceful on existing installs where the optional migration has not yet been run.
 await run(env,"UPDATE ops_delivery SET state='failed_or_unknown',detail='Interrupted before acceptance was recorded; verify with provider before retry.' WHERE state='sending' AND created_at<datetime('now','-5 minutes')");
 const configs=await all(env,'SELECT * FROM ops_config WHERE sms_enabled=1 OR telegram_enabled=1 ORDER BY org_id LIMIT 25');
 for(const c of configs){
   const stale=await all(env,"SELECT d.id,d.name,d.sampled_at FROM ops_devices d WHERE d.org_id=? AND d.active=1 AND d.sampled_at IS NOT NULL AND d.sampled_at<? AND NOT EXISTS(SELECT 1 FROM ops_events e WHERE e.org_id=d.org_id AND e.event_key='stale:'||d.id||':'||d.sampled_at) ORDER BY d.id LIMIT 4",c.org_id,Date.now()-180000);
   for(const d of stale)await event(env,c.org_id,'stale:'+d.id+':'+d.sampled_at,'device','Monitoring stale: '+d.name+' · no agent data for over 3 minutes. Check WAN, agent and power.');
   const failed=await all(env,"SELECT p.id,p.phone,p.amount,p.reference FROM payments p WHERE p.org_id=? AND p.status='failed' AND p.created_at>=datetime('now','-1 day') AND p.created_at>=? AND NOT EXISTS(SELECT 1 FROM ops_events e WHERE e.org_id=p.org_id AND e.event_key='payment:'||p.id) ORDER BY p.id LIMIT 8",c.org_id,c.alert_since);
   for(const p of failed)await event(env,c.org_id,'payment:'+p.id,'payment','Payment failed · '+mask(p.phone)+' · TSh '+p.amount+' · '+p.reference);
   // Group at most four events into one outbound notification per channel / cron.
   for(const channel of ['sms','telegram']){
    if(!c[channel+'_enabled'])continue;
    const pending=await all(env,"SELECT e.* FROM ops_events e WHERE e.org_id=? AND e.kind!='test' AND e.created_at>=? AND e.created_at>=datetime('now','-1 day') AND NOT EXISTS(SELECT 1 FROM ops_delivery d WHERE d.event_id=e.id AND d.org_id=e.org_id AND d.channel=?) ORDER BY e.id LIMIT 4",c.org_id,c.alert_since,channel);
    const claimed=[];
    for(const e of pending){const r=await run(env,"INSERT OR IGNORE INTO ops_delivery(org_id,event_id,channel,state) VALUES(?,?,?,'sending')",c.org_id,e.id,channel);if(r.meta.changes)claimed.push(e);}
    if(!claimed.length)continue;
    const message='ChopaNet alerts ('+claimed.length+'): '+claimed.map(e=>e.message).join('\n').slice(0,channel==='sms'?1000:3500);
    let state='accepted',detail;try{detail=await channelSend(env,c,channel,message);}catch{state='failed_or_unknown';detail='Provider error/timeout. Check account or use the test button. No automatic retry to avoid duplicate charges/messages.';}
    for(const e of claimed)await run(env,'UPDATE ops_delivery SET state=?,detail=? WHERE org_id=? AND event_id=? AND channel=?',state,detail,c.org_id,e.id,channel);
   }
 }
 // bounded history, keep latest measurements on device itself
 await run(env,'DELETE FROM ops_samples WHERE sampled_at<?',Date.now()-7*86400000);
 await run(env,'DELETE FROM ops_speed_results WHERE measured_at<?',Date.now()-30*86400000);
 await run(env,"DELETE FROM ops_events WHERE event_key LIKE 'browser-speed:%' AND created_at<datetime('now','-5 minutes')");
}
async function portalConfig({env,params}){const r=await first(env,'SELECT org_id FROM routers WHERE id=?',+params[0]);if(!r)return E('Unknown hotspot',404);let c;
 try { c=await first(env,'SELECT speed_url FROM ops_config WHERE org_id=?',r.org_id); }
 catch(err) { if(!/no such table:\s*(?:main\.)?ops_config\b/i.test(err.message)) throw err; }
 return J({speed_url:c?.speed_url||''});
}
const routes=[
 ['POST',/^\/api\/ops\/tickets\/(\d+)\/read$/,readTicket,OPS],
 ['GET',/^\/api\/ops\/overview$/,overview,OPS],['GET',/^\/api\/ops\/speed-history$/,speedHistory,OPS],['GET',/^\/api\/ops\/config$/,configGet,ADM],['PUT',/^\/api\/ops\/config$/,configSet,ADM],['POST',/^\/api\/ops\/agent-token$/,rotate,ADM],
 ['GET',/^\/api\/ops\/agent\/targets$/,agentTargets],['POST',/^\/api\/ops\/agent\/report$/,agentReport],['POST',/^\/api\/ops\/agent\/ap-link$/,apLink],['POST',/^\/api\/ops\/agent\/speed$/,agentSpeed],
 ['GET',/^\/api\/ops\/devices$/,deviceList,OPS],['POST',/^\/api\/ops\/devices$/,deviceSave,ADM],['PUT',/^\/api\/ops\/devices\/(\d+)$/,deviceSave,ADM],['DELETE',/^\/api\/ops\/devices\/(\d+)$/,deviceDelete,ADM],['GET',/^\/api\/ops\/devices\/(\d+)\/history$/,samples,OPS],
 ['GET',/^\/api\/ops\/technicians$/,techList,OPS],['POST',/^\/api\/ops\/technicians$/,techSave,TECH],['PUT',/^\/api\/ops\/technicians\/(\d+)$/,techSave,TECH],
 ['GET',/^\/api\/ops\/tickets$/,ticketList,OPS],['POST',/^\/api\/ops\/tickets$/,officeTicket,OPS],['PUT',/^\/api\/ops\/tickets\/(\d+)$/,ticketUpdate,OPS],
 ['GET',/^\/api\/ops\/stock$/,stockList,OPS],['POST',/^\/api\/ops\/stock$/,stockSave,TECH],['PUT',/^\/api\/ops\/stock\/(\d+)$/,stockSave,TECH],['POST',/^\/api\/ops\/stock\/(\d+)\/move$/,stockMove,TECH],
 ['POST',/^\/api\/ops\/test-notification$/,channelTest,ADM],['GET',/^\/api\/ops\/deliveries$/,deliveries,ADM],
 ['GET',/^\/api\/ops\/portal\/(\d+)$/,portalConfig],['POST',/^\/api\/ops\/support\/(\d+)$/,publicTicket]
];
async function paymentFailure(env,id){try{const p=await first(env,"SELECT id,org_id,phone,amount,reference FROM payments WHERE id=? AND status='failed'",id);if(p)await event(env,p.org_id,'payment:'+p.id,'payment','Payment failed · '+mask(p.phone)+' · TSh '+p.amount+' · '+p.reference);}catch(e){console.warn('Payment failure alert:',e.message);}}
return {routes,tick,paymentFailure,supportAlert};
}
