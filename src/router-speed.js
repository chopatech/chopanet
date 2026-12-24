// Only a configured office router receives the dedicated BTest credentials.
export function rate(data, key) {
  const rows = Array.isArray(data) ? data : [data];
  const last = rows.filter(r => r?.status || r?.[key] != null).at(-1);
  if (!last || (last.status && !/^done( testing)?$/i.test(last.status))) throw Error('Incomplete test');
  const m = String(last[key]).trim().match(/^(\d+(?:\.\d+)?)\s*([kmg]?)(?:bps)?$/i);
  const value = m && Number(m[1]) * ({'':1e-6,k:.001,m:1,g:1000}[m[2].toLowerCase()]);
  if (!Number.isFinite(value) || value<=0) throw Error('No throughput');
  return value;
}

function latency(data) {
  const samples = (Array.isArray(data)?data:[data]).map(r=>{
    const t=String(r?.time).match(/^(?:(\d+)s)?(?:(\d+(?:\.\d+)?)ms)?(?:(\d+)us)?$/);
    return t && t[0] ? 1000*Number(t[1]||0)+Number(t[2]||0)+Number(t[3]||0)/1000 : null;
  }).filter(Number.isFinite);
  const mean=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:null;
  return {ping:mean(samples),jitter:mean(samples.slice(1).map((v,i)=>Math.abs(v-samples[i])))};
}

export function routerSpeed({J,E,first,run,ros}) {
  return async ({env,user,req})=>{
    const {SPEED_ROUTER_ID:id,SPEED_ROUTER_HOST:host,BTEST_IP:address,BTEST_USER:login,BTEST_PASSWORD:password}=env;
    if (!id || !host) return E('Weka SPEED_ROUTER_ID na SPEED_ROUTER_HOST za router ya ofisini.',503);
    const r=await first(env,'SELECT * FROM routers WHERE org_id=? AND id=?',user.org,Number(id));
    if (!r || host!==r.host+':'+r.port) return E('Thibitisha ID, host na port ya router ya ofisini.',503);
    const online=async()=>ros(env,r,'GET','/system/resource',undefined,3500);
    const key='browser-speed:router:'+r.id+':'+host+':'+address;
    const offline=async()=>{
      await run(env,"UPDATE ops_events SET message=json_set(message,'$.status','failed','$.down',NULL,'$.up',NULL,'$.measured',NULL) WHERE org_id=? AND event_key=? AND json_extract(message,'$.status')='ok'",user.org,key);
      return E(r.name+' · Router haipatikani. Hakiki umeme, njia ya REST na ruhusa.',503);
    };
    try {await online();} catch {return offline();}
    if (!address || !login || !password) return E(r.name+' · Weka BTEST_IP, BTEST_USER na BTEST_PASSWORD.',503);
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
    const test=async(direction,field)=>rate(await ros(env,r,'POST','/tool/bandwidth-test',
      {address,user:login,password,protocol:'tcp',direction,duration:'5s'},12000),field);
    let result;
    try {
      const timing=await ros(env,r,'POST','/ping',{address,count:'4',interval:'250ms'},4000).catch(()=>null);
      const down=await test('receive','rx-total-average');
      const up=await test('transmit','tx-total-average');
      result={status:'ok',down,up,...latency(timing),measured:Date.now()};
    } catch {result={status:'failed'};}
    try {await online();} catch {await save({status:'failed'});return offline();}
    await save(result);
    return read();
  };
}
