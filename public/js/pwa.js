if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js?v=20261220-speed5", { updateViaCache: "none" }).then(reg => reg.update()).catch(() => {});
let ev; addEventListener("beforeinstallprompt", e => { e.preventDefault(); ev = e; if (localStorage.getItem("chopa_noinstall")) return;
  const d = document.createElement("div"); d.className = "install noprint";
  d.innerHTML = '<img src="/icon-192.png" alt=""><div><b>Install Chopanet</b><small>Sakinisha kwenye simu</small></div><button class="btn sm" id="ib">Install</button><button class="btn ghost sm" id="ix">×</button>';
  document.body.append(d); d.querySelector("#ib").onclick = async () => { ev.prompt(); await ev.userChoice; d.remove(); };
  d.querySelector("#ix").onclick = () => { localStorage.setItem("chopa_noinstall", 1); d.remove(); }; });
