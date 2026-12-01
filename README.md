# Chopanet on Cloudflare Workers

One Worker = API (D1 database) + static UI from `/public`.

## Deploy (5 steps)
```
npm i -g wrangler && wrangler login
wrangler d1 create chopanet            # paste the database_id into wrangler.toml
wrangler d1 execute chopanet --remote --file=schema.sql
wrangler secret put JWT_SECRET           # openssl rand -hex 48
wrangler secret put ENC_KEY              # openssl rand -hex 32  (64 hex chars)
wrangler secret put WEBHOOK_SECRET       # openssl rand -hex 24
wrangler deploy
```
Local test: `wrangler d1 execute chopanet --local --file=schema.sql && wrangler dev`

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

## Payments (Infinity Pay)
Customer picks a package -> Worker calls `POST /v1/collections/wallet-push` (Idempotency-Key = our reference) -> customer approves on phone -> Infinity Pay sends `collection.successful` to `/api/pay/webhook` -> voucher is issued and pushed to the router. If a webhook is missed, the portal's status poll asks Infinity Pay directly after 20s.

1. Dashboard: create an API key (scopes `collections:write`, `collections:read`); `sk_test_...` for sandbox, `sk_live_...` after KYC.
2. `wrangler secret put INFINITYPAY_API_KEY`; set `INFINITYPAY_MERCHANT_ID` in `wrangler.toml`.
3. Dashboard > Webhooks: URL `https://<your-domain>/api/pay/webhook`, subscribe to collection events, copy the signing secret -> `wrangler secret put WEBHOOK_SECRET`. Use "Send Test Webhook".
4. Test with the sandbox key before switching to `sk_live_`.

`PAYMENTS_PROVIDER = "mock"` auto-confirms (local testing only). Any other value is live.
Verify on first live payload that the event name is `collection.successful` (docs show both spellings; both are handled).

## Emails
Set `RESEND_API_KEY` (+ `MAIL_FROM`) for reset emails; without it the reset link is printed in `wrangler tail`.
## Rate limiting
Add a Cloudflare WAF rate-limit rule on `/api/auth/*` and `/api/pay/checkout`.

## Making customers land on the portal (MikroTik)
1. Upload `mikrotik/login.html` to the router as `hotspot/login.html` (edit `ROUTER_ID`). It forwards every new WiFi user to `portal.html`, passing the router's login URL so the portal can log them in automatically after paying or entering a voucher.
2. In the Hotspot server profile, add **HTTP PAP** to the existing `login-by` methods (do not remove other methods you still use). This portal posts the voucher credentials to the router's login URL.
3. In `mikrotik/login.html`, replace `ROUTER_ID` with the numeric router ID shown in the ChopaNet dashboard/API.
4. Walled garden (so the portal loads before login): `/ip hotspot walled-garden add dst-host=chopatech.com` (and `*.chopatech.com`).
5. Free trial: create a package with price 0. It can be claimed once per phone number per 24h.
