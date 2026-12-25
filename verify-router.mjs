const base='https://chopatech.com';
const checks=[
 ['/api/ops/router-speed-version','RouterOS-only-v20'],
 ['/noc.html','js/router-only-v20.js'],
 ['/operations.html','js/router-only-v20.js'],
 ['/js/router-only-v20.js','/api/ops/router-speed']
];
await Promise.all(checks.map(async ([path,marker])=>{
 try{
   const r=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(12000)});
   const body=await r.text();
   if(!r.ok||!body.includes(marker))throw Error('v20 haijaonekana');
   console.log('OK',path);
 }catch(e){console.error(path,e.message);process.exitCode=1;}
}));
if(!process.exitCode) console.log('RouterOS v20 iko hewani. Pima MikroTik kwenye NOC ili kuhakiki download.');
