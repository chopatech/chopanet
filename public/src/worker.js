import {routerSpeed,speedSetup,payload} from './router-speed.js';
import { subscribe } from './topology-live.js';
export { TopologyLive } from './topology-live.js';
import { networkMap } from './network-map.js';
import { managementSuite } from './suite.js';
import { operations } from './operations.js';

// Chopanet — Cloudflare Worker API (D1 + Web Crypto). Static UI is served from /public by the assets binding.
const J = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const E = (m, s = 400) => J({ error: m }, s);
const te = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64u = (u) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
const hex = (u) => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, '0')).join('');
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
const first = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
const num = (v) => Number.isInteger(v) ? v : NaN;
const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null;

// ---------- crypto ----------
async function hmac(secret, data) {
  const k = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(data)));
}
async function hashPw(pw, salt = rand(16)) {
  const k = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256);
  return b64(salt) + '.' + b64(bits);
}
async function checkPw(pw, stored) {
  const [s] = stored.split('.'); const h = await hashPw(pw, unb64(s));
  return h.length === stored.length && h.split('').reduce((a, c, i) => a | (c.charCodeAt(0) ^ stored.charCodeAt(i)), 0) === 0;
}
async function sign(env, u) {
  const body = b64u(te.encode(JSON.stringify({ id: u.id, tv: u.token_version, exp: Math.floor(Date.now() / 1000) + 7 * 86400 })));
  const h = b64u(te.encode('{"alg":"HS256","typ":"JWT"}'));
  return `${h}.${body}.${b64u(await hmac(env.JWT_SECRET, `${h}.${body}`))}`;
}
async function authUser(req, env) {
  const t = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const [h, b, s] = t.split('.'); if (!s) return null;
  if (b64u(await hmac(env.JWT_SECRET, `${h}.${b}`)) !== s) return null;
  let p; try { p = JSON.parse(new TextDecoder().decode(unb64u(b))); } catch { return null; }
  if (p.exp < Date.now() / 1000) return null;
  const u = await first(env, 'SELECT id,org_id,role,active,token_version FROM users WHERE id=?', p.id);
  return u && u.active && u.token_version === p.tv ? { id: u.id, org: u.org_id, role: u.role } : null;
}
async function aesKey(env) { if (!/^[0-9a-fA-F]{64}$/.test(env.ENC_KEY || '')) throw new Error('ENC_KEY_INVALID'); return crypto.subtle.importKey('raw', new Uint8Array(env.ENC_KEY.match(/../g).map(x => parseInt(x, 16))), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function encrypt(env, s) { const iv = rand(12); return b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), te.encode(s))); }
async function decrypt(env, s) { const [iv, d] = s.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(env), unb64(d))); }
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', te.encode(s)));
// New customer vouchers are six numeric digits (000000-999999).
// Continue accepting existing four-digit and legacy eight-character vouchers.
// The vouchers.code UNIQUE constraint prevents collisions across the database.
const code = () => {
  // Rejection sampling avoids modulo bias while generating a six-digit code.
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  let value;
  do { const b = rand(4); value = new DataView(b.buffer).getUint32(0); } while (value >= limit);
  return String(value % 1000000).padStart(6, '0');
};
const phoneTZ = (p) => { const d = String(p).replace(/\D/g, ''); return /^0[67]\d{8}$/.test(d) ? '255' + d.slice(1) : /^255[67]\d{8}$/.test(d) ? d : null; };

