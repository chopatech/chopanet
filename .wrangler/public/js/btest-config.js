(()=>{
 const form=document.getElementById('btest-config');
 const status=document.getElementById('btest-msg');
 const input=form.elements;
 const path='/ops/router-speed-config';
 let loaded=false, routers=[];
 async function init(){
   if(loaded||location.hash!=='#speed'||form.closest('article').hidden)return;
   loaded=true;
   try{
     const [items,x]=await Promise.all([Api.get('/routers'),Api.get(path)]);
     routers=items;
     input.router.replaceChildren(new Option('Chagua MikroTik',''));
     for(const r of items)input.router.add(new Option(r.name+' · '+r.host+':'+r.port,r.id));
     input.router.value=x.id||(items.length===1?items[0].id:'');
     input.address.value=x.address||'';
     input.login.value=x.login||'';
     status.textContent=x.id?'Mipangilio imehifadhiwa. Weka nenosiri tena ukibadili taarifa.':'Tumia akaunti ya seva ya BTest ya nje.';
     input.save.disabled=!items.length;
   }catch(e){status.textContent=e.message;loaded=false;}
 }
 form.onsubmit=async e=>{
   e.preventDefault();
   const r=routers.find(x=>String(x.id)===input.router.value);
   if(!r)return;
   input.save.disabled=true;
   try{
     await Api.put(path,{id:r.id,endpoint:r.host+':'+r.port,address:input.address.value.trim(),login:input.login.value.trim(),password:input.password.value});
     input.password.value='';
     location.reload();
   }catch(err){status.textContent=err.message;input.save.disabled=false;}
 };
 const panel=form.closest('article');
 new MutationObserver(init).observe(panel,{attributes:true,attributeFilter:['hidden']});
 window.addEventListener('hashchange',init);
 init();
})();
