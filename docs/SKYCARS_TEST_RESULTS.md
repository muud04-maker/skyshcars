# Sky Cars Sales Suite - test and verification results

Snapshot: 2026-12-22 ~20:20 +08:00 (12:20 UTC). Pre-deployment tests plus the staging work are below. Post-deployment verification is appended after deployment.

## Build and static checks (local)

| Check | Result | Notes |
|---|---|---|
| npm ci | PASS | 77 packages installed from package-lock.json; npm audit printed 1 high advisory (pre-existing lockfile advisory; no dependency upgrade performed). |
| npm run check:ai | PASS - 702 tests, 0 failed | about 5.9s; includes new 77-turn-review (4), 78-oversight (2), sales-suite (6 including the 540-case simulation) and 6 new engine checks in 33-release-hardening. 540 cases are generated from up to 60 priced vehicles (5 language drafts + 4 unsafe cases each). |
| npx tsc --noEmit | PASS | Node 24.21.0 and Node 22.24.0 both clean. |
| npm run build (Node 24.21.0) | PASS | next build --webpack produced all routes including /admin/sales-suite, /admin/ai-agents/oversight and /offer/[token]. |
| next build --webpack under Node 22.24.0 | PASS | Hostinger deploy runtime is Node 22 (verified in deploy log). |
| git diff 5628b44 -- src/lib/ai-rules/ai-queue.ts | EMPTY | the 60-second delay constants are untouched. |

## Pre-deployment live browser baseline (before any production change)

Playwright chromium (headless, authenticated as the staging-equivalent owner via the real /api/admin/login) crawled 70 routes on https://skyshcars.com using the logged-in browser session state, plus an interactive CUA Chrome window for visual checks.