// ---------- MikroTik (RouterOS v7 REST API over HTTPS) ----------
// The router needs a public hostname with a valid certificate (e.g. via Cloudflare Tunnel). Workers can't reach private IPs.
async function ros(env, r, method, path, body, timeout=8000) {
  const res = await fetch(`https://${r.host}:${r.port}/rest${path}`, {
    method, headers: { Authorization: 'Basic ' + btoa(`${r.username}:${await decrypt(env, r.password_enc)}`), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  // Manual mode works on older Workers and prevents forwarding router credentials.
  if (res.status >= 300 && res.status < 400)
    throw new Error(`Router returned HTTP ${res.status} redirect. Check HTTPS hostname, port and REST endpoint; redirects are not followed.`);
  const raw = await res.text();
  if (!res.ok) {
    // Preserve RouterOS's diagnostic body so the dashboard can show the real
    // reason for a rejected REST request (invalid property, value, permission, etc.).
    const detail = String(raw || res.statusText || 'No response body').replace(/\s+/g, ' ').slice(0, 500);
    throw new Error(`Router answered ${res.status} (${method} ${path}): ${detail}`);
  }
  if (!raw && method !== 'GET') return null;
  let data;
  try { data=JSON.parse(raw); } catch {
    if(method==='GET')throw new Error('Router did not return REST JSON. Check the HTTPS host, port and authentication.');
    if(!raw)return null;
    throw new Error('Router returned non-JSON response; verify HTTPS REST endpoint.');
  }
  if(method==='GET'&&path.split('?')[0]==='/system/resource'&&(!data||typeof data!=='object'||Array.isArray(data)||!('board-name' in data||'version' in data||'uptime' in data||'cpu-load' in data)))
    throw new Error('Router returned unexpected resource data. Check RouterOS REST endpoint and permissions.');
  return data;
}
const uptime = (m) => `${Math.floor(m / 60)}h${m % 60 ? (m % 60) + 'm' : ''}`;

// ---------- vouchers & payments ----------
async function newVoucher(env, org, pkg, router, payment = null, cashRecordable = 1) {
  for (let i = 0; i < 100; i++) {
    try { const r = await run(env, 'INSERT INTO vouchers(org_id,package_id,router_id,code,payment_id,cash_recordable) VALUES(?,?,?,?,?,?)', org, pkg, router, code(), payment, cashRecordable);
      return first(env, 'SELECT * FROM vouchers WHERE id=?', r.meta.last_row_id); } catch (e) { if (!/UNIQUE/.test(e.message)) throw e; }
  }
  throw new Error('code collision');
}
async function push(env, v) {
  if (!v.router_id) return false;
  const r = await first(env, 'SELECT * FROM routers WHERE id=?', v.router_id), p = await first(env, 'SELECT * FROM packages WHERE id=?', v.package_id);
  if (!r || !p) { await run(env, 'UPDATE vouchers SET push_error=? WHERE id=?', 'Router or package not found', v.id); return false; }
  // Keep delivery idempotent: update an existing RouterOS user instead of
  // failing with a duplicate-name error when a previous request partly succeeded.
  try {
    const existing = await ros(env, r, 'GET', `/ip/hotspot/user?name=${encodeURIComponent(v.code)}`);
    const routerUserNow = Array.isArray(existing) ? existing[0] : null;
    const limit = Number(v.duration_seconds || (Number(p.duration_minutes) * 60));
    const body = { name: v.code, profile: p.profile, 'limit-uptime': rosDuration(limit), comment: 'chopatech:' + v.id, disabled: v.suspended ? 'true' : 'false' };
    // Six-digit new tokens and existing four-digit numeric tokens use an empty password. Preserve credentials on legacy eight-character vouchers.
    if (/^\d{4}$/.test(v.code) || /^\d{6}$/.test(v.code)) body.password = '';
    if (p.data_mb) body['limit-bytes-total'] = String(p.data_mb * 1048576);
    if (routerUserNow) await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(routerUserNow['.id'])}`, body);
    else {
      if (!/^\d{4}$/.test(v.code) && !/^\d{6}$/.test(v.code)) throw new Error('Legacy voucher is missing on router; recreate it manually or issue a new six-digit voucher');
      await ros(env, r, 'PUT', '/ip/hotspot/user', body);
    }
    await run(env, 'UPDATE vouchers SET pushed=1,push_error=NULL WHERE id=?', v.id);
    return true;
  } catch (e) { await run(env, 'UPDATE vouchers SET pushed=0,push_error=? WHERE id=?', String(e.message).slice(0, 200), v.id); return false; }
}
async function ensureVoucher(env, p) { // idempotent: heals "paid but no voucher" and "voucher not on router"
  if (!p.voucher_id) {
    const v = await newVoucher(env, p.org_id, p.package_id, p.router_id, p.id);
    const u = await run(env, 'UPDATE payments SET voucher_id=? WHERE id=? AND voucher_id IS NULL', v.id, p.id);
    if (!u.meta.changes) await run(env, `UPDATE vouchers SET status='revoked' WHERE id=?`, v.id); // lost a race; another call issued one
    p = await first(env, 'SELECT * FROM payments WHERE id=?', p.id);
  }
  const v = await first(env, 'SELECT * FROM vouchers WHERE id=?', p.voucher_id);
  if (v && v.router_id && !v.pushed) await push(env, v);
  return p;
}
async function confirm(env, ref, paidAmount) {
  let p = await first(env, 'SELECT * FROM payments WHERE reference=?', ref);
  if (!p) return p;
  if (paidAmount != null && Number(paidAmount) !== p.amount) { console.error('AMOUNT MISMATCH', ref, paidAmount, p.amount); return p; }
  await run(env, `UPDATE payments SET status='paid',paid_at=datetime('now') WHERE reference=? AND status='pending'`, ref);
  p = await first(env, 'SELECT * FROM payments WHERE reference=?', ref);
  return p.status === 'paid' ? ensureVoucher(env, p) : p;
}

// ---------- Infinity Pay (https://infinitypay.me/developers) ----------
const ipBase = (env) => env.INFINITYPAY_BASE || 'https://api.infinitypay.me';
async function ipCall(env, method, path, body, idem) {
  if (!env.INFINITYPAY_API_KEY) throw new Error('INFINITYPAY_API_KEY is not configured');
  const res = await fetch(ipBase(env) + path, { method, signal: AbortSignal.timeout(10000), body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: 'Bearer ' + env.INFINITYPAY_API_KEY, 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) {
    const err = new Error(d.error?.message || d.message || `InfinityPay HTTP ${res.status}`);
    err.providerCode = d.error?.code || d.code || `HTTP_${res.status}`;
    err.httpStatus = res.status;
    throw err;
  }
  return d.data || d;
}
async function reconcile(env, p) { // catch-up when a webhook was missed: ask Infinity Pay directly (only "successful" counts as paid)
  if (!p.provider_ref) return p;
  try {
    const c = await ipCall(env, 'GET', `/v1/collections/${encodeURIComponent(p.provider_ref)}`);
    if (c.status === 'successful') return await confirm(env, p.reference, c.amount ?? c.gross_amount);
    if (c.status === 'failed' || c.status === 'cancelled') { const failedChange=await run(env, `UPDATE payments SET status='failed' WHERE id=? AND status='pending'`, p.id); if(failedChange.meta.changes)await ops.paymentFailure(env,p.id); return await first(env, 'SELECT * FROM payments WHERE id=?', p.id); }
  } catch (e) { console.error('reconcile', e.message); }
  return p;
}

// ---------- handlers ----------
const pub = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });
async function register({ env, body: b }) {
  const name = str(b?.name, 2, 80), email = str(b?.email, 5, 120)?.toLowerCase();
  if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) return E('Enter your name and a valid email');
  if (typeof b.password !== 'string' || b.password.length < 8) return E('Password must be at least 8 characters');
  if (await first(env, 'SELECT 1 FROM users WHERE email=?', email)) return E('Email already registered', 409);
  const org = await run(env, 'INSERT INTO orgs(name) VALUES(?)', str(b.business, 1, 120) || `${name}'s workspace`);
  const u = await run(env, 'INSERT INTO users(org_id,name,email,password_hash) VALUES(?,?,?,?)', org.meta.last_row_id, name, email, await hashPw(b.password));
  const user = await first(env, 'SELECT * FROM users WHERE id=?', u.meta.last_row_id);
  return J({ token: await sign(env, user), user: pub(user) }, 201);
}
async function login({ env, body: b }) {
  const id = str(b?.username, 1, 120)?.toLowerCase();
  if (!id || typeof b.password !== 'string') return E('Invalid request');
  let u = await first(env, 'SELECT * FROM users WHERE email=?', id);
  if(!u&&!id.includes('@'))u=await first(env,'SELECT u.* FROM users u JOIN suite_profiles p ON p.user_id=u.id WHERE p.username=?',id);
  if (!u || !u.active) return E('Invalid credentials', 401);
  if (u.locked_until && u.locked_until > Date.now()) return E('Account locked for a few minutes. Try again later.', 429);
  if (!(await checkPw(b.password, u.password_hash))) {
    const n = u.failed_logins + 1;
    await run(env, 'UPDATE users SET failed_logins=?,locked_until=? WHERE id=?', n >= 5 ? 0 : n, n >= 5 ? Date.now() + 15 * 60000 : null, u.id);
    return E('Invalid credentials', 401);
  }
  await run(env, 'UPDATE users SET failed_logins=0,locked_until=NULL WHERE id=?', u.id);
  return J({ token: await sign(env, u), user: pub(u) });
}
async function forgot({ env, body: b, ctx }) { // always 200: don't reveal which emails exist
  const email = str(b?.email, 5, 120)?.toLowerCase();
  const u = email && await first(env, 'SELECT * FROM users WHERE email=? AND active=1', email);
  if (u) {
    const t = hex(rand(32));
    await run(env, 'INSERT INTO reset_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)', u.id, await sha(t), Date.now() + 30 * 60000);
    const link = `${env.APP_URL}/login.html?reset=${t}`;
    if (env.RESEND_API_KEY) ctx.waitUntil(fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || 'Chopanet <onboarding@resend.dev>', to: u.email, subject: 'Reset your Chopanet password', text: `Reset within 30 minutes:\n${link}` }) }));
    else console.log('RESET LINK (no email provider set):', link);
  }
  return J({ ok: true });
}
async function reset({ env, body: b }) {
  if (typeof b?.password !== 'string' || b.password.length < 8) return E('Password must be at least 8 characters');
  const t = await first(env, 'SELECT * FROM reset_tokens WHERE token_hash=? AND used=0 AND expires_at>?', await sha(String(b.token)), Date.now());
  if (!t) return E('Reset link is invalid or expired');
  await run(env, 'UPDATE users SET password_hash=?,token_version=token_version+1,failed_logins=0,locked_until=NULL WHERE id=?', await hashPw(b.password), t.user_id);
  await run(env, 'UPDATE reset_tokens SET used=1 WHERE user_id=?', t.user_id);
  return J({ ok: true });
}
const me = async ({ env, user }) => J({ user: pub(await first(env, 'SELECT * FROM users WHERE id=?', user.id)) });

