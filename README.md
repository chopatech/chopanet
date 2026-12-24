**Speed Test ya NOC na Operations imebadilika. Tumia ROUTER-SPEED-SW.txt ndani ya ZIP badala ya maelekezo ya zamani ya kasi hapa.**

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



## Customer voucher login (six-digit token)

- New vouchers are numeric tokens of exactly six digits (`000000`–`999999`). Existing four-digit and legacy eight-character vouchers remain accepted during transition.
- Customers enter one token only. The portal sends the token as the internal MikroTik HotSpot user name and sends an empty password; customers never enter a separate username or password.
- MikroTik HotSpot still uses its internal `username` request field. Keep `http-pap` enabled on the HotSpot server profile so the external portal can submit the token.
- New vouchers pushed after this update are created on the router with an empty password. Previously issued eight-character vouchers retain their old password and remain accepted by the portal until they expire or are revoked.
- Important capacity limit: the current database schema has a globally unique `vouchers.code` column. Six digits provide up to 1,000,000 possible codes total in that database, not 1,000,000 per router. Do not bulk-generate beyond the remaining unused codes.

## Automatic cash-voucher recording (MikroTik on-login)

Dashboard-generated vouchers are recorded as cash sales automatically on the first successful MikroTik login. InfinityPay vouchers are excluded because they have a `payment_id`.

1. Create a long random event secret and add it to Cloudflare Workers:
   `npx wrangler secret put HOTSPOT_EVENT_SECRET`
2. Deploy the Worker: `npx wrangler deploy`
3. On the MikroTik, set the `on-login` script on every Hotspot User Profile used by your packages (the example below assumes router ID `3`, profile `default`, and the same secret entered in step 1):

   `/ip hotspot user profile set [find name="default"] on-login="/tool fetch url=\"https://chopatech.com/api/hotspot/login?r=3&u=$user&k=YOUR_LONG_SECRET\" keep-result=no"`

Replace `YOUR_LONG_SECRET` with the exact secret. Repeat for any other profile named in your packages. The event is sent only after MikroTik accepts the voucher login. Do not share the secret publicly. Ensure the `on-login` script is installed on every Hotspot User Profile used by your packages.


## Voucher suspension and remaining-time behavior

- Voucher Management now has **Suspend** and **Resume** controls. Suspending disables the matching Hotspot user on MikroTik and removes any active session; resuming enables that same user again.
- The package duration starts on the first successful login and is stored as an absolute expiry timestamp. Wi-Fi-off time is deducted. On every reconnect, the Worker recalculates RouterOS `limit-uptime` as accumulated uptime plus the remaining wall-clock time.
- A Cloudflare scheduled task checks voucher usage against MikroTik cumulative user uptime every minute. Voucher time is consumed only while the customer is connected; phone shutdowns, router power cuts, and network outages do not consume the remaining time. When the router returns, the task restores the original uptime limit and re-enables vouchers that still have time remaining. Fully consumed vouchers are disabled. Apply `migration-voucher-session-recovery.sql` once to existing D1 databases.
- For an existing D1 database that already has voucher suspension enabled, run `npx wrangler d1 execute chopanet --remote --file=migration-voucher-wall-clock.sql` once before deploying. If the `suspended` column is still missing, run `migration-voucher-suspension.sql` first. For a brand-new database, `schema.sql` already includes all three columns.

## Updating an existing installation

1. Back up the D1 database.
2. Run the wall-clock migration above once (do not run it twice; SQLite will report duplicate columns).
3. Confirm `HOTSPOT_EVENT_SECRET` is configured in Workers. If it is missing, set it with `npx wrangler secret put HOTSPOT_EVENT_SECRET` and use the same value in the MikroTik profile script.
4. Deploy with `npx wrangler deploy`. The included one-minute cron trigger handles expiries.
5. Ensure the MikroTik `on-login` callback is installed on every Hotspot User Profile used by the packages. Without this callback, automatic cash recording, first-use activation and reconnect timer recalculation cannot work.

Existing vouchers that were already used before the wall-clock migration do not have a reliable first-use timestamp in the old database. Their original expiry cannot be reconstructed safely; test with newly generated vouchers first and manually retire any old voucher whose remaining time is uncertain.


## Cash voucher recording update
For an existing D1 database, apply `migration-cash-voucher-on-login.sql` once before deploying this version. Cash voucher sales are inserted only by the successful MikroTik hotspot on-login callback. Vouchers generated from the dedicated Batch Voucher Printing page are marked `cash_recordable=0` and never enter Cash Sales. Unused vouchers are not counted as sales.


## Important: cash voucher sales are recorded only after successful Wi-Fi login

- Generating a voucher, pushing it to MikroTik, or printing it does **not** create a Cash Sale.
- The Worker inserts one Cash Sale when MikroTik runs its Hotspot User Profile `on-login` event after accepting the customer's token.
- The database unique constraint on `voucher_sales.voucher_id` prevents duplicate sales when a customer reconnects.
- Batch-print vouchers are marked `cash_recordable=0` and are never added to Cash Sales.
- Online-payment vouchers are excluded from Cash Sales because they have a `payment_id`.

### Required MikroTik setup

Set the `on-login` script on **every Hotspot User Profile used by paid packages**. Replace `3` with the router's ID in ChopaNet and replace `YOUR_LONG_SECRET` with the exact `HOTSPOT_EVENT_SECRET` configured in Cloudflare:

