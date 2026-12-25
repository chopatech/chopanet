// ChopaNet on-page, same-origin browser throughput probe.
// Every data transfer is capped and reserved once with a short-lived signed session.
export function browserSpeed({J,E,run,first,authUser,sha,hmac,hex,rand,b64u,unb64u,te}) {
  const ROOT='/api/ops/browser-speed/', K=1024, M=K*K;
  const roles=['owner','admin','manager','technician','cashier'];
  const timingSafe=(a,b)=>a.length===b.length&&a.split('').reduce((s,c,i)=>s|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0;
  const reserve=async(env,org,key)=>{
    const r=await run(env,"INSERT OR IGNORE INTO ops_events(org_id,event_key,kind,message) VALUES(?,?,'test','Browser speed test quota')",org,key);
    return !!r.meta.changes;
  };
  async function issue(req,env,mode){
    let u;
    if(mode==='office'){
      const t=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
      if(!/^[a-f0-9]{64}$/.test(t))return E('Unauthorized agent',401);
      const agent=await first(env,'SELECT org_id FROM ops_config WHERE agent_hash=?',await sha(t));
      if(!agent)return E('Unauthorized agent',401);
      u={org:agent.org_id,id:0};
    }else{
      u=await authUser(req,env);
      if(!u)return E('Ingia tena kwenye ChopaNet.',401);
      if(!roles.includes(u.role))return E('Huna ruhusa ya kupima kasi.',403);
    }
    // Separate automatic quota per org/user/window; manual quota unchanged.
    const auto=mode!=='manual',windowMs=auto?5000:60000;
    if(!await reserve(env,u.org,'browser-speed:start:'+mode+':'+u.id+':'+Math.floor(Date.now()/windowMs)))return E('Subiri kabla ya kuanza test nyingine.',429);
    const p=b64u(te.encode(JSON.stringify({org:u.org,id:u.id,mode,n:hex(rand(16)),exp:Date.now()+(auto?20000:180000)})));
    const signature=b64u(await hmac(env.JWT_SECRET,'browser-speed-v1.'+p));
    return J({session:p+'.'+signature,maxDownloadBytes:auto?256*K:65*M,maxUploadBytes:auto?128*K:32*M+256*K,expiresInSeconds:auto?20:180});
  }
  async function health(req,env){
    const u=await authUser(req,env);
    if(!u)return E('Ingia tena kwenye ChopaNet.',401);
    if(!roles.includes(u.role))return E('Not allowed',403);
    return J({ok:true,time:Date.now()});
  }
  async function session(req,env){
    const token=req.headers.get('X-Chopa-Speed-Session')||'';
    if(token.length>512)return null;
    const [p,s,...extra]=token.split('.');
    if(!p||!s||extra.length)return null;
    if(!timingSafe(b64u(await hmac(env.JWT_SECRET,'browser-speed-v1.'+p)),s))return null;
    try{
      const b=JSON.parse(new TextDecoder().decode(unb64u(p)));
      if(!Number.isInteger(b.org)||!Number.isInteger(b.id)||!/^([0-9a-f]{32})$/.test(b.n)||!Number.isFinite(b.exp)||b.exp<=Date.now())return null;
      return b;
    }catch{return null;}
  }
  const headers={'Content-Type':'application/octet-stream','Cache-Control':'no-store, no-transform','Content-Disposition':'inline','X-Content-Type-Options':'nosniff'};
  function download(bytes){
    // Incompressible random block, repeated only beyond normal gzip history; no-store/no-transform.
    // Streaming keeps peak memory low without generating the entire payload in memory.
    const block=rand(65536);let remain=bytes;
    const stream=new ReadableStream({pull(controller){
      if(!remain){controller.close();return;}
      const n=Math.min(remain,block.length);controller.enqueue(n===block.length?block:block.subarray(0,n));remain-=n;
      if(!remain)controller.close();
    }});
    return new Response(stream,{headers});
  }
  async function upload(req,bytes){
    const declared=req.headers.get('Content-Length');
    if(declared!==null&&Number(declared)!==bytes)return E('Ukubwa wa upload haulingani.',400);
    if(!req.body)return E('Upload haina data.',400);
    if(req.headers.get('Content-Encoding')&&!/^identity$/i.test(req.headers.get('Content-Encoding')))return E('Encoded upload is not supported.',400);
    const reader=req.body.getReader();let read=0;
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        read+=value.byteLength;
        if(read>bytes){await reader.cancel();return E('Upload imezidi kiwango cha test.',413);}
      }
    }finally{reader.releaseLock();}
    if(read!==bytes)return E('Upload haikukamilika.',400);
    return J({bytes:read});
  }
  async function handle(req,env){
    const url=new URL(req.url),name=url.pathname.slice(ROOT.length);
    if(name==='health')return req.method==='GET'?health(req,env):E('Method not allowed',405);
    if(name==='start'){const mode=url.searchParams.get('mode')||'manual';if(!['manual','auto','office'].includes(mode))return E('Invalid test mode',400);return req.method==='POST'?issue(req,env,mode):E('Method not allowed',405);}
    if(!['ping','download','upload'].includes(name))return E('Not found',404);
    if(req.method!==(name==='upload'?'POST':'GET'))return E('Method not allowed',405);
    const s=await session(req,env);if(!s)return E('Speed test session imeisha. Anza upya.',401);
    const part=url.searchParams.get('part');
    if(!/^\d$/.test(part||''))return E('Invalid test part',400);
    const index=Number(part);
    let bytes=0;
    const auto=s.mode==='auto'||s.mode==='office';
    if(name==='ping'){if(index>5)return E('Invalid test part',400);}
    else {
      if(auto?(index<1||index>2):index>4)return E('Invalid test part',400);
      const raw=url.searchParams.get('bytes');if(!/^\d{1,8}$/.test(raw||''))return E('Invalid transfer size',400);
      bytes=Number(raw);
      const cap=name==='download'?(auto?128*K:index===0?M:16*M):(auto?64*K:index===0?256*K:8*M);
      if(!Number.isInteger(bytes)||bytes<64*K||bytes>cap)return E('Transfer exceeds test limit',413);
    }
    if(!await reserve(env,s.org,'browser-speed:part:'+s.n+':'+name+':'+index))return E('Test part already used',409);
    if(name==='ping')return J({ok:true});
    if(name==='download')return download(bytes);
    return upload(req,bytes);
  }
  return {handle};
}
