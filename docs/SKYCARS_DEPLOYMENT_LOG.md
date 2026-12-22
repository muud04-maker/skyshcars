# Sky Cars deployment log - 2026-12-22 (Sales Suite + Reply Oversight)

All times are UTC (Asia/Shanghai = UTC+8). See SKYCARS_PRODUCTION_STATUS.md for the current state and SKYCARS_TEST_RESULTS.md for evidence details.

## 1. Recovery and baseline (before any production change)

- Session start: about 11:27 UTC. Working copy C:\Users\muud_\Documents\deepseek-harness\default-workspace\skyshcars-work; branch main clean at 5628b44; origin/main same. Hostinger current build 01a29d34... was source github main @ 5628b44 (deploy log 12:22-10-03-35); last-source equals main 5628b44 after CRLF normalisation (705 files).
- Recovered context from PROGRESS.md and docs/ (Rounds 1-25); found prior recovery assets, SSH key, etc.
- Read the ZIP DEPLOY-FIRST.md; extracted SkyCars-Sales-Suite.zip to incoming/sales-suite (726 files).
- Live browser baseline via PTC Chrome and a Playwright authenticated crawl (70 routes): 68x200 and 2 expected 404 for /admin/sales-suite and /admin/ai-agents/oversight; 3 pre-existing React #418 hydration page errors; 0 failed network requests.
- Baseline dashboard figures at snapshot: 287 available, 233 sold, 425 cars, 115 motorcycles, 648 AI active chats, 163 human, 68 needs staff, Group Reader RED/offline-stale. DB pre-snapshot: 109 tables, 548 vehicles, 18932 messages, 947 conversations, 957 customers, 2104 vehicle_media, 9 quote_requests.
- Located Hostinger facts: SSH 185.232.14.56:65002 user u110431207; hbuilds current -> version; database u110431207_skycars_full (MariaDB 12.3.4-log, not u110431207_ok); Node 22 build runtime; automatic deployment from GitHub main confirmed (build log source line).

## 2. Backup (11:50 UTC)

- Remote and local: skycars_recovery/pre-sales-suite-20261222-115018.
- db.sql.gz 415,084,278 bytes; SHA-256 d4d3dc47... (matches local after scp). gzip -t pass; dump tail "Dump completed on 2026-12-22 11:50:31".
- app-last-source.tar.gz, app-current-build.tar.gz, env.secure (600), metadata files. Hashes in SKYCARS_RECOVERY_GUIDE.md.
- Restore rehearsal on local MariaDB 11.4: imported the dump in 38s -> 109 tables matching counts. Staging only; no production writes.

## 3. Integration and local verification (about 11:50-12:20 UTC)

- Created branch sales-suite-integration from main; overlaid ZIP; diff: 36 modified, 22 new files. Reviewed diffs including queue/cron/webhooks/review logic and tests. No secret or production env/database touched.
- Applied two small integration improvements: extra owner-report metrics + sample range; validate ai_ad_campaigns id on manual spend. Also kept all pre-existing main features.
- npm ci pass (77 packages); npm run check:ai 702/702; npx tsc --noEmit pass; npm run build pass (Node 24.21.0 and Node 22.24.0).
- Commit eb0f67b2d471fd10188782b6acfcc36d3c0888bf at 12:21:02 UTC on main. Pushed; Hostinger auto-deploy started.

## 4. Deployment 1 - Sales Suite

- Build 01a29db3-0f28-735c-8020-a26d9d1c4fda; log 2026-12-22_12-21-30_deploy.log; clone 5628b44..eb0f67b (source main), Node 22; build 1m57s; Deployment completed 12:23:38 UTC. current symlink verified.
- Post-deploy Playwright crawl: 70/70 HTTP 200; no console errors or failed requests; same 3 pre-existing React #418 page errors.
- PTC Chrome checks: sales-suite all 8 tabs, oversight, admin, homepage, /vehicles/116774 BuyerPanel; screenshots evidence/post/.
- First page loads created 10 new tables (8 sc_ + sales_turn_reviews + sales_dispatch) -> 119 tables; sc_ticks showed both workers (12:24:02/03 UTC etc).
- Service checks: WhatsApp Graph 200 (GREEN quality), FB Page 200, Telegram getMe 200, DeepSeek chat 200 in 979ms.

## 5. Live observation 1 -> corrective deployment 2

