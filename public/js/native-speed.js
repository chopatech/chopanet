(() => {
'use strict';
const $=id=>document.getElementById(id);
const start=$('native-start');if(!start)return;
const onNoc=document.body?.dataset.speedView==='noc';
const root='/api/ops/browser-speed/',K=1024,M=K*K;
let current=null,healthBusy=false,next=0,nextHealth=0,healthAt=0,previousPing=null;
const results=[],checks=[];
const interval=10,cycleMs=interval*1000;
let enabled=localStorage.getItem('chopa_live_enabled')!=='0';
const active=()=>!document.hidden&&(onNoc||(location.hash==='#speed'&&!$('speed').hidden));

const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
function accountKey(){
  try {
    const part=localStorage.getItem('chopa_token')?.split('.')[1];
    if(!part)return null;
    const claims=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
    return Number.isInteger(claims.id)&&Number.isInteger(claims.tv)&&Number.isFinite(claims.exp)&&claims.exp*1000>Date.now()?claims.id+':'+claims.tv:null;
  }catch{return null;}
}
const account=accountKey(),sampleKey=account?'chopa-speed-last-v1:'+account:null;
let lastSharedAt=0,lockPending=false;
function publishSample(d,u,p,j,mode){
  const at=Date.now();lastSharedAt=at;
  if(sampleKey)try{localStorage.setItem(sampleKey,JSON.stringify({at,download_mbps:d,upload_mbps:u,ping_ms:p,jitter_ms:j,mode}));}catch{}
  return at;
}
function invalidateSample(){
  if(sampleKey)try{const old=JSON.parse(localStorage.getItem(sampleKey)||'null');if(old&&old.at<=Date.now())localStorage.removeItem(sampleKey);}catch{}
}
function sharedSample(){
  if(!sampleKey)return null;
  try{
    const x=JSON.parse(localStorage.getItem(sampleKey)||'null');
    if(!x||!Number.isFinite(x.at)||x.at>Date.now()+1000||Date.now()-x.at>15000||!['auto','manual'].includes(x.mode))return null;
    if(!['download_mbps','upload_mbps','ping_ms','jitter_ms'].every(k=>Number.isFinite(x[k])&&x[k]>=0))return null;
    return x;
  }catch{return null;}
}
function restoreShared(){
  if(current||lockPending)return false;
  const x=sharedSample();if(!x||x.at<=lastSharedAt)return false;
  lastSharedAt=x.at;
  for(const [id,k] of [['native-down','download_mbps'],['native-up','upload_mbps'],['native-ping','ping_ms'],['native-jitter','jitter_ms']])set(id,fmt(x[k]));
  gauge('TEST COMPLETE',x.download_mbps);progress(100);
  set('native-time',(x.mode==='auto'?'Quick test · ':'Full test · ')+new Date(x.at).toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'})+' EAT');
  say('Kipimo cha mwisho cha browser hii. Auto test inaendelea kila '+interval+'s.');
  results.push({at:x.at,download_mbps:x.download_mbps,upload_mbps:x.upload_mbps});if(results.length>96)results.shift();renderHistory();

  return true;
}
const set=(id,v)=>{const el=$(id);if(el)el.textContent=v;};
function progress(n){n=clamp(n,0,100);$('native-progress').style.width=n+'%';$('native-progress').parentElement.setAttribute('aria-valuenow',String(Math.round(n)));document.querySelector('.meter').style.setProperty('--progress',n*3.6+'deg');}
function say(message,error=false){set('native-status',message);$('native-status').classList.toggle('test-error',error);}
// This deliberately uses a piecewise scale, so typical access speeds occupy
// useful dial space. Every label in noc.html corresponds to an actual breakpoint.
const dialRates=[0,10,25,50,100,200,300,500,1000];
function dialArc(rateMbps){
  const rate=clamp(rateMbps,0,dialRates.at(-1));
  let i=dialRates.findIndex(v=>v>=rate);
  if(i<=0)return 0;
  const fraction=(rate-dialRates[i-1])/(dialRates[i]-dialRates[i-1]);
  return (i-1+fraction)*260/(dialRates.length-1);
}
function gauge(phase,n,unit='Mbps'){
  set('speed-phase',phase);set('meter-speed',typeof n==='number'?fmt(n):n);set('meter-unit',unit);
  const dial=onNoc?$('speed-dial'):null;
  if(!dial)return;
  const valid=unit==='Mbps'&&Number.isFinite(n)&&n>=0;
  const arc=valid?dialArc(n):0;
  dial.style.setProperty('--speed-arc',arc+'deg');
  dial.style.setProperty('--needle-angle',(arc-130)+'deg');
  dial.style.setProperty('--needle-opacity',valid?'1':'.22');
  // The exact reading stays visible above 1 Gbps even if the needle saturates.
  dial.setAttribute('aria-label',phase+': '+(typeof n==='number'?fmt(n):n)+' '+unit);
}

function ensureActive(context){if(context!==current||context.signal.aborted)throw new DOMException('Cancelled','AbortError');}
async function request(context,path,options={}){
  ensureActive(context);
  // Per-request deadline prevents a slow or unavailable connection hanging the page.
  const ac=new AbortController(),abort=()=>ac.abort(context.signal.reason);
  context.signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>ac.abort(new DOMException('Request timeout','TimeoutError')),context.mode==='auto'?4000:35000);
  try{
    const r=await fetch(root+path,{...options,headers:{...(context.session?{'X-Chopa-Speed-Session':context.session}:{Authorization:'Bearer '+localStorage.getItem('chopa_token')}),...(options.headers||{})},cache:'no-store',credentials:'same-origin',signal:ac.signal});
    if(!r.ok){const err=await r.json().catch(()=>null);throw new Error(err?.error||'Speed Test haipatikani (HTTP '+r.status+').');}
    // consume inside deadline to cover streaming body, not only response headers
    if(options.consume)return await options.consume(r);
    return await r.json();
  }catch(e){
    if(context.signal.aborted)throw e;
    if(ac.signal.aborted)throw new Error('Test imechukua muda mrefu. Jaribu tena ukiwa na Internet imara.');
    throw e;
  }finally{clearTimeout(timer);context.signal.removeEventListener('abort',abort);}
}
async function down(context,part,bytes,onChunk=()=>{}){
  return request(context,'download?part='+part+'&bytes='+bytes,{consume:async response=>{
    if(!response.body)throw new Error('Browser haipokei download stream.');
    const reader=response.body.getReader();let total=0;
    try{while(true){ensureActive(context);const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>bytes){await reader.cancel();throw Error('Invalid download size');}onChunk(value.byteLength);}}
    finally{reader.releaseLock();}
    if(total!==bytes)throw Error('Download haikukamilika.');
    return total;
  }});
}
function makeBlob(bytes){
  const block=crypto.getRandomValues(new Uint8Array(65536)),chunks=[];
  for(let left=bytes;left>0;left-=block.length)chunks.push(left>=block.length?block:block.subarray(0,left));
  return new Blob(chunks,{type:'application/octet-stream'});
}
async function up(context,part,bytes){
  const r=await request(context,'upload?part='+part+'&bytes='+bytes,{method:'POST',body:makeBlob(bytes)});
  if(r.bytes!==bytes)throw Error('Upload haikukamilika.');
  return r.bytes;
}
const rate=(bytes,ms)=>bytes*8/Math.max(ms,1)/1000;
function sizeFromPilot(bytes,ms,max){return Math.floor(clamp(bytes/Math.max(ms,1)*2800/4,256*K,max)/K)*K;}
async function runTest(mode="manual"){
  if(current||lockPending)return;
  // A single shared browser engine: don't overlap tests from NOC and Speed Test
  // tabs. The Worker also enforces one automatic start per account per window.
  const locks=globalThis.navigator?.locks;
  if(account&&locks){
    lockPending=true;
    try{
      await locks.request('chopanet-speed:'+account,{ifAvailable:true},async lock=>{
        if(!lock){next=Date.now()+1000;return;}
        if(mode==='auto'&&(!active()||!enabled))return;
        await performTest(mode);
      });
    }catch(e){say('Speed Test haijaanza. Jaribu tena.',true);next=Date.now()+interval*1000;}
    finally{lockPending=false;restoreShared();}
    return;
  }
  return performTest(mode);
}
async function performTest(mode="manual"){
  if(current)return;
  const controller=new AbortController(),context={controller,signal:controller.signal,session:null,mode,startedAt:performance.now()};
  const deadline=mode==='auto'?setTimeout(()=>controller.abort(new DOMException('Quick test timeout','TimeoutError')),cycleMs+500):null;
  current=context;start.disabled=mode==='manual';$('native-cancel').hidden=false;
  if(mode==='manual')['native-down','native-up','native-ping','native-jitter','native-time'].forEach(id=>set(id,'—'));
  progress(0);gauge('CONNECTING','—');say('Inaunganisha ChopaNet server…');
  try{
    const auth=localStorage.getItem('chopa_token');if(!auth)throw Error('Ingia kwenye Admin Dashboard kwanza.');
    const started=performance.now();
    const session=await request(context,mode==='auto'?'start?mode=auto':'start',{method:'POST'});context.session=session.session;context.startRtt=performance.now()-started;
    if(!context.session)throw Error('Speed Test API haijapatikana.');
    ensureActive(context);
    if(mode==='auto'){
      await quickTest(context);context.complete=true;return;
    }
    gauge('PING / JITTER','—','ms');say('Inapima muda wa mawasiliano…');
    await request(context,'ping?part=0'); // warm connection
    const samples=[];
    for(let i=1;i<=5;i++){const t=performance.now();await request(context,'ping?part='+i);ensureActive(context);samples.push(performance.now()-t);progress(3+i*3);}
    const ping=samples.reduce((a,b)=>a+b,0)/samples.length,jitter=samples.slice(1).reduce((n,x,i)=>n+Math.abs(x-samples[i]),0)/(samples.length-1);
    set('native-ping',fmt(ping));set('native-jitter',fmt(jitter));gauge('HTTP PING',ping,'ms');
    say('Inapima Download…');gauge('DOWNLOAD','—');progress(20);
    let t=performance.now();const pilot=await down(context,0,M);let elapsed=performance.now()-t;
    const dsize=sizeFromPilot(pilot,elapsed,mode==='auto'?M:16*M),dtotal=dsize*4;let received=0,lastDraw=0;t=performance.now();
    const chunks=await Promise.all(Array.from({length:4},(_,i)=>down(context,i+1,dsize,n=>{
      received+=n;const now=performance.now();if(now-lastDraw>100||received===dtotal){lastDraw=now;gauge('DOWNLOAD',rate(received,now-t));progress(20+received/dtotal*40);}
    })));
    ensureActive(context);const d=rate(chunks.reduce((a,b)=>a+b,0),performance.now()-t);
    set('native-down',fmt(d));gauge('DOWNLOAD',d);progress(60);
    say('Inapima Upload…');gauge('UPLOAD','—');
    t=performance.now();const pilotUp=await up(context,0,256*K);elapsed=performance.now()-t;
    const usize=sizeFromPilot(pilotUp,elapsed,mode==='auto'?512*K:8*M),utotal=usize*4;let sent=0;t=performance.now();
    const sends=await Promise.all(Array.from({length:4},(_,i)=>up(context,i+1,usize).then(n=>{ensureActive(context);sent+=n;gauge('UPLOAD',rate(sent,performance.now()-t));progress(60+sent/utotal*39);return n;})));
    ensureActive(context);const u=rate(sends.reduce((a,b)=>a+b,0),performance.now()-t);
    set('native-up',fmt(u));gauge('TEST COMPLETE',d);progress(100);
    set('native-time','Kipimo: '+new Date().toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'})+' EAT');
    say((mode==='auto'?'Auto test':'Full test')+' imekamilika. Matokeo ni makadirio ya kasi ya kifaa hiki hadi ChopaNet.');
    results.push({at:publishSample(d,u,ping,jitter,mode),download_mbps:d,upload_mbps:u});if(results.length>96)results.shift();renderHistory();
  }catch(e){
    const aborted=context.signal.aborted&&context.signal.reason?.name!=='TimeoutError';
    controller.abort();
    // Clear incomplete results instead of presenting a partial test as complete.
    ['native-down','native-up','native-ping','native-jitter'].forEach(id=>set(id,'—'));progress(0);gauge(aborted?'CANCELLED':'TEST FAILED','—');
    say(aborted?'Test imesitishwa.':(e.message||'Imeshindwa kufanya test. Jaribu tena.'),!aborted);
    if(!aborted){invalidateSample();set('native-time','Kipimo hakijakamilika');results.push({at:Date.now(),download_mbps:null,upload_mbps:null});if(results.length>96)results.shift();renderHistory();}
  }finally{if(deadline!==null)clearTimeout(deadline);current=null;start.disabled=false;$('native-cancel').hidden=true;start.textContent='▶ Full Test';next=context.complete||mode==='manual'?0:Date.now()+1000;
    // Release the browser lock before starting a new measurement.
    if(enabled&&active())setTimeout(tick,0);}
 }
function sampleTime(context,ms){
  const delay=context.startedAt+ms-performance.now();
  if(delay<=0)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const cancel=()=>{clearTimeout(timer);reject(context.signal.reason);};
    const timer=setTimeout(()=>{context.signal.removeEventListener('abort',cancel);resolve();},delay);
    context.signal.addEventListener('abort',cancel,{once:true});
  });
}
async function quickTest(context){
  const samples=[context.startRtt],times={download:0,upload:0},counts={download:0,upload:0};
  let ping,jitter,part=0;
  // Fixed offsets keep network latency out of the sampling schedule.
  const slots=['ping','download','ping','upload','ping','ping','download','ping','upload','ping'];
  for(const [i,kind] of slots.entries()){
    await sampleTime(context,i*1000);
    ensureActive(context);
    if(performance.now()-context.startedAt>=cycleMs)break;
    progress(i*10);
    set('live-next','Kipimo · '+(i+1)+' / 10 s');
    const t=performance.now();
    if(kind==='ping'){
      await request(context,'ping?part='+part++);
      ensureActive(context);
      samples.push(performance.now()-t);
      ping=samples.reduce((a,b)=>a+b,0)/samples.length;
      jitter=samples.slice(1).reduce((n,x,j)=>n+Math.abs(x-samples[j]),0)/(samples.length-1);
      set('native-ping',fmt(ping));set('native-jitter',fmt(jitter));
      if(!i)gauge('PING',ping,'ms');
    }else{
      const download=kind==='download',n=++counts[kind];
      const bytes=download?await down(context,n,128*K):await up(context,n,64*K);
      ensureActive(context);
      times[kind]+=Math.max(1,performance.now()-t);
      const speed=rate(n*bytes,times[kind]);
      set(download?'native-down':'native-up',fmt(speed));gauge(kind.toUpperCase(),speed);
    }
    say('Inapima kasi · '+(i+1)+' / 10 s');
  }
  await sampleTime(context,cycleMs);
  ensureActive(context);
  if(!counts.download||!counts.upload)throw Error('Kipimo hakijakamilika.');
  const d=rate(counts.download*128*K,times.download),u=rate(counts.upload*64*K,times.upload);
  for(const [id,value] of [['native-down',d],['native-up',u],['native-ping',ping],['native-jitter',jitter]])set(id,fmt(value));
  gauge('TEST COMPLETE',d);progress(100);set('native-time','Quick test: '+new Date().toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'})+' EAT');
  say(onNoc?'Quick test imekamilika · makadirio ya kasi.':'Auto test imekamilika. Hili ni kipimo kifupi; tumia Full Test kupima kasi kamili kwa usahihi zaidi.');
  results.push({at:publishSample(d,u,ping,jitter,'auto'),download_mbps:d,upload_mbps:u});if(results.length>96)results.shift();renderHistory();
}
start.onclick=async()=>{
  if(current?.mode==='auto'){
    current.controller.abort();
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  return runTest('manual');
};
$('native-cancel').onclick=()=>{if(current?.mode==='auto')$('live-toggle').onclick();else if(current)current.controller.abort();};
function drawHistory(canvas,rows){
  if(!canvas)return;const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const ctx=canvas.getContext('2d'),dpr=window.devicePixelRatio||1;canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  const max=Math.max(10,...rows.flatMap(x=>[x.download_mbps||0,x.upload_mbps||0])),l=44,r=12,t=13,b=28,pw=Math.max(1,w-l-r),ph=Math.max(1,h-t-b);
  ctx.font='11px system-ui';ctx.textAlign='right';
  for(let i=0;i<=4;i++){const y=t+ph*(1-i/4);ctx.strokeStyle='#375164';ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(w-r,y);ctx.stroke();ctx.fillStyle='#91a8bd';ctx.fillText((max*i/4).toFixed(0),l-6,y+4);}
  const last=rows.at(-1)?.at||0,first=rows[0]?.at||last,span=Math.max(1,last-first);
  for(const [k,c] of [['download_mbps','#28d6bd'],['upload_mbps','#68a9fd']]){
    ctx.strokeStyle=c;ctx.fillStyle=c;ctx.lineWidth=2;ctx.beginPath();let prev=false;
    rows.forEach(x=>{if(!Number.isFinite(x[k])){prev=false;return;}const px=l+pw*(rows.length===1?.5:(x.at-first)/span),py=t+ph*(1-x[k]/max);if(!prev)ctx.moveTo(px,py);else ctx.lineTo(px,py);prev=true;});ctx.stroke();
    rows.forEach(x=>{if(!Number.isFinite(x[k]))return;ctx.beginPath();ctx.arc(l+pw*(rows.length===1?.5:(x.at-first)/span),t+ph*(1-x[k]/max),3,0,Math.PI*2);ctx.fill();});
  }
  if(rows.length){ctx.fillStyle='#91a8bd';const clock=n=>new Date(n).toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam',hour:'2-digit',minute:'2-digit',second:'2-digit'});ctx.textAlign='left';ctx.fillText(clock(first),l,h-7);ctx.textAlign='right';ctx.fillText(clock(last),w-r,h-7);}
}
function renderHistory(){
  set('live-count',results.filter(x=>x.download_mbps!==null).length+' samples');if($('live-empty'))$('live-empty').hidden=results.some(x=>x.download_mbps!==null);drawHistory($('live-chart'),results);
}
let officeRows=[],officeDue=0,officeBusy=false;
async function pollOffice(){
  if(officeBusy)return;officeBusy=true;
  try{const r=await fetch('/api/ops/speed-history',{headers:{Authorization:'Bearer '+localStorage.getItem('chopa_token')},cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Office data unavailable');const rows=await r.json();officeRows=rows.map(x=>({...x,at:x.measured_at}));const x=rows.at(-1),fresh=x&&Date.now()-x.measured_at<15000;
    for(const [id,key] of [['office-down','download_mbps'],['office-up','upload_mbps'],['office-ping','ping_ms']])set(id,x?.status==='ok'?fmt(x[key]):'—');
    set('office-speed-time',x?(fresh?'Latest':'STALE')+' · '+x.status+' · '+new Date(x.measured_at).toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'})+' EAT':'Washa monitoring-agent ya ofisini kupata data.');
    set('ops-live-time','Auto · 10s · '+new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam'}));
    set('office-empty',officeRows.length?'':'Hakuna vipimo vya ofisini bado.');$('office-empty').hidden=officeRows.length>0;drawHistory($('office-chart'),officeRows);
  }catch(e){set('office-speed-time','Office data unavailable · check connection');set('ops-live-time','Office refresh failed · last data');}finally{officeBusy=false;}
}
function state(text,kind){set('live-state',text);$('live-state').className=(onNoc?'section-tag ':'')+'live-pill '+kind;}
async function health(){
  if(healthBusy||!active()||!enabled)return;
  healthBusy=true;const begin=performance.now();
  try{
    const r=await fetch(root+'health',{headers:{Authorization:'Bearer '+localStorage.getItem('chopa_token')},cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('HTTP '+r.status);await r.json();
    const ping=performance.now()-begin;healthAt=Date.now();checks.push(true);set('live-connection','Online');set('live-ping',fmt(ping)+' ms');set('live-jitter',previousPing===null?'—':fmt(Math.abs(ping-previousPing))+' ms');previousPing=ping;if(!current)state('LIVE','good');
  }catch(e){checks.push(false);previousPing=null;set('live-connection','Unreachable');set('live-ping','—');set('live-jitter','—');state('NO RESPONSE','bad');}
  finally{if(checks.length>20)checks.shift();set('live-loss',Math.round(checks.filter(v=>!v).length/checks.length*100)+'%');healthBusy=false;}
}
function settings(){
  if($('live-interval'))$('live-interval').value=String(interval);set('live-toggle',enabled?'Pause':'Resume');
}
$('live-toggle').onclick=()=>{enabled=!enabled;localStorage.setItem('chopa_live_enabled',enabled?'1':'0');if(!enabled&&current?.mode==='auto')current.controller.abort();if(enabled){next=0;nextHealth=0;}settings();tick();};
let tickBusy=false;
async function tick(){
  if(tickBusy)return;tickBusy=true;
  try{
    if(!active()){if(current?.mode==='auto')current.controller.abort();return;}
    const now=Date.now();
    if(!onNoc&&now>=officeDue){officeDue=now+cycleMs;void pollOffice();}
    if(!enabled){state('PAUSED','');set('live-next','Auto monitoring paused · last result');set('live-connection','Paused');set('live-ping','—');set('live-jitter','—');return;}
    if(now>=nextHealth){nextHealth=now+5000;if(current||checks.at(-1))void health();else await health();}
    if(current||lockPending){state('TESTING','good');return;}
    if(!active()||!enabled||current)return;
    restoreShared();
    // When there is no recent completed sample, don't present old Mbps as live.
    if(onNoc&&lastSharedAt&&Date.now()-lastSharedAt>15000){
      ['native-down','native-up','native-ping','native-jitter'].forEach(id=>set(id,'—'));
      gauge('STALE','—');progress(0);say('Kipimo cha mwisho kimepitwa na wakati. Inasubiri test mpya.',true);
    }
    if(now>=next&&healthAt&&Date.now()-healthAt<15000&&checks.at(-1)){
      next=0;void runTest('auto');state('TESTING','good');set('live-next','Speed test in progress');return;
    }
    if(checks.at(-1)&&healthAt&&Date.now()-healthAt<15000)state('LIVE','good');
    else if(checks.length)state('NO RESPONSE','bad');
    if(!healthAt||Date.now()-healthAt>15000||!checks.at(-1))set('live-next','Inasubiri connection');
    else{const seconds=Math.max(0,Math.ceil((next-Date.now())/1000));set('live-next','Next auto test '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));}
  }finally{tickBusy=false;}
}
settings();renderHistory();restoreShared();
window.addEventListener('storage',e=>{
  if(e.key==='chopa_live_enabled'){
    enabled=localStorage.getItem('chopa_live_enabled')!=='0';settings();
    if(!enabled&&current?.mode==='auto')current.controller.abort();
    if(enabled){next=0;nextHealth=0;}
  }
  if(e.key===sampleKey&&active())restoreShared();
});
window.addEventListener('hashchange',()=>{nextHealth=0;officeDue=0;setTimeout(()=>{renderHistory();tick();},50);});
document.addEventListener('visibilitychange',()=>{nextHealth=0;officeDue=0;tick();});
window.addEventListener('resize',()=>{renderHistory();drawHistory($('office-chart'),officeRows);});
setInterval(tick,1000);setTimeout(tick,250);
})();
