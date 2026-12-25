(() => {
'use strict';
const $=id=>document.getElementById(id);
const start=$('native-start');if(!start)return;
const onNoc=document.body?.dataset.speedView==='noc';
const active=()=>!document.hidden&&(onNoc||(location.hash==='#speed'&&!$('speed').hidden));
const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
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

const toggle=$('live-toggle');
let setup=false,busy=false, auto=false, next=0, poll=0, last=0, locked=0;
function display(state,message,x={},bad=false){
  set('live-state',state);
  for(const k of ['down','up','ping','jitter'])set('native-'+k,fmt(x[k]));
  gauge(x.measured?'DOWNLOAD':state,x.down??'—');
  progress(x.measured?100:0);
  say(message,bad);
  const time=x.measured?new Date(x.measured).toLocaleTimeString('en-GB',{timeZone:'Africa/Dar_es_Salaam'}):'';
  set('native-time',time?'Kipimo cha mwisho · '+time+' EAT':'');
  set('office-speed-noc',x.router?' · '+x.router:'');
  const log=$('router-log');
  if(log&&time&&last!==x.measured){
    last=x.measured;
    const row=document.createElement('p');
    row.textContent=time+' · '+x.router+' · ↓ '+fmt(x.down)+' Mbps · ↑ '+fmt(x.up)+' Mbps';
    log.prepend(row);
    if(log.children.length>30)log.lastChild.remove();
  }
}
async function refresh(test){
  if(busy||!active())return;
  busy=true; start.disabled=true;
  if(test){
    next=Date.now()+60000;
    display('TEST','MikroTik inapima download na upload…');
  }
  poll=Date.now()+10000;
  try{
    const res=await fetch('/api/ops/router-speed',{method:test?'POST':'GET',cache:'no-store',
      headers:{Authorization:'Bearer '+localStorage.getItem('chopa_token')},signal:AbortSignal.timeout(test?43000:7000)});
    const x=await res.json();
    if(!res.ok){
      if(res.status===403){auto=false;toggle.textContent='Auto · 60s';}
      throw Error(x.error||'Huduma haipatikani.');
    }
    locked=Date.now()+Math.max(0,x.remaining||0);
    if(auto)next=Math.max(next,locked);
    setup=x.status==='setup';
    toggle.disabled=setup;
    if(setup){
      auto=false;toggle.textContent='Auto · 60s';
      display('SETUP',x.router+' · Online. Kamilisha BTest kwenye Operations → Speed Test.',x);
    }
    else if(x.status==='ok')display('OK',x.router+' → BTest · TCP',x);
    else if(x.status==='running'){display('TEST',x.router+' · Kipimo kinaendelea…',x);poll=Date.now()+3000;}
    else if(x.status==='failed')display('ERROR',x.router+' · Kipimo hakijakamilika. Hakiki BTest, ruhusa na njia ya WAN.',x,true);
    else display('READY',x.router+' · Bonyeza Pima sasa.',x);
  }catch(e){
    display('ERROR',e.name==='Error'?e.message:'Mawasiliano na ChopaNet yamekatika.',{},true);
  }finally{busy=false;start.disabled=setup||Date.now()<locked;}
}
function tick(){
  if(!active())return;
  const now=Date.now();
  start.disabled=setup||busy||now<locked;
  set('live-next',auto?'Auto · '+Math.max(0,Math.ceil((next-now)/1000))+'s':locked>now?'Subiri '+Math.ceil((locked-now)/1000)+'s':'Kwa mkono');
  if(busy)return;
  if(auto&&now>=next&&now>=locked)return refresh(true);
  if(now>=poll)return refresh(false);
}
start.onclick=()=>refresh(true);
toggle.onclick=()=>{
  auto=!auto;next=locked;
  toggle.textContent=auto?'Simamisha Auto':'Auto · 60s';
  tick();
};
function reset(){poll=0;display('—','Inahakiki router…');}
document.addEventListener('visibilitychange',reset);
window.addEventListener('hashchange',reset);
setInterval(tick,1000);tick();
})();
