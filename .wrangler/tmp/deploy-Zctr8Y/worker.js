var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/worker.js
var J = /* @__PURE__ */ __name((d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
var E = /* @__PURE__ */ __name((m, s = 400) => J({ error: m }, s), "E");
var te = new TextEncoder();
var b64 = /* @__PURE__ */ __name((u) => btoa(String.fromCharCode(...new Uint8Array(u))), "b64");
var unb64 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), "unb64");
var b64u = /* @__PURE__ */ __name((u) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), "b64u");
var unb64u = /* @__PURE__ */ __name((s) => unb64(s.replace(/-/g, "+").replace(/_/g, "/")), "unb64u");
var hex = /* @__PURE__ */ __name((u) => [...new Uint8Array(u)].map((x) => x.toString(16).padStart(2, "0")).join(""), "hex");
var rand = /* @__PURE__ */ __name((n) => crypto.getRandomValues(new Uint8Array(n)), "rand");
var first = /* @__PURE__ */ __name((env, sql, ...a) => env.DB.prepare(sql).bind(...a).first(), "first");
var all = /* @__PURE__ */ __name(async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results, "all");
var run = /* @__PURE__ */ __name((env, sql, ...a) => env.DB.prepare(sql).bind(...a).run(), "run");
var num = /* @__PURE__ */ __name((v) => Number.isInteger(v) ? v : NaN, "num");
var str = /* @__PURE__ */ __name((v, min, max) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max ? v.trim() : null, "str");
async function hmac(secret, data) {
  const k = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode(data)));
}
__name(hmac, "hmac");
async function hashPw(pw, salt = rand(16)) {
  const k = await crypto.subtle.importKey("raw", te.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 1e5 }, k, 256);
  return b64(salt) + "." + b64(bits);
}
__name(hashPw, "hashPw");
async function checkPw(pw, stored) {
  const [s] = stored.split(".");
  const h = await hashPw(pw, unb64(s));
  return h.length === stored.length && h.split("").reduce((a, c, i) => a | c.charCodeAt(0) ^ stored.charCodeAt(i), 0) === 0;
}
__name(checkPw, "checkPw");
async function sign(env, u) {
  const body = b64u(te.encode(JSON.stringify({ id: u.id, tv: u.token_version, exp: Math.floor(Date.now() / 1e3) + 7 * 86400 })));
  const h = b64u(te.encode('{"alg":"HS256","typ":"JWT"}'));
  return `${h}.${body}.${b64u(await hmac(env.JWT_SECRET, `${h}.${body}`))}`;
}
__name(sign, "sign");
async function authUser(req, env) {
  const t = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const [h, b, s] = t.split(".");
  if (!s) return null;
  if (b64u(await hmac(env.JWT_SECRET, `${h}.${b}`)) !== s) return null;
  let p;
  try {
    p = JSON.parse(new TextDecoder().decode(unb64u(b)));
  } catch {
    return null;
  }
  if (p.exp < Date.now() / 1e3) return null;
  const u = await first(env, "SELECT id,org_id,role,active,token_version FROM users WHERE id=?", p.id);
  return u && u.active && u.token_version === p.tv ? { id: u.id, org: u.org_id, role: u.role } : null;
}
__name(authUser, "authUser");
async function aesKey(env) {
  return crypto.subtle.importKey("raw", new Uint8Array(env.ENC_KEY.match(/../g).map((x) => parseInt(x, 16))), "AES-GCM", false, ["encrypt", "decrypt"]);
}
__name(aesKey, "aesKey");
async function encrypt(env, s) {
  const iv = rand(12);
  return b64(iv) + "." + b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), te.encode(s)));
}
__name(encrypt, "encrypt");
async function decrypt(env, s) {
  const [iv, d] = s.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(env), unb64(d)));
}
__name(decrypt, "decrypt");
var sha = /* @__PURE__ */ __name(async (s) => hex(await crypto.subtle.digest("SHA-256", te.encode(s))), "sha");
var ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var code = /* @__PURE__ */ __name(() => [...rand(8)].map((b) => ALPHA[b % 32]).join(""), "code");
var phoneTZ = /* @__PURE__ */ __name((p) => {
  const d = String(p).replace(/\D/g, "");
  return /^0[67]\d{8}$/.test(d) ? "255" + d.slice(1) : /^255[67]\d{8}$/.test(d) ? d : null;
}, "phoneTZ");
async function ros(env, r, method, path, body) {
  const res = await fetch(`https://${r.host}:${r.port}/rest${path}`, {
    method,
    headers: { Authorization: "Basic " + btoa(`${r.username}:${await decrypt(env, r.password_enc)}`), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : void 0,
    signal: AbortSignal.timeout(8e3)
  });
  if (!res.ok) throw new Error(`Router answered ${res.status}`);
  return res.json();
}
__name(ros, "ros");
var uptime = /* @__PURE__ */ __name((m) => `${Math.floor(m / 60)}h${m % 60 ? m % 60 + "m" : ""}`, "uptime");
async function newVoucher(env, org, pkg, router, payment = null) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await run(env, "INSERT INTO vouchers(org_id,package_id,router_id,code,payment_id) VALUES(?,?,?,?,?)", org, pkg, router, code(), payment);
      return first(env, "SELECT * FROM vouchers WHERE id=?", r.meta.last_row_id);
    } catch (e) {
      if (!/UNIQUE/.test(e.message)) throw e;
    }
  }
  throw new Error("code collision");
}
__name(newVoucher, "newVoucher");
async function push(env, v) {
  if (!v.router_id) return;
  const r = await first(env, "SELECT * FROM routers WHERE id=?", v.router_id), p = await first(env, "SELECT * FROM packages WHERE id=?", v.package_id);
  const body = { name: v.code, password: v.code, profile: p.profile, "limit-uptime": uptime(p.duration_minutes), comment: "chopatech:" + v.id };
  if (p.data_mb) body["limit-bytes-total"] = String(p.data_mb * 1048576);
  try {
    await ros(env, r, "PUT", "/ip/hotspot/user", body);
    await run(env, "UPDATE vouchers SET pushed=1,push_error=NULL WHERE id=?", v.id);
  } catch (e) {
    await run(env, "UPDATE vouchers SET push_error=? WHERE id=?", String(e.message).slice(0, 200), v.id);
  }
}
__name(push, "push");
async function confirm(env, ref) {
  const c = await run(env, `UPDATE payments SET status='paid',paid_at=datetime('now') WHERE reference=? AND status='pending'`, ref);
  const p = await first(env, "SELECT * FROM payments WHERE reference=?", ref);
  if (!p || !c.meta.changes) return p;
  const v = await newVoucher(env, p.org_id, p.package_id, p.router_id, p.id);
  await run(env, "UPDATE payments SET voucher_id=? WHERE id=?", v.id, p.id);
  await push(env, v);
  return first(env, "SELECT * FROM payments WHERE id=?", p.id);
}
__name(confirm, "confirm");
var pub = /* @__PURE__ */ __name((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role }), "pub");
async function register({ env, body: b }) {
  const name = str(b?.name, 2, 80), email = str(b?.email, 5, 120)?.toLowerCase();
  if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) return E("Enter your name and a valid email");
  if (typeof b.password !== "string" || b.password.length < 8) return E("Password must be at least 8 characters");
  if (await first(env, "SELECT 1 FROM users WHERE email=?", email)) return E("Email already registered", 409);
  const org = await run(env, "INSERT INTO orgs(name) VALUES(?)", str(b.business, 1, 120) || `${name}'s workspace`);
  const u = await run(env, "INSERT INTO users(org_id,name,email,password_hash) VALUES(?,?,?,?)", org.meta.last_row_id, name, email, await hashPw(b.password));
  const user = await first(env, "SELECT * FROM users WHERE id=?", u.meta.last_row_id);
  return J({ token: await sign(env, user), user: pub(user) }, 201);
}
__name(register, "register");
async function login({ env, body: b }) {
  const id = str(b?.username, 1, 120)?.toLowerCase();
  if (!id || typeof b.password !== "string") return E("Invalid request");
  const u = await first(env, "SELECT * FROM users WHERE email=?", id);
  if (!u || !u.active) return E("Invalid credentials", 401);
  if (u.locked_until && u.locked_until > Date.now()) return E("Account locked for a few minutes. Try again later.", 429);
  if (!await checkPw(b.password, u.password_hash)) {
    const n = u.failed_logins + 1;
    await run(env, "UPDATE users SET failed_logins=?,locked_until=? WHERE id=?", n >= 5 ? 0 : n, n >= 5 ? Date.now() + 15 * 6e4 : null, u.id);
    return E("Invalid credentials", 401);
  }
  await run(env, "UPDATE users SET failed_logins=0,locked_until=NULL WHERE id=?", u.id);
  return J({ token: await sign(env, u), user: pub(u) });
}
__name(login, "login");
async function forgot({ env, body: b, ctx }) {
  const email = str(b?.email, 5, 120)?.toLowerCase();
  const u = email && await first(env, "SELECT * FROM users WHERE email=? AND active=1", email);
  if (u) {
    const t = hex(rand(32));
    await run(env, "INSERT INTO reset_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)", u.id, await sha(t), Date.now() + 30 * 6e4);
    const link = `${env.APP_URL}/login.html?reset=${t}`;
    if (env.RESEND_API_KEY) ctx.waitUntil(fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM || "CHOPA TECH <onboarding@resend.dev>", to: u.email, subject: "Reset your CHOPA TECH password", text: `Reset within 30 minutes:
${link}` })
    }));
    else console.log("RESET LINK (no email provider set):", link);
  }
  return J({ ok: true });
}
__name(forgot, "forgot");
async function reset({ env, body: b }) {
  if (typeof b?.password !== "string" || b.password.length < 8) return E("Password must be at least 8 characters");
  const t = await first(env, "SELECT * FROM reset_tokens WHERE token_hash=? AND used=0 AND expires_at>?", await sha(String(b.token)), Date.now());
  if (!t) return E("Reset link is invalid or expired");
  await run(env, "UPDATE users SET password_hash=?,token_version=token_version+1,failed_logins=0,locked_until=NULL WHERE id=?", await hashPw(b.password), t.user_id);
  await run(env, "UPDATE reset_tokens SET used=1 WHERE user_id=?", t.user_id);
  return J({ ok: true });
}
__name(reset, "reset");
var me = /* @__PURE__ */ __name(async ({ env, user }) => J({ user: pub(await first(env, "SELECT * FROM users WHERE id=?", user.id)) }), "me");
async function dashboard({ env, user: { org } }) {
  const n = /* @__PURE__ */ __name(async (sql) => (await first(env, sql, org)).n, "n");
  return J({
    routers: await n("SELECT COUNT(*) n FROM routers WHERE org_id=?"),
    routersOnline: await n(`SELECT COUNT(*) n FROM routers WHERE org_id=? AND status='online'`),
    packages: await n("SELECT COUNT(*) n FROM packages WHERE org_id=? AND active=1"),
    vouchersUnused: await n(`SELECT COUNT(*) n FROM vouchers WHERE org_id=? AND status='unused'`),
    revenueToday: await n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE org_id=? AND status='paid' AND date(paid_at)=date('now')`),
    revenueMonth: await n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE org_id=? AND status='paid' AND paid_at>=date('now','start of month')`),
    salesByDay: await all(env, `SELECT date(paid_at) day,SUM(amount) total,COUNT(*) sales FROM payments WHERE org_id=? AND status='paid' AND paid_at>=date('now','-13 days') GROUP BY day ORDER BY day`, org)
  });
}
__name(dashboard, "dashboard");
var safeR = /* @__PURE__ */ __name((r) => ({ id: r.id, name: r.name, host: r.host, port: r.port, username: r.username, status: r.status, last_seen: r.last_seen }), "safeR");
var listRouters = /* @__PURE__ */ __name(async ({ env, user }) => J((await all(env, "SELECT * FROM routers WHERE org_id=?", user.org)).map(safeR)), "listRouters");
async function addRouter({ env, user, body: b }) {
  const name = str(b?.name, 1, 60), host = str(b?.host, 3, 255), un = str(b?.username, 1, 60), port = num(b?.port ?? 443);
  if (!name || !host || !un || !(port > 0 && port < 65536) || typeof b.password !== "string") return E("Fill in name, host, username and password");
  const r = await run(env, "INSERT INTO routers(org_id,name,host,port,username,password_enc) VALUES(?,?,?,?,?,?)", user.org, name, host, port, un, await encrypt(env, b.password));
  return J(safeR(await first(env, "SELECT * FROM routers WHERE id=?", r.meta.last_row_id)), 201);
}
__name(addRouter, "addRouter");
async function delRouter({ env, user, params }) {
  const r = await run(env, "DELETE FROM routers WHERE id=? AND org_id=?", +params[0], user.org);
  return r.meta.changes ? J({ ok: true }) : E("Not found", 404);
}
__name(delRouter, "delRouter");
async function testRouter({ env, user, params }) {
  const r = await first(env, "SELECT * FROM routers WHERE id=? AND org_id=?", +params[0], user.org);
  if (!r) return E("Not found", 404);
  try {
    const s = await ros(env, r, "GET", "/system/resource");
    await run(env, `UPDATE routers SET status='online',last_seen=datetime('now') WHERE id=?`, r.id);
    return J({ ok: true, board: s["board-name"], version: s.version, uptime: s.uptime });
  } catch (e) {
    await run(env, `UPDATE routers SET status='offline' WHERE id=?`, r.id);
    return E("Cannot reach router: " + e.message, 502);
  }
}
__name(testRouter, "testRouter");
var listPk = /* @__PURE__ */ __name(async ({ env, user }) => J(await all(env, "SELECT * FROM packages WHERE org_id=? AND active=1", user.org)), "listPk");
async function addPk({ env, user, body: b }) {
  const name = str(b?.name, 1, 60), price = num(b?.price), dur = num(b?.duration_minutes), mb = b?.data_mb == null ? null : num(b.data_mb);
  if (!name || !(price >= 0) || !(dur > 0) || mb !== null && !(mb > 0)) return E("Check the package name, price and duration");
  const r = await run(env, "INSERT INTO packages(org_id,name,price,duration_minutes,data_mb,profile) VALUES(?,?,?,?,?,?)", user.org, name, price, dur, mb, str(b.profile, 1, 60) || "default");
  return J(await first(env, "SELECT * FROM packages WHERE id=?", r.meta.last_row_id), 201);
}
__name(addPk, "addPk");
async function delPk({ env, user, params }) {
  const r = await run(env, "UPDATE packages SET active=0 WHERE id=? AND org_id=?", +params[0], user.org);
  return r.meta.changes ? J({ ok: true }) : E("Not found", 404);
}
__name(delPk, "delPk");
var listV = /* @__PURE__ */ __name(async ({ env, user, url }) => J(await all(env, `SELECT v.*,p.name package FROM vouchers v JOIN packages p ON p.id=v.package_id WHERE v.org_id=? ORDER BY v.id DESC LIMIT 300`, user.org)), "listV");
async function genV({ env, user, body: b }) {
  const count = num(b?.count), pid = num(b?.package_id), rid = b?.router_id == null ? null : num(b.router_id);
  if (!(count >= 1 && count <= 100) || !pid) return E("Pick a package and a count between 1 and 100");
  if (!await first(env, "SELECT 1 FROM packages WHERE id=? AND org_id=? AND active=1", pid, user.org)) return E("Package not found", 404);
  if (rid && !await first(env, "SELECT 1 FROM routers WHERE id=? AND org_id=?", rid, user.org)) return E("Router not found", 404);
  const out = [];
  for (let i = 0; i < count; i++) {
    const v = await newVoucher(env, user.org, pid, rid);
    await push(env, v);
    out.push(await first(env, "SELECT * FROM vouchers WHERE id=?", v.id));
  }
  return J(out, 201);
}
__name(genV, "genV");
async function revokeV({ env, user, params }) {
  const v = await first(env, "SELECT * FROM vouchers WHERE id=? AND org_id=?", +params[0], user.org);
  if (!v) return E("Not found", 404);
  if (v.router_id && v.pushed) {
    try {
      const r = await first(env, "SELECT * FROM routers WHERE id=?", v.router_id);
      for (const u of await ros(env, r, "GET", `/ip/hotspot/user?name=${v.code}`)) await ros(env, r, "DELETE", `/ip/hotspot/user/${u[".id"]}`);
    } catch (e) {
      return E("Router unreachable: " + e.message, 502);
    }
  }
  await run(env, `UPDATE vouchers SET status='revoked' WHERE id=?`, v.id);
  return J({ ok: true });
}
__name(revokeV, "revokeV");
var listPay = /* @__PURE__ */ __name(async ({ env, user }) => J(await all(env, "SELECT p.id,p.reference,p.phone,p.amount,p.status,p.created_at,k.name package FROM payments p JOIN packages k ON k.id=p.package_id WHERE p.org_id=? ORDER BY p.id DESC LIMIT 200", user.org)), "listPay");
async function portalPk({ env, params }) {
  const r = await first(env, "SELECT org_id,name FROM routers WHERE id=?", +params[0]);
  if (!r) return E("Unknown hotspot", 404);
  return J({ hotspot: r.name, packages: await all(env, "SELECT id,name,price,duration_minutes,data_mb FROM packages WHERE org_id=? AND active=1", r.org_id) });
}
__name(portalPk, "portalPk");
async function checkout({ env, body: b }) {
  const phone = phoneTZ(b?.phone);
  if (!phone) return E("Enter a valid Tanzanian mobile number");
  const r = await first(env, "SELECT * FROM routers WHERE id=?", num(b?.router_id));
  const pkg = r && await first(env, "SELECT * FROM packages WHERE id=? AND org_id=? AND active=1", num(b?.package_id), r.org_id);
  if (!pkg) return E("Package not available", 404);
  const ref = "CT" + Date.now().toString(36).toUpperCase() + hex(rand(3)).toUpperCase();
  await run(env, "INSERT INTO payments(org_id,package_id,router_id,reference,phone,amount) VALUES(?,?,?,?,?,?)", r.org_id, pkg.id, r.id, ref, phone, pkg.price);
  if (env.PAYMENTS_PROVIDER === "live") {
    await run(env, `UPDATE payments SET status='failed' WHERE reference=?`, ref);
    return E("Live payments not configured yet", 501);
  }
  return J({ reference: ref, amount: pkg.price }, 202);
}
__name(checkout, "checkout");
async function payStatus({ env, params }) {
  let p = await first(env, "SELECT * FROM payments WHERE reference=?", params[0]);
  if (!p) return E("Unknown reference", 404);
  if (p.status === "pending" && env.PAYMENTS_PROVIDER !== "live" && Date.now() - Date.parse(p.created_at.replace(" ", "T") + "Z") > 2e3) p = await confirm(env, p.reference);
  const v = p.voucher_id && await first(env, "SELECT code FROM vouchers WHERE id=?", p.voucher_id);
  return J({ status: p.status, voucher: v ? v.code : null });
}
__name(payStatus, "payStatus");
async function webhook({ env, raw, req, ctx }) {
  const want = hex(await hmac(env.WEBHOOK_SECRET, raw)), got = req.headers.get("X-Signature") || "";
  if (want.length !== got.length || want.split("").reduce((a, c, i) => a | c.charCodeAt(0) ^ got.charCodeAt(i), 0)) return E("Bad signature", 401);
  let e;
  try {
    e = JSON.parse(raw);
  } catch {
    return E("Bad JSON");
  }
  if (typeof e.reference !== "string") return E("Bad payload");
  if (e.status === "paid") await confirm(env, e.reference);
  else if (e.status === "failed") await run(env, `UPDATE payments SET status='failed' WHERE reference=? AND status='pending'`, e.reference);
  return J({ ok: true });
}
__name(webhook, "webhook");
var ADM = ["owner", "admin"];
var STAFF = ["owner", "admin", "manager", "cashier"];
var routes = [
  ["POST", /^\/api\/auth\/register$/, register],
  ["POST", /^\/api\/auth\/login$/, login],
  ["POST", /^\/api\/auth\/forgot-password$/, forgot],
  ["POST", /^\/api\/auth\/reset-password$/, reset],
  ["GET", /^\/api\/auth\/me$/, me, true],
  ["GET", /^\/api\/dashboard$/, dashboard, true],
  ["GET", /^\/api\/routers$/, listRouters, true],
  ["POST", /^\/api\/routers$/, addRouter, ADM],
  ["DELETE", /^\/api\/routers\/(\d+)$/, delRouter, ADM],
  ["POST", /^\/api\/routers\/(\d+)\/test$/, testRouter, [...ADM, "technician"]],
  ["GET", /^\/api\/packages$/, listPk, true],
  ["POST", /^\/api\/packages$/, addPk, ADM],
  ["DELETE", /^\/api\/packages\/(\d+)$/, delPk, ADM],
  ["GET", /^\/api\/vouchers$/, listV, true],
  ["POST", /^\/api\/vouchers\/generate$/, genV, STAFF],
  ["POST", /^\/api\/vouchers\/(\d+)\/revoke$/, revokeV, STAFF],
  ["GET", /^\/api\/payments$/, listPay, STAFF],
  ["GET", /^\/api\/pay\/packages\/(\d+)$/, portalPk],
  ["POST", /^\/api\/pay\/checkout$/, checkout],
  ["GET", /^\/api\/pay\/status\/([A-Z0-9]+)$/, payStatus],
  ["POST", /^\/api\/pay\/webhook$/, webhook]
];
var worker_default = {
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname.replace(/(.)\/$/, "$1");
    try {
      for (const [m, re, fn, auth] of routes) {
        const x = m === req.method && re.exec(p);
        if (!x) continue;
        const c = { req, env, ctx, params: x.slice(1), url: new URL(req.url) };
        if (auth) {
          c.user = await authUser(req, env);
          if (!c.user) return E("Not authenticated", 401);
          if (Array.isArray(auth) && !auth.includes(c.user.role)) return E("Not allowed for your role", 403);
        }
        if (m !== "GET" && m !== "DELETE") {
          c.raw = await req.text();
          try {
            c.body = JSON.parse(c.raw);
          } catch {
            c.body = null;
          }
        }
        return await fn(c);
      }
      return E("Not found", 404);
    } catch (e) {
      console.error(e);
      return E("Server error", 500);
    }
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
