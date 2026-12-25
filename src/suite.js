// ChopaNet operations workspace. Fixed RouterOS read paths; credentials never returned.
export function managementSuite(H){
const {J,E,first,all,run,ros,sha,hex,rand,decrypt,encrypt,phoneTZ,str,checkPw,getSet}=H;
const ADM=['owner','admin'], TECH=[...ADM,'technician','manager'], STAFF=[...ADM,'manager','cashier'];
const s=(v,n=120)=>typeof v==='string'?v.trim().slice(0,n):'';
const bool=v=>v===true||v==='true'||v==='yes';
const validId=v=>Number.isInteger(+v)&&+v>0;
const router=(env,org,id)=>first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',org,+id);
const paths={
 resource:['/system/resource',['uptime','version','board-name','architecture-name','cpu-load','free-memory','total-memory','free-hdd-space','total-hdd-space']],
 hotspot:['/ip/hotspot/active',['.id','user','address','mac-address','uptime','bytes-in','bytes-out','server']],
 ppp:['/ppp/active',['.id','name','address','caller-id','uptime','service']],
 users:['/ip/hotspot/user',['.id','name','profile','disabled','uptime','bytes-in','bytes-out','limit-uptime','comment']],
 queues:['/queue/simple',['name','target','max-limit','rate','bytes','disabled']],
 wireless:['/interface/wireless/registration-table',['interface','mac-address','signal-strength','tx-rate','rx-rate','uptime']],
 wifi:['/interface/wifi/registration-table',['interface','mac-address','signal','tx-rate','rx-rate','uptime']],
 interfaces:['/interface',['name','type','running','disabled','rx-byte','tx-byte','mac-address']],
 dhcp:['/ip/dhcp-server/lease',['address','mac-address','host-name','status','expires-after','comment']],
 firewall:['/ip/firewall/filter',['chain','action','protocol','src-address','dst-address','disabled','comment','bytes','packets']],
 logs:['/log',['time','topics','message']],
 radius:['/radius',['service','address','authentication-port','accounting-port','disabled']]
};
async function read(env,r,key){
 const [path,fields]=paths[key];const res=await ros(env,r,'GET',path+'?.proplist='+encodeURIComponent(fields.join(',')));
 const rows=Array.isArray(res)?res:res&&typeof res==='object'?[res]:[];
 return (key==='logs'?rows.slice(-200).reverse():rows.slice(0,1000)).map(row=>Object.fromEntries(fields.filter(k=>row[k]!==undefined).map(k=>[k,s(String(row[k]),k==='message'?500:240)])));
}
async function routerView({env,user,params}) {
 const r=await router(env,user.org,params[0]);if(!r)return E('Router not found',404);
 const tab=params[1];const out={router:{id:r.id,name:r.name,host:r.host,status:r.status,port:r.port,last_seen:r.last_seen},tab,at:Date.now(),tables:{},errors:{}};
 const allowed={dashboard:['resource','hotspot','ppp'],sessions:['hotspot','ppp'],users:['users'],queues:['queues'],wireless:['wireless','wifi'],interfaces:['interfaces'],dhcp:['dhcp'],firewall:['firewall'],logs:['logs'],diagnostics:['resource','interfaces','radius']};
 if(tab==='vouchers'){out.tables.vouchers=await all(env,'SELECT v.id,v.code,v.status,v.pushed,v.expires_at,p.name plan FROM vouchers v JOIN packages p ON p.id=v.package_id AND p.org_id=v.org_id WHERE v.org_id=? AND v.router_id=? AND v.deleted_at IS NULL ORDER BY v.id DESC LIMIT 500',user.org,r.id);return J(out);}
 if(!allowed[tab])return E('Unsupported router view',404);
 await Promise.all(allowed[tab].map(async key=>{try{out.tables[key]=await read(env,r,key);}catch{out.errors[key]='Unavailable or unsupported on this router';}}));
 if(tab==='dashboard'){
  const online=!out.errors.resource;await run(env,"UPDATE routers SET status=?,last_seen=CASE WHEN ?='online' THEN datetime('now') ELSE last_seen END WHERE id=? AND org_id=?",online?'online':'offline',online?'online':'offline',r.id,user.org);out.router.status=online?'online':'offline';if(online)out.router.last_seen=new Date().toISOString();
 }
 return J(out);
}
async function sessions({env,user,url}){
 const id=url.searchParams.get('router');let rs=await all(env,'SELECT * FROM routers WHERE org_id=?'+(id?' AND id=?':'')+' ORDER BY id LIMIT 20',user.org,...(id?[+id]:[]));
 const rows=[],errors=[];await Promise.all(rs.map(async r=>{await Promise.all(['hotspot','ppp'].map(async key=>{try{for(const x of await read(env,r,key))rows.push({router_id:r.id,router:r.name,kind:key,id:x['.id'],username:x.user||x.name,ip:x.address,mac:x['mac-address']||x['caller-id'],uptime:x.uptime,rx:x['bytes-in']??null,tx:x['bytes-out']??null});}catch{errors.push(r.name+' · '+key+' unavailable');}}));}));
 const plans=await all(env,'SELECT v.code,v.router_id,p.name plan,p.download_mbps,p.upload_mbps, v.activated_at FROM vouchers v JOIN packages p ON p.id=v.package_id AND p.org_id=v.org_id WHERE v.org_id=? AND v.status IN (\'active\',\'used\') ORDER BY v.id DESC LIMIT 4000',user.org);const map=new Map(plans.map(v=>[v.router_id+'|'+v.code,v]));
 return J({rows:rows.map(x=>({...x,...(map.get(x.router_id+'|'+x.username)||{})})),errors,at:Date.now()});
}
async function stop({env,user,params,body:b}){
 const r=await router(env,user.org,params[0]);if(!r)return E('Not found',404);
 const k=b?.kind,id=s(b?.id,30),username=s(b?.username,240);if(!['hotspot','ppp'].includes(k)||!/^\*[0-9A-F]+$/i.test(id)||!username||b.confirm!==true)return E('Confirm a valid active session');
 try{const list=await read(env,r,k);if(!list.some(x=>x['.id']===id&&(x.user||x.name)===username))return E('Session changed; refresh first',409);
 await ros(env,r,'DELETE',paths[k][0]+'/'+encodeURIComponent(id));return J({ok:true});}catch{return E('Router did not confirm disconnect',502);}
}
async function routerSettings({env,user,params,body:b}){
 const r=await router(env,user.org,params[0]);if(!r)return E('Router not found',404);
 const name=str(b?.name,1,60),host=str(b?.host,3,255),username=str(b?.username,1,60),port=Number(b?.port);
 if(!name||!host||!(/^[A-Za-z0-9.-]+$/).test(host)||!username||!Number.isInteger(port)||port<1||port>65535||typeof b?.password!=='string'||b.password.length>300)return E('Invalid router settings');
 const password=b.password?await encrypt(env,b.password):r.password_enc;
 await run(env,"UPDATE routers SET name=?,host=?,port=?,username=?,password_enc=?,status='unknown',last_seen=NULL WHERE id=? AND org_id=?",name,host,port,username,password,r.id,user.org);
 return J({ok:true});
}
async function receiptList({env,user}){
 return J(await all(env,`SELECT 'PAY-'||p.id receipt,p.reference,p.phone,p.amount,p.created_at date,p.paid_at,k.name plan,'online' method FROM payments p JOIN packages k ON k.id=p.package_id AND k.org_id=p.org_id WHERE p.org_id=? AND p.status='paid' AND p.amount>0
 UNION ALL SELECT 'CASH-'||vs.id,vs.reference,'',vs.amount,vs.sold_at,vs.sold_at,k.name,'cash' FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id AND v.org_id=vs.org_id JOIN packages k ON k.id=vs.package_id AND k.org_id=vs.org_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND vs.amount>0 ORDER BY date DESC LIMIT 500`,user.org,user.org));
}
async function gateway({env,user}) {return J({provider:'InfinityPay',mode:env.PAYMENTS_PROVIDER==='mock'?'mock':'live',configured:!!env.INFINITYPAY_API_KEY,webhook_configured:!!env.WEBHOOK_SECRET,enabled:(await getSet(env,user.org)).gateway_enabled!==false});}
async function profile({env,user}){
 const u=await first(env,'SELECT name,email,role FROM users WHERE id=?',user.id),p=await first(env,'SELECT phone,username FROM suite_profiles WHERE user_id=?',user.id),org=await first(env,'SELECT name,created_at FROM orgs WHERE id=?',user.org);
 const brands=await all(env,'SELECT b.router_id,b.brand FROM suite_site_brand b JOIN routers r ON r.id=b.router_id AND r.org_id=b.org_id WHERE b.org_id=?',user.org);
 return J({...u,...p,business:org.name,member_since:org.created_at,brands,stats:await first(env,'SELECT (SELECT COUNT(*) FROM vouchers WHERE org_id=?) vouchers,(SELECT COUNT(*) FROM routers WHERE org_id=?) routers',(user.org),user.org)});
}
async function phone({env,user,body:b}){const ph=b?.phone?phoneTZ(b.phone):'';if(ph===null)return E('Invalid Tanzania phone');await run(env,'INSERT INTO suite_profiles(user_id,phone) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone',user.id,ph);return J({ok:true});}
async function username({env,user,body:b}){const alias=s(b?.username,30).toLowerCase();if(!/^[a-z0-9_.-]{3,30}$/.test(alias)||typeof b?.password!=='string')return E('Invalid username or missing current password');const u=await first(env,'SELECT password_hash FROM users WHERE id=?',user.id);if(!await checkPw(b.password,u.password_hash))return E('Current password incorrect',403);try{await run(env,'INSERT INTO suite_profiles(user_id,username) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username',user.id,alias);}catch(e){if(/unique/i.test(e.message))return E('Username already used',409);throw e;}return J({ok:true,username:alias});}
async function siteBrand({env,user,body:b}){const r=await router(env,user.org,b?.router_id);if(!r)return E('Router not found',404);const brand=s(b?.brand,80);if(!brand)await run(env,'DELETE FROM suite_site_brand WHERE org_id=? AND router_id=?',user.org,r.id);else await run(env,'INSERT INTO suite_site_brand(org_id,router_id,brand) VALUES(?,?,?) ON CONFLICT(org_id,router_id) DO UPDATE SET brand=excluded.brand',user.org,r.id,brand);return J({ok:true});}
async function smsOverview({env,user}){
 const c=await first(env,'SELECT sms_enabled,sms_user,sms_sender,sms_sandbox,CASE WHEN sms_secret<>\'\' THEN 1 ELSE 0 END configured FROM ops_config WHERE org_id=?',user.org);
 return J({config:c||{},contacts:await all(env,'SELECT id,phone,name,consent FROM suite_contacts WHERE org_id=? ORDER BY id DESC LIMIT 2000',user.org),templates:await all(env,'SELECT id,name,message FROM suite_templates WHERE org_id=? ORDER BY name',user.org),history:await all(env,'SELECT phone,message,state,detail,created_at FROM suite_sms WHERE org_id=? ORDER BY id DESC LIMIT 500',user.org),stats:await first(env,"SELECT COUNT(*) total,SUM(state='accepted') accepted,SUM(state='failed') failed FROM suite_sms WHERE org_id=?",user.org)});
}
async function contacts({env,user,body:b}){if(!Array.isArray(b?.contacts)||b.contacts.length<1||b.contacts.length>100)return E('Supply 1–100 contacts');const a=b.contacts.map(x=>({phone:phoneTZ(x.phone),name:s(x.name,80),consent:x.consent===true?1:0}));if(a.some(x=>!x.phone))return E('Invalid phone in list');await env.DB.batch(a.map(x=>env.DB.prepare('INSERT INTO suite_contacts(org_id,phone,name,consent) VALUES(?,?,?,?) ON CONFLICT(org_id,phone) DO UPDATE SET name=excluded.name,consent=excluded.consent').bind(user.org,x.phone,x.name,x.consent)));return J({ok:true,count:a.length});}
async function template({env,user,body:b}){const name=s(b?.name,80),message=s(b?.message,480);if(!name||!message)return E('Template name and message required');await run(env,'INSERT INTO suite_templates(org_id,name,message) VALUES(?,?,?) ON CONFLICT(org_id,name) DO UPDATE SET message=excluded.message',user.org,name,message);return J({ok:true});}
async function sendSms({env,user,body:b}){
 if(b?.confirm!==true||!Array.isArray(b.phones)||b.phones.length<1||b.phones.length>10||!/^[-\w]{10,80}$/.test(b.request_id||''))return E('Confirm up to 10 consented recipients');
 const phones=[...new Set(b.phones.map(phoneTZ))];if(phones.some(x=>!x))return E('Invalid phone');
 let message=s(b.message,480);if(b.voucher_id){if(phones.length!==1)return E('One voucher, one recipient');const v=await first(env,"SELECT v.code,p.name plan FROM vouchers v JOIN packages p ON p.id=v.package_id AND p.org_id=v.org_id WHERE v.org_id=? AND v.id=? AND v.status NOT IN ('revoked','expired','suspended') AND v.pushed=1 AND v.deleted_at IS NULL",user.org,+b.voucher_id);if(!v)return E('Voucher not found or not ready');message='ChopaNet: Vocha yako '+v.code+' · '+v.plan+'.';}
 if(!message)return E('Message required');
 for(const ph of phones){if(!await first(env,'SELECT id FROM suite_contacts WHERE org_id=? AND phone=? AND consent=1',user.org,ph))return E('All recipients must have recorded consent');}
 const cfg=await first(env,'SELECT * FROM ops_config WHERE org_id=?',user.org);if(!cfg?.sms_secret||!cfg.sms_user||!cfg.sms_enabled)return E('Enable and configure SMS in Office Alerts first',409);
 const recent=await first(env,"SELECT COUNT(*) n FROM suite_sms WHERE org_id=? AND created_at>datetime('now','-1 minute')",user.org);if(recent.n+phones.length>20)return E('SMS rate limit; wait one minute',429);
 const results=await Promise.all(phones.map(async ph=>{
 const r=await run(env,"INSERT OR IGNORE INTO suite_sms(org_id,request_id,phone,message,state) VALUES(?,?,?,?,'sending')",user.org,b.request_id,ph,message);if(!r.meta.changes)return {phone:ph,state:'duplicate'};
 let state='failed',detail='Provider unavailable or response unknown';try{const form=new URLSearchParams({username:cfg.sms_user,to:'+'+ph,message});if(cfg.sms_sender)form.set('from',cfg.sms_sender);const res=await fetch(cfg.sms_sandbox?'https://api.sandbox.africastalking.com/version1/messaging':'https://api.africastalking.com/version1/messaging',{method:'POST',headers:{apiKey:await decrypt(env,cfg.sms_secret),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:form,redirect:'manual',signal:AbortSignal.timeout(8000)});const data=await res.json().catch(()=>null);if(res.ok&&data?.SMSMessageData?.Recipients?.some(x=>[101,102].includes(Number(x.statusCode))||String(x.status).toLowerCase()==='success')){state='accepted';detail='Accepted by provider; not delivery confirmation';}else detail='Provider rejected request';}catch{}
 await run(env,'UPDATE suite_sms SET state=?,detail=? WHERE id=? AND org_id=?',state,detail,r.meta.last_row_id,user.org);return {phone:ph,state};
 }));return J({results});
}
async function radiusOverview({env,user}){return J({configured:!!await first(env,'SELECT org_id FROM suite_radius_config WHERE org_id=?',user.org),stats:await first(env,'SELECT COUNT(*) recorded,COALESCE(SUM(input_bytes+output_bytes),0) total_bytes,COALESCE(SUM(CASE WHEN ended_at IS NULL AND updated_at>? THEN 1 ELSE 0 END),0) online,MAX(updated_at) latest FROM suite_radius_sessions WHERE org_id=?',Date.now()-300000,user.org),rows:await all(env,'SELECT s.*,r.name router FROM suite_radius_sessions s JOIN routers r ON r.id=s.router_id AND r.org_id=s.org_id WHERE s.org_id=? ORDER BY updated_at DESC LIMIT 500',user.org)});}
async function radiusToken({env,user}){const token=hex(rand(32));await run(env,'INSERT INTO suite_radius_config(org_id,token_hash) VALUES(?,?) ON CONFLICT(org_id) DO UPDATE SET token_hash=excluded.token_hash',user.org,await sha(token));return J({token});}
async function radiusIngest({env,req,body:b}){
 const tok=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');if(!/^[a-f0-9]{64}$/.test(tok))return E('Unauthorized',401);
 const cfg=await first(env,'SELECT org_id FROM suite_radius_config WHERE token_hash=?',await sha(tok));if(!cfg)return E('Unauthorized',401);
 if(!Array.isArray(b?.samples)||b.samples.length<1||b.samples.length>50)return E('1–50 accounting records required');
 const now=Date.now(),stmts=[];
 for(const x of b.samples){const r=await router(env,cfg.org_id,x.router_id);const id=s(x.session_id,128),un=s(x.username,120),start=+x.started_at,updated=+x.updated_at,rx=+x.input_bytes,tx=+x.output_bytes;
 if(!r||!id||!un||!Number.isSafeInteger(start)||!Number.isSafeInteger(updated)||start<0||updated<start||updated>now+60000||!Number.isSafeInteger(rx)||rx<0||!Number.isSafeInteger(tx)||tx<0||!['start','interim','stop'].includes(x.status))return E('Invalid accounting record or router');
 stmts.push(env.DB.prepare(`INSERT INTO suite_radius_sessions(org_id,router_id,session_id,username,ip,mac,started_at,updated_at,ended_at,input_bytes,output_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(org_id,router_id,session_id) DO UPDATE SET username=excluded.username,ip=excluded.ip,mac=excluded.mac,updated_at=excluded.updated_at,ended_at=COALESCE(suite_radius_sessions.ended_at,excluded.ended_at),input_bytes=MAX(suite_radius_sessions.input_bytes,excluded.input_bytes),output_bytes=MAX(suite_radius_sessions.output_bytes,excluded.output_bytes) WHERE excluded.updated_at>=suite_radius_sessions.updated_at`).bind(cfg.org_id,r.id,id,un,s(x.ip,80),s(x.mac,80),start,updated,x.status==='stop'?updated:null,rx,tx));}
 await env.DB.batch(stmts);return J({ok:true,accepted:stmts.length});
}
const routes=[
 ['GET',/^\/api\/suite\/router\/(\d+)\/(\w+)$/,routerView,TECH],['GET',/^\/api\/suite\/sessions$/,sessions,TECH],['POST',/^\/api\/suite\/router\/(\d+)\/disconnect$/,stop,ADM],
 ['PUT',/^\/api\/suite\/router\/(\d+)\/settings$/,routerSettings,ADM],['GET',/^\/api\/suite\/receipts$/,receiptList,STAFF],['GET',/^\/api\/suite\/gateway$/,gateway,ADM],['GET',/^\/api\/suite\/profile$/,profile,true],['PUT',/^\/api\/suite\/phone$/,phone,true],['PUT',/^\/api\/suite\/username$/,username,true],['PUT',/^\/api\/suite\/site-brand$/,siteBrand,ADM],
 ['GET',/^\/api\/suite\/sms$/,smsOverview,ADM],['POST',/^\/api\/suite\/contacts$/,contacts,ADM],['POST',/^\/api\/suite\/template$/,template,ADM],['POST',/^\/api\/suite\/sms-send$/,sendSms,ADM],
 ['GET',/^\/api\/suite\/radius$/,radiusOverview,TECH],['POST',/^\/api\/suite\/radius-token$/,radiusToken,ADM],['POST',/^\/api\/suite\/radius-ingest$/,radiusIngest,false]
];
return {routes};
}
