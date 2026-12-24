const C = "chopa-router-only-v16", SHELL = ["/index.html", "/login.html", "/css/style.css", "/js/api.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener("fetch", e => { const u = new URL(e.request.url); if (u.pathname.startsWith("/network-map") || u.pathname.startsWith("/js/network-map") || e.request.method !== "GET" || u.pathname.startsWith("/api/") || u.pathname === "/portal" || u.pathname === "/portal/" || u.pathname === "/portal.html" || u.pathname === "/sw.js") return; // never cache API
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request))); });
