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
Customer picks a package -> Worker calls `POST /v1/collections/wallet-push` (Idempotency-Key = our reference) -> customer approves on phone -> InfinityPay sends `collection.success` to `/api/pay/webhook` -> Worker verifies the signature, acknowledges quickly, then issues the voucher and pushes it to the router in a background task. If a webhook is missed, the portal's status poll asks Infinity Pay directly after 20s.

1. Dashboard: create an API key (scopes `collections:write`, `collections:read`); `sk_test_...` for sandbox, `sk_live_...` after KYC.
2. `wrangler secret put INFINITYPAY_API_KEY` (needs `collections:write` and `collections:read` scopes). The direct wallet-push endpoint identifies your business from this API key; no merchant ID is sent.
3. InfinityPay Dashboard > Webhooks: set URL to `https://<your-domain>/api/pay/webhook` and subscribe to collection events. A signing secret is optional: if configured, store it with `wrangler secret put WEBHOOK_SECRET`; otherwise the Worker verifies webhook events by looking up the collection with the API key. Test webhooks are ignored for voucher issuance.
4. Test with the sandbox key before switching to `sk_live_`.

`PAYMENTS_PROVIDER = "mock"` auto-confirms (local testing only). Any other value is live.
The Worker accepts `collection.success` and `collection.successful`; only a provider-confirmed successful collection issues a voucher.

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


## Important production checks (updated)

- Keep `PAYMENTS_PROVIDER = "live"` in production. Never use `mock` on a live hotspot.
- The InfinityPay API key must have both `collections:write` and `collections:read` scopes.
- Configure the webhook in the InfinityPay dashboard to `https://chopatech.com/api/pay/webhook` and subscribe to `collection.success`, `collection.failed`, and `collection.reversed`.
- Store the exact webhook signing secret with `wrangler secret put WEBHOOK_SECRET`. This build requires a valid signature and performs voucher creation/router delivery after returning HTTP 200, avoiding InfinityPay webhook timeouts.
- A wallet-push `202` response means only that the prompt was sent. Revenue is counted only after InfinityPay confirms `successful`.
- The portal now waits for the voucher to be pushed to MikroTik before attempting hotspot login. Failed router pushes are retried during payment-status polling and are visible in Voucher Management.
- Router REST API must be reachable by the Worker over HTTPS at `https://ROUTER_HOST:PORT/rest`. The hostname must resolve publicly (for example through a correctly configured Cloudflare Tunnel), use a valid TLS certificate, and must not be protected by a Cloudflare Access login page in front of the REST API.
- Never upload `.wrangler/` state folders or local database/cache files to source control or share them in project archives.



## Customer voucher login (four-digit token)

- New vouchers are numeric tokens of exactly four digits (`0000`–`9999`).
- Customers enter one token only. The portal sends the token as the internal MikroTik HotSpot user name and sends an empty password; customers never enter a separate username or password.
- MikroTik HotSpot still uses its internal `username` request field. Keep `http-pap` enabled on the HotSpot server profile so the external portal can submit the token.
- New vouchers pushed after this update are created on the router with an empty password. Previously issued eight-character vouchers retain their old password and remain accepted by the portal until they expire or are revoked.
- Important capacity limit: the current database schema has a globally unique `vouchers.code` column. Four digits provide only 10,000 possible codes total in that database, not 10,000 per router. Do not bulk-generate beyond the remaining unused codes.

## Automatic cash-voucher recording (MikroTik on-login)

Dashboard-generated vouchers are recorded as cash sales automatically on the first successful MikroTik login. InfinityPay vouchers are excluded because they have a `payment_id`.

1. Create a long random event secret and add it to Cloudflare Workers:
   `npx wrangler secret put HOTSPOT_EVENT_SECRET`
2. Deploy the Worker: `npx wrangler deploy`
3. On the MikroTik, set the `on-login` script on every Hotspot User Profile used by your packages (the example below assumes router ID `3`, profile `default`, and the same secret entered in step 1):

   `/ip hotspot user profile set [find name="default"] on-login="/tool fetch url=\"https://chopatech.com/api/hotspot/login?r=3&u=$user&k=YOUR_LONG_SECRET\" keep-result=no"`

Replace `YOUR_LONG_SECRET` with the exact secret. Repeat for any other profile named in your packages. The event is sent only after MikroTik accepts the voucher login. Do not share the secret publicly.


## Voucher suspension and remaining-time behavior

- Voucher Management now has **Suspend** and **Resume** controls. Suspending disables the matching Hotspot user on MikroTik and removes any active session; resuming enables that same user again.
- The package's RouterOS `limit-uptime` is set once when the voucher is pushed. RouterOS accumulates the customer's connected uptime across reconnects, so reconnecting does not reset the package to its full duration. When the cumulative allowed uptime is consumed, RouterOS disconnects/blocks further use.
- This is a connected-usage timer: it pauses while the customer is disconnected. It is not a wall-clock expiry timer that continues counting down while Wi-Fi is off.
- For an existing D1 database, run `migration-voucher-suspension.sql` once before deploying. For a brand-new database, `schema.sql` already includes the `suspended` column.
