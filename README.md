# CHOPA TECH on Cloudflare Workers

One Worker = API (D1 database) + static UI from `/public`.

## Deploy (5 steps)
```
npm i -g wrangler && wrangler login
wrangler d1 create chopa-tech            # paste the database_id into wrangler.toml
wrangler d1 execute chopa-tech --remote --file=schema.sql
wrangler secret put JWT_SECRET           # openssl rand -hex 48
wrangler secret put ENC_KEY              # openssl rand -hex 32  (64 hex chars)
wrangler secret put WEBHOOK_SECRET       # openssl rand -hex 24
wrangler deploy
```
Local test: `wrangler d1 execute chopa-tech --local --file=schema.sql && wrangler dev`

## Pages
`login.html` (sign in / create account / forgot / reset) · `index.html` (dashboard) · `portal.html?r=ROUTER_ID` (customer pays and gets a voucher; link it from your hotspot login page).

## MikroTik (RouterOS v7 REST)
Workers can't open raw TCP/API port 8728 or reach private IPs, so the Worker talks to the router's **REST API over HTTPS**:
```
/ip service set www-ssl certificate=<valid cert> disabled=no
/user group add name=chopa policy=read,write,api,rest-api,test
/user add name=chopaapi group=chopa password=STRONG
```
The router needs a public hostname with a valid certificate (Let's Encrypt, or Cloudflare Tunnel to the router/LAN). Self-signed certs are rejected by Workers.

## Payments
`PAYMENTS_PROVIDER = "mock"` auto-confirms 2s after checkout (testing only). For real money set it to `live` and fill the TODO in `checkout()` in `src/worker.js` with your aggregator's STK-push call; point its webhook to `/api/pay/webhook` (HMAC-SHA256 of the raw body in `X-Signature`, using WEBHOOK_SECRET).

## Emails
Set `RESEND_API_KEY` (+ `MAIL_FROM`) for reset emails; without it the reset link is printed in `wrangler tail`.
## Rate limiting
Add a Cloudflare WAF rate-limit rule on `/api/auth/*` and `/api/pay/checkout`.
