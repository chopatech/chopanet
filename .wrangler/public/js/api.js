async function req(path, method = "GET", body, auth = true) {
  const h = { "Content-Type": "application/json" }, t = auth && localStorage.getItem("chopa_token");
  if (auth && t) h.Authorization = "Bearer " + t;
  const r = await fetch("/api" + path, { method, headers: { ...h, "Cache-Control": "no-cache" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && auth) { localStorage.removeItem("chopa_token"); location.href = "login.html"; }
  if (!r.ok) throw new Error(d.error || "Something went wrong");
  return d;
}
const Api = {
  login: (username, password) => req("/auth/login", "POST", { username, password }, false),
  register: (b) => req("/auth/register", "POST", b, false),
  forgot: (email) => req("/auth/forgot-password", "POST", { email }, false),
  reset: (token, password) => req("/auth/reset-password", "POST", { token, password }, false),
  get: (p) => req(p), put: (p, b) => req(p, "PUT", b), post: (p, b) => req(p, "POST", b), del: (p) => req(p, "DELETE"),
  pub: { get: (p) => req(p, "GET", null, false), post: (p, b) => req(p, "POST", b, false) },
};