async function dashboard({ env, user: { org } }) {
  const n = async (sql) => (await first(env, sql, org)).n;
  return J({
    routers: await n('SELECT COUNT(*) n FROM routers WHERE org_id=?'),
    routersOnline: await n(`SELECT COUNT(*) n FROM routers WHERE org_id=? AND status='online'`),
    packages: await n('SELECT COUNT(*) n FROM packages WHERE org_id=? AND active=1'),
    business: (await first(env, 'SELECT name FROM orgs WHERE id=?', org)).name,
    revenueYesterday: (await n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours')=date('now','+3 hours','-1 day')`)) + (await n(`SELECT COALESCE(SUM(amount),0) n FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours')=date('now','+3 hours','-1 day')`)),
    salesToday: (await n(`SELECT COUNT(*) n FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours')=date('now','+3 hours')`)) + (await n(`SELECT COUNT(*) n FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours')=date('now','+3 hours')`)),
    pending: await n(`SELECT COUNT(*) n FROM payments WHERE org_id=? AND status='pending'`),
    vcount: Object.fromEntries((await all(env, 'SELECT status,COUNT(*) n FROM vouchers WHERE org_id=? AND COALESCE(is_bonus,0)=0 GROUP BY status', org)).map(r => [r.status, r.n])),
    vouchersUnused: await n(`SELECT COUNT(*) n FROM vouchers WHERE org_id=? AND status='unused' AND COALESCE(is_bonus,0)=0`),
    revenueToday: (await n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours')=date('now','+3 hours')`)) + (await n(`SELECT COALESCE(SUM(amount),0) n FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours')=date('now','+3 hours')`)),
    revenueMonth: (await n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND paid_at>=datetime(date('now','+3 hours','start of month'),'-3 hours')`)) + (await n(`SELECT COALESCE(SUM(amount),0) n FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND vs.sold_at>=datetime(date('now','+3 hours','start of month'),'-3 hours')`)),
    salesByDay: await all(env, `SELECT day,SUM(total) total,SUM(sales) sales FROM (
      SELECT date(paid_at,'+3 hours') day,SUM(amount) total,COUNT(*) sales FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND paid_at>=datetime(date('now','+3 hours','-13 days'),'-3 hours') GROUP BY day
      UNION ALL
      SELECT date(vs.sold_at,'+3 hours') day,SUM(vs.amount) total,COUNT(*) sales FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND vs.sold_at>=datetime(date('now','+3 hours','-13 days'),'-3 hours') GROUP BY day
    ) GROUP BY day ORDER BY day`, org, org),
  });
}
const safeR = (r) => ({ id: r.id, name: r.name, host: r.host, port: r.port, username: r.username, status: r.status, last_seen: r.last_seen });
const listRouters = async ({ env, user }) => J((await all(env, 'SELECT * FROM routers WHERE org_id=?', user.org)).map(safeR));
async function addRouter({ env, user, body: b }) {
  const name = str(b?.name, 1, 60), host = str(b?.host, 3, 255), un = str(b?.username, 1, 60), port = num(b?.port ?? 443);
  if (!name || !host || !/^[A-Za-z0-9.-]+$/.test(host) || !un || !(port > 0 && port < 65536) || typeof b.password !== 'string') return E('Fill in name, host, username and password');
  let enc; try { enc = await encrypt(env, b.password); } catch (e) { console.error(e); return E('Server setup incomplete: the ENC_KEY secret is missing or not 64 hex characters. Run: openssl rand -hex 32 , then: wrangler secret put ENC_KEY , then wrangler deploy.', 500); }
  const r = await run(env, 'INSERT INTO routers(org_id,name,host,port,username,password_enc) VALUES(?,?,?,?,?,?)', user.org, name, host, port, un, enc);
  return J(safeR(await first(env, 'SELECT * FROM routers WHERE id=?', r.meta.last_row_id)), 201);
}
async function delRouter({ env, user, params }) { const r = await run(env, 'DELETE FROM routers WHERE id=? AND org_id=?', +params[0], user.org); return r.meta.changes ? J({ ok: true }) : E('Not found', 404); }
async function testRouter({ env, user, params }) {
  const r = await first(env, 'SELECT * FROM routers WHERE id=? AND org_id=?', +params[0], user.org); if (!r) return E('Not found', 404);
  try { const s = await ros(env, r, 'GET', '/system/resource'); await run(env, `UPDATE routers SET status='online',last_seen=datetime('now') WHERE id=?`, r.id); return J({ ok: true, board: s['board-name'], version: s.version, uptime: s.uptime }); }
  catch (e) { await run(env, `UPDATE routers SET status='offline' WHERE id=?`, r.id); return E('Cannot reach router: ' + e.message, 502); }
}
const listPk = async ({ env, user }) => J(await all(env, `SELECT p.*,r.name router_name,COALESCE((SELECT COUNT(*) FROM vouchers v WHERE v.package_id=p.id AND v.org_id=p.org_id),0) total_users,COALESCE((SELECT COUNT(*) FROM vouchers v WHERE v.package_id=p.id AND v.org_id=p.org_id AND v.status='active'),0) active_users FROM packages p LEFT JOIN routers r ON r.id=p.router_id AND r.org_id=p.org_id WHERE p.org_id=? AND p.active=1 ORDER BY p.id DESC`, user.org));
async function savePk({ env, user, body: b, params, update=false }) {
  const name = str(b?.name, 1, 60), price = num(b?.price), dur = num(b?.duration_minutes), mb = b?.data_mb == null || b.data_mb === '' ? null : num(b.data_mb), rid = b?.router_id == null || b.router_id === '' ? null : num(b.router_id), down = num(b?.download_mbps ?? 0), up = num(b?.upload_mbps ?? 0), profile = str(b?.profile, 1, 60) || 'default';
  if (!name || !(price >= 0) || !(dur > 0) || (mb !== null && !(mb > 0)) || !(down >= 0) || !(up >= 0)) return E('Check the plan name, price, duration, data quota and speed limits');
  if (rid !== null && !(await first(env,'SELECT id FROM routers WHERE id=? AND org_id=?',rid,user.org))) return E('Selected router was not found',404);
  if(update){const id=+params[0],r=await run(env,'UPDATE packages SET name=?,price=?,duration_minutes=?,data_mb=?,profile=?,router_id=?,download_mbps=?,upload_mbps=? WHERE id=? AND org_id=? AND active=1',name,price,dur,mb,profile,rid,down,up,id,user.org);return r.meta.changes?J(await first(env,'SELECT * FROM packages WHERE id=?',id)):E('Plan not found',404);}
  const r = await run(env, 'INSERT INTO packages(org_id,name,price,duration_minutes,data_mb,profile,router_id,download_mbps,upload_mbps) VALUES(?,?,?,?,?,?,?,?,?)', user.org, name, price, dur, mb, profile, rid, down, up);
  return J(await first(env, 'SELECT * FROM packages WHERE id=?', r.meta.last_row_id), 201);
}
async function addPk(ctx) { return savePk(ctx); }
async function editPk(ctx) { return savePk({...ctx,update:true}); }
async function delPk({ env, user, params }) { const r = await run(env, 'UPDATE packages SET active=0 WHERE id=? AND org_id=?', +params[0], user.org); return r.meta.changes ? J({ ok: true }) : E('Not found', 404); }
const listV = async ({ env, user }) => J(await all(env, `SELECT v.*,p.name package,p.price package_price,p.duration_minutes,p.data_mb, pay.phone, pay.amount payment_amount, pay.status payment_status, CASE WHEN pay.id IS NOT NULL THEN 'ONLINE' WHEN vs.id IS NOT NULL THEN 'CASH' ELSE 'VOUCHER' END payment_method, COALESCE(pay.paid_at,vs.sold_at) paid_at FROM vouchers v JOIN packages p ON p.id=v.package_id LEFT JOIN payments pay ON pay.id=v.payment_id LEFT JOIN voucher_sales vs ON vs.voucher_id=v.id WHERE v.org_id=? AND v.deleted_at IS NULL ORDER BY v.id DESC LIMIT 10000`, user.org));
async function genV({ env, user, body: b }) {
  const count = num(b?.count), pid = num(b?.package_id), rid = b?.router_id == null ? null : num(b.router_id);
  if (!(count >= 1 && count <= 100) || !pid) return E('Pick a package and a count between 1 and 100');
  if (!(await first(env, 'SELECT 1 FROM packages WHERE id=? AND org_id=? AND active=1', pid, user.org))) return E('Package not found', 404);
  if (rid && !(await first(env, 'SELECT 1 FROM routers WHERE id=? AND org_id=?', rid, user.org))) return E('Router not found', 404);
  const out = [];
  const isBonus = b?.source === 'bonus';
  for (let i = 0; i < count; i++) {
    // Bonus vouchers are free: mark them separately and disable cash-sale recording.
    const v = await newVoucher(env, user.org, pid, rid, null, isBonus ? 0 : 1);
    if (isBonus) await run(env, 'UPDATE vouchers SET is_bonus=1 WHERE id=? AND org_id=?', v.id, user.org);
    await push(env, v);
    out.push(await first(env, 'SELECT * FROM vouchers WHERE id=?', v.id));
  }
  return J(out, 201);
}
// MikroTik on-login callback: only a successful hotspot login starts validity and records eligible cash sales.
function rosSeconds(value) {
  if (!value || typeof value !== 'string') return 0;
  const units = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  for (const m of value.matchAll(/(\d+)(w|d|h|m|s)/g)) total += Number(m[1]) * units[m[2]];
  return total;
}
function rosDuration(seconds) {
  let n = Math.max(1, Math.floor(seconds));
  const parts = [];
  for (const [unit, size] of [['w',604800],['d',86400],['h',3600],['m',60],['s',1]]) {
    const v = Math.floor(n / size); if (v) { parts.push(v + unit); n -= v * size; }
  }
  return parts.join('') || '1s';
}
async function routerUser(env, r, code) {
  const users = await ros(env, r, 'GET', `/ip/hotspot/user?name=${encodeURIComponent(code)}`);
  return Array.isArray(users) ? users[0] : null;
}
async function disconnectVoucher(env, v, disabled = true) {
  if (!v.router_id) return;
  const r = await first(env, 'SELECT * FROM routers WHERE id=?', v.router_id);
  if (!r) return;
  const u = await routerUser(env, r, v.code);
  if (u) await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(u['.id'])}`, { disabled: disabled ? 'true' : 'false' });
  const active = await ros(env, r, 'GET', `/ip/hotspot/active?user=${encodeURIComponent(v.code)}`);
  if (Array.isArray(active)) for (const a of active) await ros(env, r, 'DELETE', `/ip/hotspot/active/${encodeURIComponent(a['.id'])}`);
}
async function hotspotLogin({ env, url }) {
  const routerId = num(Number(url.searchParams.get('r')));
  const voucherCode = str(url.searchParams.get('u'), 4, 40);
  const secret = url.searchParams.get('k') || '';
  if (!env.HOTSPOT_EVENT_SECRET || secret !== env.HOTSPOT_EVENT_SECRET) return E('Unauthorized', 401);
  if (!routerId || !voucherCode) return E('Missing router or voucher', 400);
  let v = await first(env, `SELECT v.*,p.price,p.duration_minutes FROM vouchers v JOIN packages p ON p.id=v.package_id WHERE v.router_id=? AND v.code=?`, routerId, voucherCode);
  if (!v) return E('Voucher not found for this router', 404);
  if (v.suspended || v.status === 'revoked') {
    try { await disconnectVoucher(env, v, true); } catch (e) { console.error('blocked voucher disconnect failed', e.message); }
    return E('Voucher is suspended or revoked', 403);
  }
  const now = Date.now();
  const totalSeconds = Math.max(1, Number(v.duration_seconds) || Number(v.duration_minutes) * 60);
  const r = await first(env, 'SELECT * FROM routers WHERE id=?', routerId);
  if (!r) return E('Router not found', 404);
  let u;
  try { u = await routerUser(env, r, voucherCode); }
  catch (e) { console.error('voucher recovery lookup failed', voucherCode, e.message); return E('Network temporarily unavailable. Please try again.', 503); }
  if (!u) return E('Voucher is missing on the router. Please contact the hotspot operator.', 503);
  const consumedSeconds = rosSeconds(u.uptime);
  const remaining = Math.max(0, totalSeconds - consumedSeconds);
  if (remaining <= 0) {
    await run(env, `UPDATE vouchers SET status='expired' WHERE id=? AND status<>'revoked'`, v.id);
    try { await disconnectVoucher(env, v, true); } catch (e) { console.error('consumed voucher disconnect failed', e.message); }
    return E('Voucher time has been fully used', 403);
  }
  if (!v.activated_at) {
    const expires = now + remaining * 1000;
    await run(env, `UPDATE vouchers SET activated_at=?,expires_at=?,duration_seconds=?,status='active' WHERE id=? AND activated_at IS NULL`, now, expires, totalSeconds, v.id);
  } else {
    // Keep the expiry timestamp as an estimated display value only. Actual
    // expiry is enforced by cumulative RouterOS uptime, not wall-clock time.
    await run(env, `UPDATE vouchers SET expires_at=?,duration_seconds=?,status='active' WHERE id=? AND status<>'revoked'`, now + remaining * 1000, totalSeconds, v.id);
  }
  await run(env, `UPDATE vouchers SET last_login_at=? WHERE id=?`, now, v.id);
  if (v.payment_id == null && Number(v.cash_recordable) === 1 && Number(v.price) > 0) {
    await run(env, `INSERT OR IGNORE INTO voucher_sales(org_id,voucher_id,package_id,amount,method,reference,sold_by) VALUES(?,?,?,?,'cash',?,NULL)`, v.org_id, v.id, v.package_id, v.price, 'CASH-' + v.id);
  }
  try {
    await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(u['.id'])}`, { 'limit-uptime': rosDuration(totalSeconds), disabled: 'false' });
  } catch (e) { console.error('voucher timer sync failed', voucherCode, e.message); return E('Could not restore voucher on router. Please try again.', 502); }
  return J({ ok: true, recovered: Boolean(v.activated_at), remaining_seconds: remaining, recorded: v.payment_id == null && Number(v.cash_recordable) === 1 && Number(v.price) > 0, expires_at: now + remaining * 1000 });
}

async function retryPush({ env, user, params }) {
  const v = await first(env, 'SELECT * FROM vouchers WHERE id=? AND org_id=?', +params[0], user.org);
  if (!v) return E('Voucher not found', 404);
  if (!v.router_id) return E('This voucher has no router assigned', 409);
  if (v.status === 'revoked' || v.status === 'expired') return E('Expired or revoked vouchers cannot be pushed', 409);
  const ok = await push(env, v);
  const fresh = await first(env, 'SELECT pushed,push_error FROM vouchers WHERE id=?', v.id);
  return ok ? J({ ok: true, pushed: true }) : E(fresh?.push_error || 'Router push failed', 502);
}

async function expireVouchers(env) {
  // Enforce voucher validity using RouterOS cumulative user uptime. A phone
  // shutdown, power cut, or router outage therefore does not consume time.
  // When a router comes back online this task also re-enables vouchers that
  // were incorrectly expired by the older wall-clock implementation.
  const routers = await all(env, 'SELECT * FROM routers');
  for (const r of routers) {
    const vouchers = await all(env, `SELECT v.*,COALESCE(v.duration_seconds,p.duration_minutes*60) total_seconds
      FROM vouchers v JOIN packages p ON p.id=v.package_id
      WHERE v.router_id=? AND v.activated_at IS NOT NULL AND v.status<>'revoked'`, r.id);
    if (!vouchers.length) continue;
    try {
      const users = await ros(env, r, 'GET', '/ip/hotspot/user');
      const byName = new Map((Array.isArray(users) ? users : []).map(u => [u.name, u]));
      for (const v of vouchers) {
        const u = byName.get(v.code);
        if (!u) continue; // Do not destroy recoverable vouchers if router config is temporarily incomplete.
        const used = rosSeconds(u.uptime), total = Math.max(1, Number(v.total_seconds));
        if (used >= total) {
          if (v.status !== 'expired' || u.disabled !== 'true') {
            try { await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(u['.id'])}`, { disabled: 'true', 'limit-uptime': rosDuration(total) }); } catch {}
          }
          await run(env, `UPDATE vouchers SET status='expired',duration_seconds=? WHERE id=? AND status<>'revoked'`, total, v.id);
        } else {
          // Restore sessions with remaining time after a router restart/outage.
          try { await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(u['.id'])}`, { disabled: v.suspended ? 'true' : 'false', 'limit-uptime': rosDuration(total) }); }
          catch (e) { console.error('voucher auto-recovery failed', v.code, e.message); continue; }
          await run(env, `UPDATE vouchers SET status=?,duration_seconds=?,expires_at=? WHERE id=? AND status<>'revoked'`, used > 0 ? 'active' : 'unused', total, Date.now() + (total - used) * 1000, v.id);
        }
      }
    } catch (e) { console.error('router voucher recovery check failed', r.id, e.message); }
  }
}

async function sellV({ env, user, params }) {
  const id = num(+params[0]);
  const v = await first(env, `SELECT v.*,p.price,p.name package FROM vouchers v JOIN packages p ON p.id=v.package_id WHERE v.id=? AND v.org_id=?`, id, user.org);
  if (!v) return E('Voucher not found', 404);
  if (v.status === 'revoked' || v.status === 'expired') return E('This voucher cannot be sold');
  if (Number(v.cash_recordable) !== 1) return E('This voucher is not enabled for cash-sale recording', 409);
  if (!v.activated_at) return E('Voucher haijaunganishwa na mteja bado; mauzo yatarekodiwa baada ya login.', 409);
  const existing = await first(env, 'SELECT * FROM voucher_sales WHERE voucher_id=?', id);
  if (existing) return E('This voucher has already been recorded as sold', 409);
  const amount = v.price;
  if (!(amount > 0)) return E('Free packages cannot be recorded as cash sales');
  const reference = 'CASH-' + v.id + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  await run(env, `INSERT INTO voucher_sales(org_id,voucher_id,package_id,amount,method,reference,sold_by) VALUES(?,?,?,?,'cash',?,?)`, user.org, v.id, v.package_id, amount, reference, user.id);
  return J({ ok: true, reference, amount, method: 'cash' }, 201);
}
async function setVoucherSuspended({ env, user, params }, suspended) {
  const id = num(+params[0]);
  const v = await first(env, 'SELECT * FROM vouchers WHERE id=? AND org_id=?', id, user.org);
  if (!v) return E('Voucher not found', 404);
  if (v.status === 'revoked' || v.status === 'expired') return E('Expired or revoked vouchers cannot be changed', 409);
  if (v.router_id && v.pushed) {
    const r = await first(env, 'SELECT * FROM routers WHERE id=? AND org_id=?', v.router_id, user.org);
    if (!r) return E('Router not found', 404);
    try {
      const users = await ros(env, r, 'GET', `/ip/hotspot/user?name=${encodeURIComponent(v.code)}`);
      if (!users.length) return E('Voucher user is missing on the router', 404);
      await ros(env, r, 'PATCH', `/ip/hotspot/user/${encodeURIComponent(users[0]['.id'])}`, { disabled: suspended ? 'true' : 'false' });
      if (suspended) {
        const active = await ros(env, r, 'GET', `/ip/hotspot/active?user=${encodeURIComponent(v.code)}`);
        for (const a of active) await ros(env, r, 'DELETE', `/ip/hotspot/active/${a['.id']}`);
      }
    } catch (e) { return E('Could not update MikroTik: ' + e.message, 502); }
  }
  await run(env, 'UPDATE vouchers SET suspended=? WHERE id=? AND org_id=?', suspended ? 1 : 0, id, user.org);
  return J({ ok: true, suspended });
}
async function suspendV(c) { return setVoucherSuspended(c, true); }
async function resumeV(c) { return setVoucherSuspended(c, false); }
async function revokeV({ env, user, params }) {
  const v = await first(env, 'SELECT * FROM vouchers WHERE id=? AND org_id=? AND deleted_at IS NULL', +params[0], user.org);
  if (!v) return E('User not found', 404);
  // Remove the hotspot account and any live session first. Keep payment/sales
  // history in D1 for accurate financial reports; hide the deleted user record.
  if (v.router_id) {
    const r = await first(env, 'SELECT * FROM routers WHERE id=? AND org_id=?', v.router_id, user.org);
    if (r) {
      try {
        const active = await ros(env, r, 'GET', `/ip/hotspot/active?user=${encodeURIComponent(v.code)}`);
        if (Array.isArray(active)) for (const a of active) await ros(env, r, 'DELETE', `/ip/hotspot/active/${encodeURIComponent(a['.id'])}`);
        const users = await ros(env, r, 'GET', `/ip/hotspot/user?name=${encodeURIComponent(v.code)}`);
        if (Array.isArray(users)) for (const u of users) await ros(env, r, 'DELETE', `/ip/hotspot/user/${encodeURIComponent(u['.id'])}`);
      } catch (e) { return E('Could not delete user from MikroTik: ' + e.message, 502); }
    }
  }
  await run(env, `UPDATE vouchers SET status='revoked',suspended=1,deleted_at=? WHERE id=? AND org_id=?`, Date.now(), v.id, user.org);
  return J({ ok: true, deleted: true, history_preserved: true });
}
const listPay = async ({ env, user }) => {
  return J(await all(env, `
  SELECT * FROM (
    SELECT p.id,p.reference,p.phone,p.amount,p.status,p.created_at,k.name package
    FROM payments p JOIN packages k ON k.id=p.package_id WHERE p.org_id=?
    UNION ALL
    SELECT -vs.id AS id,vs.reference,'Cash voucher ' || v.code AS phone,vs.amount,'paid' AS status,vs.sold_at AS created_at,k.name AS package
    FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id JOIN packages k ON k.id=vs.package_id
    WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0
  ) ORDER BY created_at DESC LIMIT 200`, user.org, user.org));
};

// public hotspot portal
async function portalPk({ env, params }) {
  const r = await first(env, 'SELECT org_id,name FROM routers WHERE id=?', +params[0]); if (!r) return E('Unknown hotspot', 404);
  const st = await getSet(env, r.org_id), org = await first(env, 'SELECT name FROM orgs WHERE id=?', r.org_id);
  // Older installations can serve packages before the optional branding migration.
  let site;
  try {
    site = await first(env, 'SELECT brand FROM suite_site_brand WHERE router_id=? AND org_id=?', +params[0], r.org_id);
  } catch (err) {
    if (!/no such table:\s*(?:main\.)?suite_site_brand\b/i.test(err.message)) throw err;
  }
  return J({ hotspot:r.name, brand:site?.brand || st.brand || org.name,welcome:st.welcome||'',headline:st.headline||'',color:st.color||'',secondary:st.secondary||'',background:st.background||'',template:st.template||'classic',font:st.font||'system',logo:st.logo||'',gateway_enabled:st.gateway_enabled!==false,manual_info:st.manual_info===true,pay_number:st.manual_info===true?st.pay_number||'':'',pay_name:st.manual_info===true?st.pay_name||'':'',pay_note:st.manual_info===true?st.pay_note||'':'',packages: await all(env, 'SELECT id,name,price,duration_minutes,data_mb FROM packages WHERE org_id=? AND active=1', r.org_id) });
}
const usesMock = (env) => env.PAYMENTS_PROVIDER === 'mock'; // anything else = live (fail-safe: a typo can never open free vouchers)
async function checkout({ env, body: b }) {
  const phone = phoneTZ(b?.phone); if (!phone) return E('Weka namba sahihi ya simu ya Tanzania');
  const r = await first(env, 'SELECT * FROM routers WHERE id=?', num(b?.router_id));
  const pkg = r && await first(env, 'SELECT * FROM packages WHERE id=? AND org_id=? AND active=1', num(b?.package_id), r.org_id); // price from DB, never client
  if (!pkg) return E('Kifurushi hakipatikani', 404);
  if(pkg.price>0&&(await getSet(env,r.org_id)).gateway_enabled===false)return E('Malipo ya mtandaoni yamezimwa. Tumia vocha au wasiliana na ofisi.',409);
  // InfinityPay requires at least TZS 1,000 for Tigo/Mixx prefixes 065, 067, 071 and 077.
  const national = phone.slice(3);
  if (/^(65|67|71|77)/.test(national) && pkg.price < 1000)
    return E('Kwa namba za Tigo/Mixx, malipo ya chini ni TZS 1,000. Chagua kifurushi cha TZS 1,000 au zaidi.', 400);
  if (pkg.price === 0 && await first(env, `SELECT 1 FROM payments WHERE phone=? AND package_id=? AND created_at>datetime('now','-1 day')`, phone, pkg.id)) return E('Umeshatumia kifurushi hiki cha bure leo. Jaribu kesho au chagua kifurushi kingine.', 429);
  const recent = await first(env, `SELECT COUNT(*) n FROM payments WHERE phone=? AND status='pending' AND created_at>datetime('now','-10 minutes')`, phone);
  if (recent.n >= 3) return E('Maombi mengi ya malipo kwa namba hii. Thibitisha kwenye simu yako au subiri dakika chache.', 429);
  const ref = 'CT' + Date.now().toString(36).toUpperCase() + hex(rand(8)).toUpperCase();
  const ins = await run(env, 'INSERT INTO payments(org_id,package_id,router_id,reference,phone,amount) VALUES(?,?,?,?,?,?)', r.org_id, pkg.id, r.id, ref, phone, pkg.price);
  if (pkg.price === 0) { await confirm(env, ref, 0); return J({ reference: ref, amount: 0 }, 202); } // free trial: once per phone per day, no payment
  if (usesMock(env)) return J({ reference: ref, amount: pkg.price }, 202);
  try {
    const c = await ipCall(env, 'POST', '/v1/collections/wallet-push', { amount: `${pkg.price}.00`, currency: 'TZS', phone,
      customer_name: 'WiFi customer', reference: ref, description: `WiFi ${pkg.name}` }, ref);
    if (!c.collection_id) throw new Error('InfinityPay did not return a collection_id');
    await run(env, 'UPDATE payments SET provider_ref=? WHERE id=?', c.collection_id, ins.meta.last_row_id);
    return J({ reference: ref, amount: pkg.price }, 202);
  } catch (e) {
    console.error('checkout push failed', { message: e.message, code: e.providerCode || 'UNKNOWN', status: e.httpStatus || 0 });
    const failedChange=await run(env, `UPDATE payments SET status='failed' WHERE id=? AND status='pending'`, ins.meta.last_row_id); if(failedChange.meta.changes)await ops.paymentFailure(env,ins.meta.last_row_id);
    const safeMessage = e.providerCode === 'AMOUNT_BELOW_OPERATOR_MINIMUM'
      ? 'Kiasi hiki ni kidogo kwa mtandao wako wa simu. Chagua kifurushi cha bei ya juu.'
      : e.providerCode === 'insufficient_scope' || e.httpStatus === 403
        ? 'Huduma ya malipo haijawezeshwa kikamilifu. Tafadhali wasiliana na msimamizi wa WiFi.'
        : e.httpStatus === 401
          ? 'Huduma ya malipo haijaunganishwa vizuri. Tafadhali wasiliana na msimamizi wa WiFi.'
          : 'Ombi la malipo limekataliwa. Tafadhali jaribu tena au wasiliana na msimamizi wa WiFi.';
    return E(safeMessage, 502);
  }
}
async function payStatus({ env, params }) {
  let p = await first(env, 'SELECT * FROM payments WHERE reference=?', params[0]); if (!p) return E('Unknown reference', 404);
  const age = Date.now() - Date.parse(p.created_at.replace(' ', 'T') + 'Z');
  if (p.status === 'pending') {
    if (usesMock(env)) { if (age > 2000) p = await confirm(env, p.reference); } // testing only
    else if (age > 20000) p = await reconcile(env, p);
  } else if (p.status === 'paid') p = await ensureVoucher(env, p); // heals a missed voucher/push
  const v = p.voucher_id && await first(env, 'SELECT code,router_id,pushed,push_error FROM vouchers WHERE id=?', p.voucher_id);
  return J({ status: p.status, voucher: v ? v.code : null,
    router_ready: !!v && (!v.router_id || !!v.pushed), push_error: v?.push_error || null });
}
async function processWebhookEvent(env, e, ref, event) {
  // Signature is checked before this function is scheduled. All processing is
  // idempotent: duplicate InfinityPay deliveries cannot issue duplicate vouchers.
  if (typeof ref !== 'string') return;
  if (/^collection\.success(ful)?$/.test(event)) {
    await confirm(env, ref, e.amount ?? e.gross_amount);
  } else if (/^collection\.failed$/.test(event)) {
    const changed=await run(env, `UPDATE payments SET status='failed' WHERE reference=? AND status='pending'`, ref); if(changed.meta.changes){const failed=await first(env,'SELECT id FROM payments WHERE reference=?',ref);if(failed)await ops.paymentFailure(env,failed.id);}
  } else if (event === 'collection.reversed') {
    console.error('PAYMENT REVERSED', ref);
    await run(env, `UPDATE payments SET status='reversed' WHERE reference=? AND status='paid'`, ref);
  }
}
async function webhook({ env, raw, req, ctx }) {
  let e; try { e = JSON.parse(raw); } catch { return E('Bad JSON'); }
  // InfinityPay test deliveries must never issue real vouchers.
  if (e.test === true || e.sandbox === true) return J({ ok: true, ignored: true });
  const signature = (req.headers.get('X-Infinity-Signature') || '').toLowerCase();
  if (!env.WEBHOOK_SECRET || !signature) return E('Webhook signature is not configured', 503);
  const want = hex(await hmac(env.WEBHOOK_SECRET, raw));
  if (want.length !== signature.length || want.split('').reduce((a, c, i) => a | (c.charCodeAt(0) ^ signature.charCodeAt(i)), 0))
    return E('Bad signature', 401);

  const ref = e.merchant_reference || e.reference;
  const event = String(e.event || req.headers.get('X-Infinity-Event') || '');
  // Acknowledge quickly. Voucher creation and MikroTik REST calls can take
  // longer than InfinityPay's webhook timeout, so continue them in waitUntil.
  ctx.waitUntil(processWebhookEvent(env, e, ref, event).catch(err => {
    console.error('webhook background processing failed', { message: err.message, event, collection_id: e.collection_id || null });
  }));
  return J({ ok: true, accepted: true });
}

async function activeR({ env, user, params }) {
  const r = await first(env, 'SELECT * FROM routers WHERE id=? AND org_id=?', +params[0], user.org); if (!r) return E('Not found', 404);
  try { const a = await ros(env, r, 'GET', '/ip/hotspot/active'); return J(a.map(u => ({ user: u.user, address: u.address, uptime: u.uptime, bytesIn: +u['bytes-in'] || 0, bytesOut: +u['bytes-out'] || 0 }))); }
  catch (e) { return E('Router unreachable: ' + e.message, 502); }
}


// Read-only NOC snapshot. RouterOS counters are cumulative; the browser calculates
// short-interval Mbps from counter deltas. Unsupported endpoints are reported per router.
async function nocSummary({ env, user }) {
  const rows = await all(env, 'SELECT * FROM routers WHERE org_id=? ORDER BY id', user.org);
  const devices = await Promise.all(rows.map(async (r) => {
    const item = { id:r.id, name:r.name, host:r.host, status:'unknown', hotspot:[], pppoe:[], resources:null, interfaces:[], errors:[] };
    try {
      const [hot, ppp, resources, interfaces] = await Promise.all([
        ros(env,r,'GET','/ip/hotspot/active').catch(e=>{item.errors.push('Hotspot: '+e.message);return []}),
        ros(env,r,'GET','/ppp/active').catch(e=>{item.errors.push('PPPoE: '+e.message);return []}),
        ros(env,r,'GET','/system/resource').catch(e=>{item.errors.push('Resources: '+e.message);return null}),
        ros(env,r,'GET','/interface').catch(e=>{item.errors.push('Interfaces: '+e.message);return []})
      ]);
      item.hotspot = (Array.isArray(hot)?hot:[]).map(x=>({user:x.user||x.name||'',address:x.address||'',uptime:x.uptime||''}));
      item.pppoe = (Array.isArray(ppp)?ppp:[]).map(x=>({user:x.name||x.user||'',address:x.address||'',uptime:x.uptime||''}));
      item.resources = resources ? { board:resources['board-name']||'', version:resources.version||'', uptime:resources.uptime||'', cpuLoad:Number(resources['cpu-load']||0), freeMemory:Number(resources['free-memory']||0), totalMemory:Number(resources['total-memory']||0) } : null;
      item.interfaces = (Array.isArray(interfaces)?interfaces:[]).map(x=>({name:x.name||'',running:x.running===true||x.running==='true',rx:x['rx-byte']!=null && x['rx-byte']!=='' && Number.isFinite(Number(x['rx-byte'])) ? Number(x['rx-byte']) : null,tx:x['tx-byte']!=null && x['tx-byte']!=='' && Number.isFinite(Number(x['tx-byte'])) ? Number(x['tx-byte']) : null}));
      item.status = resources ? 'online' : 'offline';
      await run(env, "UPDATE routers SET status=?,last_seen=CASE WHEN ?='online' THEN datetime('now') ELSE last_seen END WHERE id=?", item.status,item.status,r.id);
    } catch(e) { item.status='offline'; item.errors.push(e.message); }
    return item;
  }));
  const hotspot = devices.reduce((n,d)=>n+d.hotspot.length,0);
  const pppoe = devices.reduce((n,d)=>n+d.pppoe.length,0);
  return J({ generatedAt:new Date().toISOString(), activeUsers:hotspot+pppoe, hotspotUsers:hotspot, pppoeUsers:pppoe, onlineRouters:devices.filter(d=>d.status==='online').length, totalRouters:devices.length, devices });
}

// ---------- settings, profile, notifications, sync, reports ----------
const SET = { headline: [0,80], brand: [1, 40], welcome: [0, 200], pay_number: [0, 20], pay_name: [0, 60], pay_note: [0, 300] };
async function getSet(env, org) { const r = await first(env, 'SELECT json FROM settings WHERE org_id=?', org); try { return r ? JSON.parse(r.json) : {}; } catch { return {}; } }
async function settingsGet({ env, user }) { const o = await first(env, 'SELECT name FROM orgs WHERE id=?', user.org); return J({ business: o.name, ...(await getSet(env, user.org)) }); }
async function settingsPut({ env, user, body: b }) {
  const next = await getSet(env, user.org);
  for (const [k, [mn, mx]] of Object.entries(SET)) { if (b?.[k] === undefined) continue; const v = String(b[k]).trim(); if (v.length < mn || v.length > mx) return E(`Invalid ${k.replace('_', ' ')}`); next[k] = v; }
  if (b?.color !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(b.color)) return E('Invalid colour'); next.color = b.color; }
  for (const k of ['secondary','background']) { if(b?.[k]!==undefined){if(!/^#[0-9a-fA-F]{6}$/.test(b[k]))return E('Invalid colour');next[k]=b[k];} }
  for(const [k,values] of Object.entries({template:['classic','tiles'],font:['system','rounded','serif']})){if(b?.[k]!==undefined){if(!values.includes(b[k]))return E('Invalid '+k);next[k]=b[k];}}
  if(b?.logo!==undefined){if(typeof b.logo!=='string'||b.logo.length>140000||(b.logo&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.logo)))return E('Use a PNG, JPEG or WebP logo under 100 KB');next.logo=b.logo;}
  for(const k of ['gateway_enabled','manual_info']){if(b?.[k]!==undefined){if(typeof b[k]!=='boolean')return E('Invalid option');next[k]=b[k];}}
  if (b?.business !== undefined) { const n = str(b.business, 1, 120); if (!n) return E('Invalid business name'); await run(env, 'UPDATE orgs SET name=? WHERE id=?', n, user.org); }
  await run(env, 'INSERT INTO settings(org_id,json) VALUES(?,?) ON CONFLICT(org_id) DO UPDATE SET json=excluded.json', user.org, JSON.stringify(next));
  return J({ ok: true });
}
async function profilePut({ env, user, body: b }) { const name = str(b?.name, 2, 80); if (!name) return E('Enter your name'); await run(env, 'UPDATE users SET name=? WHERE id=?', name, user.id); return J({ ok: true, name }); }
async function changePw({ env, user, body: b }) {
  if (typeof b?.password !== 'string' || b.password.length < 8) return E('New password must be at least 8 characters');
  const u = await first(env, 'SELECT * FROM users WHERE id=?', user.id);
  if (!(await checkPw(String(b.current || ''), u.password_hash))) return E('Current password is wrong', 403);
  await run(env, 'UPDATE users SET password_hash=?,token_version=token_version+1 WHERE id=?', await hashPw(b.password), u.id);
  return J({ token: await sign(env, await first(env, 'SELECT * FROM users WHERE id=?', u.id)) }); // other sessions are signed out
}
async function notifs({ env, user }) {
  const {org}=user;
  const out = [], n = async (sql) => (await first(env, sql, org)).n;
  const pend = await n(`SELECT COUNT(*) n FROM payments WHERE org_id=? AND status='pending' AND created_at<datetime('now','-10 minutes')`);
  try {
    const support=await ops.supportAlert(env,user);
    if(support) out.push(support);
  } catch(e) { console.warn('Support alerts unavailable:',e.message); }
  if (pend) out.push({ type: 'warn', text: `${pend} payment(s) pending for over 10 minutes`, go: 'tx' });
  const failed = await all(env, `SELECT phone,amount,reference,created_at FROM payments WHERE org_id=? AND status='failed' AND created_at>=datetime('now','-24 hours') ORDER BY created_at DESC LIMIT 8`, org);
  for (const p of failed) out.push({ type:'bad', text:`Malipo yameshindwa · ${p.phone} · TSh ${Number(p.amount).toLocaleString('en-US')} · ${p.reference}`, go:'tx' });
  for (const r of await all(env, `SELECT name FROM routers WHERE org_id=? AND status='offline'`, org)) out.push({ type: 'bad', text: `Router ${r.name} is offline`, go: 'status' });
  const np = await n(`SELECT COUNT(*) n FROM vouchers WHERE org_id=? AND COALESCE(is_bonus,0)=0 AND router_id IS NOT NULL AND pushed=0 AND status='unused'`);
  if (np) out.push({ type: 'bad', text: `${np} voucher(s) were not delivered to the router`, go: 'vouchers' });
  const low = await n(`SELECT COUNT(*) n FROM vouchers WHERE org_id=? AND status='unused' AND COALESCE(is_bonus,0)=0`);
  if (low < 10) out.push({ type: 'info', text: `Only ${low} unused voucher(s) left`, go: 'vouchers' });
  return J(out);
}
async function syncV({ env, user }) { // pull real usage from the routers into voucher statuses
  let updated = 0, failed = 0;
  for (const r of await all(env, 'SELECT * FROM routers WHERE org_id=?', user.org)) {
    const vs = await all(env, `SELECT * FROM vouchers WHERE org_id=? AND router_id=? AND pushed=1 AND status IN ('unused','active','used')`, user.org, r.id); if (!vs.length) continue;
    try {
      const users = new Map((await ros(env, r, 'GET', '/ip/hotspot/user')).map(u => [u.name, u])), act = new Set((await ros(env, r, 'GET', '/ip/hotspot/active')).map(a => a.user));
      for (const v of vs) { const u = users.get(v.code); let st;
        if (!u) st = v.activated_at ? 'used' : 'unused';
        else if (v.activated_at && rosSeconds(u.uptime) >= Number(v.duration_seconds || 0) && Number(v.duration_seconds || 0) > 0) st = 'expired';
        else if (act.has(v.code)) st = 'active';
        else if (v.activated_at || (u.uptime && u.uptime !== '0s')) st = 'used';
        else st = 'unused';
        if (st !== v.status) { await run(env, 'UPDATE vouchers SET status=? WHERE id=?', st, v.id); updated++; }
      }
    } catch { failed++; }
  }
  return J({ updated, routersFailed: failed });
}
async function reports({ env, user: { org }, url }) {
  const days = Math.min(Math.max(+url.searchParams.get('days') || 14, 1), 365);
  const valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
  const localToday = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const iso = d => d.toISOString().slice(0, 10);
  const endDate = valid(url.searchParams.get('to')) ? url.searchParams.get('to') : iso(localToday);
  const defaultStart = new Date(localToday); defaultStart.setUTCDate(defaultStart.getUTCDate() - days + 1);
  const startDate = valid(url.searchParams.get('from')) ? url.searchParams.get('from') : iso(defaultStart);
  if (startDate > endDate) return J({ error: 'Invalid date range' }, 400);
  const routerId = Number(url.searchParams.get('router_id')) || null;
  const a = await first(env, `SELECT COALESCE(SUM(amount),0) revenue,COUNT(*) sales FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR router_id=?)`, org, startDate, endDate, routerId, routerId);
  const b = await first(env, `SELECT COALESCE(SUM(vs.amount),0) revenue,COUNT(*) sales FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR v.router_id=?)`, org, startDate, endDate, routerId, routerId);
  return J({ days, from: startDate, to: endDate, ...{ revenue: a.revenue + b.revenue, sales: a.sales + b.sales },
    byMethod: {
      cash: await first(env, `SELECT COALESCE(SUM(vs.amount),0) total,COUNT(*) sales FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR v.router_id=?)`, org, startDate, endDate, routerId, routerId),
      gateway: await first(env, `SELECT COALESCE(SUM(amount),0) total,COUNT(*) sales FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR router_id=?)`, org, startDate, endDate, routerId, routerId)
    },
    byDay: await all(env, `SELECT day,SUM(total) total,SUM(sales) sales FROM (
      SELECT date(paid_at,'+3 hours') day,SUM(amount) total,COUNT(*) sales FROM payments WHERE org_id=? AND status='paid' AND amount>0 AND date(paid_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR router_id=?) GROUP BY day
      UNION ALL SELECT date(vs.sold_at,'+3 hours') day,SUM(vs.amount) total,COUNT(*) sales FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR v.router_id=?) GROUP BY day
    ) GROUP BY day ORDER BY day`, org, startDate, endDate, routerId, routerId, org, startDate, endDate, routerId, routerId),
    byPlan: await all(env, `SELECT name,SUM(sales) sales,SUM(total) total FROM (
      SELECT k.id,k.name,COUNT(*) sales,SUM(p.amount) total FROM payments p JOIN packages k ON k.id=p.package_id WHERE p.org_id=? AND p.status='paid' AND p.amount>0 AND date(p.paid_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR p.router_id=?) GROUP BY k.id
      UNION ALL SELECT k.id,k.name,COUNT(*) sales,SUM(vs.amount) total FROM voucher_sales vs JOIN packages k ON k.id=vs.package_id JOIN vouchers v ON v.id=vs.voucher_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR v.router_id=?) GROUP BY k.id
    ) GROUP BY id ORDER BY total DESC LIMIT 5`, org, startDate, endDate, routerId, routerId, org, startDate, endDate, routerId, routerId),
    byRouter: await all(env, `SELECT name,SUM(sales) sales,SUM(total) total FROM (
      SELECT r.id,r.name,COUNT(*) sales,SUM(p.amount) total FROM payments p JOIN routers r ON r.id=p.router_id WHERE p.org_id=? AND p.status='paid' AND p.amount>0 AND date(p.paid_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR p.router_id=?) GROUP BY r.id
      UNION ALL SELECT r.id,r.name,COUNT(*) sales,SUM(vs.amount) total FROM voucher_sales vs JOIN vouchers v ON v.id=vs.voucher_id JOIN routers r ON r.id=v.router_id WHERE vs.org_id=? AND COALESCE(v.is_bonus,0)=0 AND date(vs.sold_at,'+3 hours') BETWEEN date(?) AND date(?) AND (? IS NULL OR v.router_id=?) GROUP BY r.id
    ) GROUP BY id ORDER BY total DESC LIMIT 5`, org, startDate, endDate, routerId, routerId, org, startDate, endDate, routerId, routerId)
  });
}
const ADM = ['owner', 'admin'], STAFF = ['owner', 'admin', 'manager', 'cashier'];
const ops = operations({J,E,first,all,run,sha,encrypt,decrypt,rand,hex,phoneTZ,str});

const suite = managementSuite({J,E,first,all,run,ros,sha,hex,rand,decrypt,encrypt,phoneTZ,str,checkPw,getSet});
const mapModule=networkMap({J,E,first,all,run,ros,hmac,hex,str});
const routes = [
  ...["GET","PUT"].map(method=>[method,/^\/api\/ops\/router-speed-config$/,speedSetup({J,E,first,run}),ADM]),
  ...["GET","POST"].map(method=>[method,/^\/api\/ops\/router-speed$/,routerSpeed({J,E,first,run,ros}),method==="POST"?[...ADM,"technician"]:[...ADM,"manager","technician","cashier"]]),
  ...mapModule.routes,
  ...suite.routes,
  ...ops.routes,
  ['GET', /^\/api\/hotspot\/login$/, hotspotLogin],
  ['POST', /^\/api\/auth\/register$/, register], ['POST', /^\/api\/auth\/login$/, login],
  ['POST', /^\/api\/auth\/forgot-password$/, forgot], ['POST', /^\/api\/auth\/reset-password$/, reset],
  ['GET', /^\/api\/auth\/me$/, me, true], ['GET', /^\/api\/dashboard$/, dashboard, true],
  ['GET', /^\/api\/noc\/summary$/, nocSummary, true],
  ['GET', /^\/api\/routers$/, listRouters, true], ['POST', /^\/api\/routers$/, addRouter, ADM],
  ['DELETE', /^\/api\/routers\/(\d+)$/, delRouter, ADM], ['POST', /^\/api\/routers\/(\d+)\/test$/, testRouter, [...ADM, 'technician']],
  ['GET', /^\/api\/routers\/(\d+)\/active$/, activeR, [...ADM, 'technician', 'manager']], ['GET', /^\/api\/packages$/, listPk, true], ['POST', /^\/api\/packages$/, addPk, ADM], ['PUT', /^\/api\/packages\/(\d+)$/, editPk, ADM], ['DELETE', /^\/api\/packages\/(\d+)$/, delPk, ADM],
  ['GET', /^\/api\/vouchers$/, listV, true], ['POST', /^\/api\/vouchers\/generate$/, genV, STAFF], ['POST', /^\/api\/vouchers\/(\d+)\/sell$/, sellV, STAFF], ['POST', /^\/api\/vouchers\/(\d+)\/push$/, retryPush, STAFF], ['POST', /^\/api\/vouchers\/(\d+)\/suspend$/, suspendV, STAFF], ['POST', /^\/api\/vouchers\/(\d+)\/resume$/, resumeV, STAFF], ['POST', /^\/api\/vouchers\/(\d+)\/revoke$/, revokeV, STAFF],
  ['GET', /^\/api\/payments$/, listPay, STAFF],
  ['GET', /^\/api\/settings$/, settingsGet, true], ['PUT', /^\/api\/settings$/, settingsPut, ADM], ['PUT', /^\/api\/profile$/, profilePut, true], ['POST', /^\/api\/auth\/change-password$/, changePw, true], ['GET', /^\/api\/notifications$/, notifs, true], ['POST', /^\/api\/vouchers\/sync$/, syncV, STAFF], ['GET', /^\/api\/reports$/, reports, STAFF],
  ['GET', /^\/api\/pay\/packages\/(\d+)$/, portalPk], ['POST', /^\/api\/pay\/checkout$/, checkout],
  ['GET', /^\/api\/pay\/status\/([A-Z0-9]+)$/, payStatus], ['POST', /^\/api\/pay\/webhook$/, webhook],
];
export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(expireVouchers(env)); ctx.waitUntil(ops.tick(env).catch(e=>console.warn('Operations scheduler:',e.message))); },
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname.replace(/(.)\/$/, '$1');
    try {
      if(p==='/api/network-map/live')return await subscribe(req,env,authUser);
      if(p.startsWith('/api/ops/router-probe/'))return await payload(req,env);
      if(p==='/api/ops/router-speed-version' && req.method==='GET')return J({source:'RouterOS-only-v20'});
      if(p.startsWith('/api/ops/browser-speed/'))return E('Browser Speed Test disabled. Reload ChopaNet for RouterOS.',410);
      for (const [m, re, fn, auth] of routes) {
        const x = m === req.method && re.exec(p); if (!x) continue;
        const c = { req, env, ctx, params: x.slice(1), url: new URL(req.url) };
        if (auth) { c.user = await authUser(req, env); if (!c.user) return E('Not authenticated', 401); if (Array.isArray(auth) && !auth.includes(c.user.role)) return E('Not allowed for your role', 403); }
        if (m !== 'GET' && m !== 'DELETE') { c.raw = await req.text(); try { c.body = JSON.parse(c.raw); } catch { c.body = null; } }
        return await fn(c);
      }
      return E('Not found', 404);
    } catch (e) { console.error(e); return E('Server error', 500); }
  },
};