- 68/70 HTTP 200; 2/70 404 were exactly the new not-yet-deployed URLs (/admin/sales-suite and /admin/ai-agents/oversight).
- No failed network requests recorded. No console errors on public pages or implemented admin pages.
- Page-error (React minified #418 hydration mismatch text) observed on 3 pre-existing admin routes: /admin/admins, /admin/customers, /admin/social. These existed before deployment (see Known Issues) and still return 200.
- Public routes checked: /, /cars, /motorcycles, /vehicles?category=car, /vehicles?maxPrice=5000, /vehicles/116774 (Ninja 400), /vehicles/116773 (BMW X1), /sold-vehicles, /quote, /shipping, /compare, /contact, /faq, /destinations, /exchange-rates, /tracking - all 200 with visible content.
- Admin routes checked (49 unique pages; 68 total incl. all 4 AI-agent roles): all existing pages returned visible content. Some client-loaded pages showed "Loading..." for ~1.2s and needed 3-30s; after waiting they populated (see lowpages.json).
- Baseline notes kept for comparison: dashboard showed 287 available, 287 AI-enabled, 233 sold, 425 cars, 115 motorcycles, 648 AI active chats, 163 human chats, 68 needs staff, 41 waiting >10 min; Group Reader RED Offline (stale). Chat counts were 947 unarchived; 300 shown in the inbox window.
- Baseline crawl evidence: _ops/baseline/baseline/results.json + 70 screenshots; _ops/baseline/baseline/lowpages.json. Not committed (contains private admin content).
- Pre-deploy DB snapshot (11:50 UTC): 109 tables, 548 vehicles, 18,932 messages, 947 conversations, 957 customers, 2,104 vehicle_media, 9 quote_requests. No sc_/sales_ review tables present.
- Pre-deploy service snapshot: agent control settings sales/supervisor/work enabled; work_ai_count 94, supervisor_ai_count 8; work_daily_cap 500, supervisor_daily_cap 300 from agent_work_policy; social sent 36, failed 4, uncertain 1; group bridge heartbeat 2026-12-21 12:35:46 UTC online flag but stale (~24h).

## Staging database and server

Because the production DB user has ALL PRIVILEGES only on u110431207_skycars_full (cannot CREATE DATABASE), an isolated local MariaDB 11.4.12 was used for writable tests:

- Installed disposable portable MariaDB at D:\skyshcars-staging\ (not System service). Data dir D:\skyshcars-staging\data; 127.0.0.1:3307; DB skycars_staging.
- Restore rehearsal: imported our pre-deploy gzip dump. It loaded in 38s and produced 109 tables with identical counts (548 / 18932 / 947 / 957 / 2104 / 9). This also verifies the backup is readable/restorable.
- Staging env: production env copy with DB_* pointed at local DB, DEEPSEEK_API_KEY and all Meta/WhatsApp/Telegram/secret tokens blanked, NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3111, AUTOMATION_CRON_SECRET=staging-only; ai_automation_paused=true in staging DB. No staging worker was connected to live queues and no external send could occur.
- Staging Next.js server ran from the same compiled build on port 3111. Session cookies were signed by the staging ADMIN_PASSWORD/DB_PASSWORD pair (session key derives from both); a DB_PASSWORD value is required by dbConfigured() so a non-empty local-only dummy was set after the first attempt. This was a staging setup issue only.
- Note: local staging MariaDB is 11.4.12 while production is 12.3.4-log. Production statements and schema were separately read from the real production DB; staging is only for write-path tests.

## Staging functional results (all 200 except noted)

| Flow | Result |
|---|---|
| Owner login via real /api/admin/login, then all 8 tabs: overview, pipeline, quotes, ads, stock, room, lab, health | PASS: all loaded HTTP 200; no page errors; visible real data (947 unarchived chats at copy time). |
| /admin/ai-agents/oversight | PASS: loaded; metrics/sections rendered. Created sales_turn_reviews and sales_dispatch (verify: 10 new tables total). |
| 8 sc_ tables created | PASS: sc_ticks, sc_reports, sc_deals, sc_offers, sc_spend, sc_market, sc_assets, sc_runs exist after suite page load. |
| Training lab server action | PASS: 540/540 passed; sc_runs row written; page showed result and timestamp. |
| Pipeline save | PASS: conversation stage Qualified + note saved to sc_deals through the real form server action; page notice Saved. |
| Manual ads spend | PASS: campaign 9, USD 100.00 written to sc_spend through UI; then validated-campaign-id patch tested. |
| Quotation create | PASS: SC-1 sc_offers token, conversation 2, vehicle A214, 3 days; details price 1592, list 1592, stock, specs, shipping and payment. |
| Private offer page | PASS: /offer/<48 hex token> returned 200; showed Quotation SC-1, issue/expiry, correct title and stock; did NOT show customer name (no customer details in page). |
| Accept for interest | PASS: clicked Accept quote and request confirmation -> Interest recorded; sc_offers.accepted set; state does not imply payment/reservation. |
| Price change invalidation | PASS: after changing staging vehicle price +1 then reload -> page says This quotation is no longer current; restoring price page current again. |
| Revoke | PASS: Revoke from Quotes tab set sc_offers.revoked; reloading /offer/<token> now returns 404 (generic not-found; link is gone). |
| BuyerPanel on /vehicles/214 | PASS: after staging dbConfigured fix; six language options (English, Francais, Arabic, Portugues, Soomaali, Kiswahili) present. Selecting French changed the watch button text; click stored sc.watch.A214=1592; lowering staging price to 1492 and reloading showed Ancien prix 1592 -> 1492; Stop watching cleared storage; price restored. |
| Cron ticks (staging, real HTTP with Bearer staging secret) | PASS: /api/cron/ai-replies 200 (134ms) and /api/cron/automation 200 (73ms); after 2s sc_ticks had ai-replies and automation both at 12:10:44 UTC; Health tab then displayed both timestamps. |
| Role restriction | PASS: with admins.role=staff in staging DB, /admin/sales-suite redirected to /admin and did not show SALES OPERATIONS; restored to owner and suite was accessible again. |
| Owner report additions (our integration edits) | PASS in staging: Priority buyers (75+), New customers / Active chats / Quotes / Quote acceptances 24h, Most discussed current vehicles and sample range render; page 200, no errors. |

## Problems encountered and corrected during verification

- The staging env copy inherited shell-quoted values; Node --env-file passed the quote characters so /api/admin/login got Invalid email or password. Fixed by unquoting staging.env; not a production issue.
- Staging DB_PASSWORD was initially empty because local MariaDB runs with --skip-grant-tables; dbConfigured() requires a truthy DB_PASSWORD, so /vehicles/[id] took the fallback inventory path and returned 404. Set a non-secret staging DB_PASSWORD; vehicle page then 200 with BuyerPanel. Not a product defect.
- Missing campaign-id validation in the ZIP Manual-ads spend action -> patched (only owner/admin actions; now checks ai_ad_campaigns id exists).
- Owner report omitted several named metrics -> patched with aggregate 24h metrics, popular vehicles, sample range and hit disclaimer; retested in staging.

## Not tested / limitations

- No message was sent to a real customer and no Facebook post was published; accordingly the live model-reviewed path, provider delivery latency, human takeover mid-countdown and the live WhatsApp/Messenger semantics are not end-to-end proven by this work. Unit tests cover decision logic; live WhatsApp/DeepSeek remain confirmation-required.
- npm run test:visual was not run (the existing visual suite uses its own server on 3111 and was not part of the release checks).
- The owner digest is OFF because no SC_OWNER_* env is configured; no test message sent. Code path was covered only by offline tests; not live-verified.
- Local staging MariaDB is 11.4 (prod 12.3): success does not guarantee identical optimizer timings; production page loads were tested directly after deploy.
- Real-data complexity (multi-language replies, customer-specific memory) only partially covered by deterministic tests and DB queries.