```routeros
/ip hotspot user profile set [find name="default"] on-login="/tool fetch url=\\"https://chopatech.com/api/hotspot/login?r=3&u=$user&k=YOUR_LONG_SECRET\\" keep-result=no"
```

Repeat for each profile used by your packages. If this callback is missing, MikroTik can authenticate the customer but ChopaNet will not receive the login event and cannot record the Cash Sale. Test with a newly generated non-batch voucher after deployment.


### Quick MikroTik setup reference

See `MIKROTIK-CASH-LOGIN-COMMAND.txt` for the exact RouterOS command. The complete `on-login` script must be quoted as one property value; do not enter `/tool fetch` directly as the `on-login` assignment. Install it on every Hotspot User Profile used by paid voucher packages.

## Plans Management update (December 2026)

The Plans page now follows the supplied two-column reference layout. Before deploying this version to an existing Cloudflare D1 database, run `migration-plan-management.sql` once against the same D1 database to add router targeting and download/upload Mbps fields. Then deploy the updated Worker and upload the updated `public/` assets. Existing plans remain global by default and retain their current price, duration, quota, and profile.

Note: the plan speed values are currently stored and displayed as plan settings. They are not automatically pushed as MikroTik queue/profile speed limits by this release.

## End Users: delete and automatic voucher-login records

Apply the new D1 migration once before deploying this version:

```bash
npx wrangler d1 execute YOUR_DATABASE_NAME --remote --file=./migration-end-user-recording-delete.sql
```

Replace `YOUR_DATABASE_NAME` with the `database_name` value in `wrangler.toml`.

End Users now shows the phone and payment source/amount for online-paid vouchers, and the last successful hotspot login time. The MikroTik `/ip hotspot user profile on-login` callback updates the voucher's activation/login timestamp after successful authentication. Deleting an End User removes the matching hotspot active session and RouterOS hotspot user, then hides the user from End Users while preserving payment and cash-sales history for reports.


### Batch Voucher Printing: automatic Cash Sales

Batch Voucher Printing vouchers are treated as normal cash vouchers. A sale is
inserted into `voucher_sales` only after the customer's first successful MikroTik
Hotspot login. The unique `voucher_sales.voucher_id` constraint and
`INSERT OR IGNORE` prevent duplicate sales when the customer reconnects.

For an existing D1 database, run `migration-batch-print-sales.sql` once to
enable already-generated batch vouchers. Ensure the MikroTik `on-login` script
is configured on every Hotspot User Profile used by the packages.


## NOC / ISP Operations expansion

See `CHOPANET-ISP-NOC-IMPLEMENTATION-SW.md` for the NOC dashboard, `/api/noc/summary`, failed-payment alerts, deployment steps, security notes, and remaining integrations. Open `public/noc.html` after signing in to use the NOC wallboard.


### NOC Dark UI v3
The NOC screen is available at `/noc.html?v=3` after sign-in. Select the actual WAN interface and allow two polls before reading throughput. Fullscreen mode is available via Big Screen. GPON/AP and Internet quality integrations remain unconfigured.

## ISP Operations (Network monitoring, support, technicians, inventory, speed test & notifications)

Apply `migration-isp-operations.sql` to the existing D1 database before deployment. Read **CHOPANET-OPERATIONS-SETUP-SW.md** for LAN agent installation, LibreSpeed, SMS/Telegram settings, UI entry points and tests. These integrations are not pre-configured with live credentials. No voucher/payment schema migration is required for the Operations module itself.

### Native Live Speed Monitoring
Admin Dashboard > Speed Test automatically checks HTTP reachability every 5 seconds while the Speed Test tab is visible and runs bounded quick download/upload samples in consecutive 10-second cycles. Full Test remains manual. Native office agent continuously measures against the ChopaNet origin and reports D1 history without LibreSpeed. Set SPEEDTEST_MODE=chopanet and SPEEDTEST_INTERVAL_SECONDS=10 in the local agent .env. See CHOPANET-OPERATIONS-SETUP-SW.md. Existing Operations migration is required; no additional migration. Browser measurements are not office measurements.

Live refresh: NOC, dashboard data (home/users/transactions/vouchers/plans/router status/reports), sessions, notifications and Operations lists refresh every 5 seconds while visible, with in-flight protection. Edits and print/settings forms are not reloaded while active. ICMP/SNMP device polling also defaults to 5 seconds (POLL_SECONDS=5); slow responses can delay polls, and normal device history is downsampled to 30 seconds while the latest sample is always shown. Quick speed tests use 384 KiB payload (256 KiB down, 128 KiB up) and are approximate, not link capacity; use Full Test for a larger measurement.

## Management Suite (new)
See [CHOPANET-MANAGEMENT-SUITE-SW.md](CHOPANET-MANAGEMENT-SUITE-SW.md) before deploying. Existing installations must apply `migration-management-suite.sql`. Menu now links to `public/manage.html` for Router Manager, Router Setup, Sessions, RADIUS, receipts, transactions, SMS, portal designer, payment settings/gateways, and profile. UI polling uses 5 seconds without concurrent requests.

## Big Screen NOC — native 10-second Speed Test
See NOC-SPEED-TEST-10S-SW.txt. The NOC now runs the existing native browser Speed Test directly, with download/upload Mbps and a speed meter. WAN interface utilization, router availability and remote office-agent results remain separate. No new database migration.

## NOC speedometer
See NOC-SPEEDOMETER-SW.txt. The new needle dial maps live measured Mbps to a visible piecewise scale, with a separate progress bar. No schema or backend change.
