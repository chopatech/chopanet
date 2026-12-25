const MiB=1048576;
// One bounded download per random ticket. The dashboard never receives a ticket.
export async function payload(req,env){
  const id=new URL(req.url).pathname.split('/').pop();
  const missing=()=>new Response(null,{status:404});
  if(req.method!=='GET'||!/^\d+-[a-f0-9]{48}$/.test(id))return missing();
  const org=Number(id.split('-')[0]), key='browser-speed:probe:'+id;
  const row=await env.DB.prepare("UPDATE ops_events SET message=json_set(message,'$.used',?) WHERE org_id=? AND event_key=? AND json_extract(message,'$.used') IS NULL AND json_extract(message,'$.expires')>? RETURNING message").bind(Date.now(),org,key,Date.now()).first();
  if(!row)return missing();
  const n=JSON.parse(row.message).size;
  if(!Number.isInteger(n)||n<1||n>48)return missing();
  const bytes=new Uint8Array(65536);
  crypto.getRandomValues(bytes);
  let remaining=n*16;
  let body=new ReadableStream({pull(c){
    c.enqueue(bytes.slice());
    if(!--remaining)c.close();
  }});
  // Workers uses this stream to set an exact Content-Length for RouterOS.
  if(typeof FixedLengthStream==='function'){
    const fixed=new FixedLengthStream(n*MiB);
    body.pipeTo(fixed.writable).catch(()=>{});
    body=fixed.readable;
  }
  return new Response(body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store, no-transform','X-Content-Type-Options':'nosniff'}});
}

const reasons={
  AUTH:'Akaunti ya REST ya ChopaNet haina ruhusa ya /tool/fetch. Hakiki ruhusa zake kwenye MikroTik.',
  MODE:'RouterOS imezuia Fetch kwenye Device Mode. Hakiki hali ya Fetch.',
  TLS:'RouterOS imerudisha hitilafu ya cheti cha HTTPS.',
  DNS:'RouterOS imeshindwa kutafsiri jina la seva ya ChopaNet.',
  TIME:'Muda wa kusubiri jibu la router umeisha.',
  ROUTE:'Ombi la faili halikufika kwenye Worker ya ChopaNet. Hakiki APP_URL na njia ya /api/ops/router-probe/.',
  SIZE:'Ukubwa ulioripotiwa na router hautoshi au haulingani na faili.',
  COUNT:'RouterOS haikurudisha kiasi cha data iliyopakuliwa.',
  RESULT:'RouterOS haikuthibitisha kuwa upakuaji umekamilika.',
  CLOCK:'Muda wa kipimo haukuweza kuthibitishwa.',
  OPTION:'RouterOS haikukubali chaguo la Fetch kupitia REST.',
  REST:'Ombi la /tool/fetch kupitia REST halikufaulu.',
  STORE:'ChopaNet imeshindwa kuhifadhi au kusoma taarifa ya kipimo.',
  BLOCK:'Seva ya faili imekataa ombi la MikroTik.',
  PART:'Kipimo cha pili hakikukamilika.'
};
function failure(code,detail=''){
  return Object.assign(new Error(code),{code,detail});
}
function classify(e){
  // Never forward raw RouterOS diagnostics, host credentials or the ticket URL.
  const m=String(e?.message||'');
  if(/device.mode|not allowed by device/i.test(m))return failure('MODE');
  if(/not enough permissions|not permitted|permission denied|router answered (401|403)/i.test(m))return failure('AUTH');
  if(/certificate|SSL|TLS/i.test(m))return failure('TLS');
  if(/dns|resolve|resolving/i.test(m))return failure('DNS');
  if(/timed? ?out|TimeoutError|aborted/i.test(m))return failure('TIME');
  if(/status (?:40[134]|429)|http error 40[134]/i.test(m))return failure('BLOCK');
  if(/invalid value|unknown parameter|expected end|no such command|bad command/i.test(m))return failure('OPTION');
  const status=m.match(/Router answered (\d{3})/);
  return failure('REST',status?' HTTP '+status[1]:'');
}
function verifyDownload(response,size){
  const rows=(Array.isArray(response)?response:[response]).filter(Boolean);
  const last=rows.filter(v=>v.status).at(-1);
  if(last?.status!=='finished'){
    if(last?.failure||last?.message)throw classify(Error(last.failure||last.message));
    throw failure('RESULT');
  }
  const raw=String(last.downloaded??rows.filter(v=>v.downloaded!=null).at(-1)?.downloaded??'').trim();
  if(!raw)throw failure('COUNT');
  const m=raw.match(/^(\d+(?:\.\d+)?)\s*(B|Ki?B?|Mi?B?)?$/i);
  if(!m)throw failure('SIZE');
  const n=Number(m[1]),unit=m[2]?.toLowerCase();
  const bytes=unit==='b'?n:unit?.startsWith('m')?n*MiB:unit?.startsWith('k')?n*1024:n*1024;
  if(bytes!==size*MiB && !(unit==null && n===size*MiB))
    throw failure('SIZE',' ('+raw.slice(0,22)+' / '+size+' MiB)');
}

async function measure(env,r,origin,size,ros,first,run){
  const token=r.org_id+'-'+Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
  const key='browser-speed:probe:'+token;
  await run(env,"INSERT INTO ops_events(org_id,event_key,kind,message) VALUES(?,?,'test',?)",r.org_id,key,JSON.stringify({size,expires:Date.now()+15000}));
  const start=Date.now();
  try{
    const response=await ros(env,r,'POST','/tool/fetch',{
      url:origin+'/api/ops/router-probe/'+token,output:'none','check-certificate':'yes-without-crl',
      'http-max-redirect-count':'0'
    },14500).catch(e=>{throw classify(e);});
    const end=Date.now();

    const row=await first(env,'SELECT message FROM ops_events WHERE org_id=? AND event_key=?',r.org_id,key);
    const used=row&&JSON.parse(row.message).used;
    if(!used)throw failure('ROUTE');
    verifyDownload(response,size);
    let elapsed=end-used;
    // On skewed edge clocks, use the longer, local end-to-end interval.
    if(elapsed<20||elapsed>end-start+100)elapsed=end-start;
    if(elapsed<20)throw failure('CLOCK');
    return {down:size*MiB*8/elapsed/1000,size,elapsed};
  } finally {
    await run(env,'DELETE FROM ops_events WHERE org_id=? AND event_key=?',r.org_id,key);
  }
}

function latency(data) {
  const samples = (Array.isArray(data)?data:[data]).map(r=>{
    const t=String(r?.time).match(/^(?:(\d+)s)?(?:(\d+(?:\.\d+)?)ms)?(?:(\d+)us)?$/);
    return t && t[0] ? 1000*Number(t[1]||0)+Number(t[2]||0)+Number(t[3]||0)/1000 : null;
  }).filter(Number.isFinite);
  const mean=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:null;
  return {ping:mean(samples),jitter:mean(samples.slice(1).map((v,i)=>Math.abs(v-samples[i])))};
}

async function config(env,org,first,run){
  const query='SELECT * FROM router_speed_config WHERE org_id=?';
  try{return await first(env,query,org);}
  catch(e){
    if(!/no such table/i.test(e.message))throw e;
    await run(env,'CREATE TABLE IF NOT EXISTS router_speed_config(org_id INTEGER PRIMARY KEY, router_id INTEGER, endpoint TEXT, secret TEXT)');
    return first(env,query,org);
  }
}
export function speedSetup({J,E,first,run}){
  return async ({env,user,req,body})=>{
    const org=user.org, saved=await config(env,org,first,run);
    if(req.method==='GET'){
      if(!saved)return J({});
      return J({id:saved.router_id,endpoint:saved.endpoint});
    }
    const {id}=body||{};
    const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',org,Number(id)||0);
    if(!r)return E('Chagua router iliyosajiliwa.');
    const endpoint=r.host+':'+r.port;
    if(endpoint!==body.endpoint)return E('Router imebadilika. Fungua ukurasa upya.');
    const secret='';
    await run(env,'INSERT INTO router_speed_config(org_id,router_id,endpoint,secret) VALUES(?,?,?,?) ON CONFLICT(org_id) DO UPDATE SET router_id=excluded.router_id,endpoint=excluded.endpoint,secret=excluded.secret',org,r.id,endpoint,secret);
    return J({ok:true});
  };
}
export function routerSpeed({J,E,first,run,ros}) {
  return async ({env,user,req})=>{
    const saved=await config(env,user.org,first,run);
    let id=saved?.router_id||env.SPEED_ROUTER_ID,host=saved?.endpoint||env.SPEED_ROUTER_HOST;
    const pinned=!!(id&&host);
    if(!pinned || !saved){
      const only=await first(env,'SELECT COUNT(*) AS total, MIN(id) AS id FROM routers WHERE org_id=?',user.org);
      if(!only.total)return E('Sajili MikroTik kwenye Router Manager.',503);
      if(only.total!==1&&!pinned)return E('Chagua router kwenye Operations → Speed Test.',503);
      if(only.total===1){id=only.id;
      host=null;}
    }
    const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',user.org,Number(id));
    if(!r || (host&&host!==r.host+':'+r.port))return E('Hakiki router kwenye Operations → Speed Test.',503);
    host=r.host+':'+r.port;
    const target=new URL(env.APP_URL||'https://chopatech.com');
    if(target.protocol!=='https:')return E('Hakiki APP_URL ya ChopaNet.',503);
    const online=async()=>ros(env,r,'GET','/system/resource',undefined,3500);
    const key='browser-speed:https19:'+r.id+':'+host;
    const offline=async()=>{
      await run(env,"UPDATE ops_events SET message=json_set(message,'$.status','failed','$.down',NULL,'$.up',NULL,'$.measured',NULL) WHERE org_id=? AND event_key=? AND json_extract(message,'$.status')='ok'",user.org,key);
      return E(r.name+' · Router haipatikani. Hakiki umeme, njia ya REST na ruhusa.',503);
    };
    try {await online();} catch {return offline();}

    const read=async()=>{
      const row=await first(env,'SELECT message FROM ops_events WHERE org_id=? AND event_key=?',user.org,key);
      const state=row && JSON.parse(row.message);
      return J({router:r.name,remaining:state?Math.max(0,state.started+60000-Date.now()):0,...(state && Date.now()-state.started<75000?state:{status:'ready'})});
    };
    if(req.method==='GET')return read();
    const started=Date.now(), pending=JSON.stringify({started,status:'running'});
    // Serialize tests across dashboard sessions using the existing unique event key.
    const lock=await run(env,`INSERT INTO ops_events(org_id,event_key,kind,message) VALUES(?,?,'test',?)
      ON CONFLICT(org_id,event_key) DO UPDATE SET message=excluded.message,created_at=CURRENT_TIMESTAMP
      WHERE CAST(json_extract(ops_events.message,'$.started') AS INTEGER)<=?`,user.org,key,pending,started-60000);
    if (!lock.meta.changes) return read();
    const save=state=>run(env,'UPDATE ops_events SET message=? WHERE org_id=? AND event_key=? AND message=?',
      JSON.stringify({started,...state}),user.org,key,pending);
    let result,stage='1 MiB',timing;
    try {
      timing=await ros(env,r,'POST','/ping',{address:target.hostname,count:'4',interval:'250ms'},3500).catch(()=>null);
      const pilot=await measure(env,r,target.origin,1,ros,first,run);
      const size=Math.min(48,Math.max(2,Math.ceil(3500/pilot.elapsed)));
      stage=size+' MiB';
      const sample=pilot.elapsed>=2000?pilot:await measure(env,r,target.origin,size,ros,first,run);
      result={status:'ok',...sample,...latency(timing),measured:Date.now()};
    } catch(e){
      const code=Object.hasOwn(reasons,e.code)?e.code:'STORE';
      result={status:'failed',...latency(timing),reason:code+' · '+stage+' · '+reasons[code]+(e.detail&&code!=='STORE'?e.detail:'')};
    }
    try {await online();} catch {await save({status:'failed'});return offline();}
    await save(result);
    return read();
  };
}
