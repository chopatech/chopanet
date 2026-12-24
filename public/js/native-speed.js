// Old HTML can still request this filename after an update.
(() => {
  const msg=document.getElementById('native-status');
  if(msg)msg.textContent='Toleo la zamani. Fungua upya ukurasa kwa Ctrl + F5 ili kutumia RouterOS v16.';
  for(const id of ['native-start','live-toggle','native-cancel']){
    const button=document.getElementById(id);
    if(button)button.disabled=true;
  }
})();