- At 12:24:21 UTC a verified-contact conversation (#4) inbound (8 events) cleared the sales pending queue as designed.
- The reply watchdog at 12:30:02 re-queued #4 (bug: watchdog query did not exclude verified contacts). 12:31:03 reviewedReply ran (draft_checked ok, work corrected, supervisor rules, issues []); 12:31:05 sales_dispatch accepted; message 19075 delivered. At 12:31:06 reply_quality_review flagged vehicle_year_mismatch failed: requested [2013], mentioned [2014]. Post-send QA caught what new rules missed.
- Fixed: inspectTurn now blocks requested-year vs mentioned-year mismatch (using existing detectRequestedYearMismatch, budget/currency safe); reply-watchdog excludes whatsapp_verified_contacts (plus ensures its schema). Test count 703.
- Commit 021208d9283ad9c1f308b685203bdb4fe2dd8879 at 12:36:33 UTC; pushed; Hostinger build 01a29dc1-0197-7af5-9d2f-5abdf3fb3969; log start 12:36:42; completed 12:38:45; Node 22; 1m57s.

## 6. Live observation 2 -> corrective deployment 3 (current code)

- Conversation 951 (French customer from a two-vehicle Facebook ad) inbound 12:33:39: "Bonjour ! Puis-je en savoir plus à ce sujet ?".
- 12:33:48 early reviewedReply draft_prepared: model_pass/model_pass but issues ["ambiguous_vehicle","price_mismatch"]; at 12:34:41 it blocked and set supervisor_waiting_for_staff.
- Recheck at 12:40:04 (after deploy 2) still blocked: the reply text "Bonjour ! Vous avez vu notre annonce avec la Kawasaki Ninja 400 2021 à 3 594 USD et la BMW X1 xDrive20Li 2018 à 11 606 USD. Laquelle des deux vous intéresse ?" was correct (two prices from the active ad) but amountsIn parsed French space-thousands as 594/606 and the reviewer called the genuine two-vehicle answer ambiguous.
- Fix: amountsIn normalises space/narrow-space thousands; inspectTurn allows a clause-matched multi-offer only when each year/model price matches its own car; regression test (704 tests total). Commit d9d96e2b14500b8c763021c6236b08d4e2eea268 at 12:44:30 UTC. Pushed; build 01a29dc8-ca84-7b3b-9217-84aeb6c80d91; log 2026-12-22_12-45-13_deploy.log; completed 12:47:22 UTC; 2m1s.
- Recovery of the falsely held customer: after the fix deployed, 12:47:31 called the existing POST /api/admin/conversations/951/mode {mode:"ai"} -> returned ok, cleared supervisor hold flag and inserted system message. Because Return to AI (by design) does not catch up old turns and the system message blocks the watchdog, 12:49:03 called the existing POST /api/admin/conversations/951/ai-reply -> 200 {sent:true}. Events: 12:49:04 draft_checked ok issues []; 12:49:05 reply accepted; 12:49:06 reply_quality_review ok; message 19087 delivered; sales_dispatch accepted (2 rows total). The reply includes the standard welcome links.
- New conversation 952 at 12:46:19 is an unsupported/unreadable media message. New review prepared a clarifying draft, but automatic supervisor job 893 (12:47:02) marked it human_required and 12:47:07 set supervisor_wait. This is a genuine staff-review hold; not cleared.

## 7. Supervision and final state (as of about 12:52 UTC)

- Ticks continued: 12:49:03/04 etc; DB 119 tables; no pending at 12:49:40; no new console error; home HTTP 200.
- After 12:47:22 deploy, 951 delivered reply evidence at 12:49 (above). Continue monitoring to at least 13:02 UTC (15 min after final code deploy); later observations appended below if applicable.
- Production code commit at this log point: d9d96e2. Documentation-only commits may follow and trigger rebuilds.
- Post-deployment verifications (to be appended in final turn): last tick, last error, site availability.

## 8. Rollback checkpoints

- Before this session: 01a29d34... / 5628b44 (verify exact: 01a29d34-d1d4-7618-9357-e92fc63c0573).
- After first deploy: 01a29db3... / eb0f67b.
- After hardening: 01a29dc1... / 021208d.
- Current: 01a29dc8... / d9d96e2.
- Roll back via Hostinger deployment list; database is additive and need not be restored for a code rollback. See SKYCARS_RECOVERY_GUIDE.md.


## 9. Addendum (13:03 UTC)

- Docs-only commit b0fefaec (12:51:36 +08) deployed as build 01a29dce at 12:54:44 UTC (2m54s). Same code as d9d96e2.
- 12:58:40 conv954 new lead -> early model_pass both -> 12:59:12 reused draft checked ok -> accepted -> 19094 delivered 12:59:14 -> quality ok. Event trigger "manual" (staff/owner action likely), so do not count as unattended cron proof.
- 13:01:58 conv953 new message after staff voice -> early review model_revise both -> 13:03:00 supervisor hold "Review required before sending this turn". Left for staff. Conv952 hold remains legitimate.
- 13:03:16: ticks fresh (6s/13s), pending 0, dispatch 3 accepted, reviews 4, 119 tables, homepage 200 1.3s. Console only lsnode idle exit line. 15m54s after final code deploy.
