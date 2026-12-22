# Sky Cars Master Handover

Last updated: 2026-12-22 20:20 +08:00 (Asia/Shanghai). This file is the first thing to read when resuming Sky Cars work.

## Live system

- Public site: https://skyshcars.com
- Admin dashboard: https://skyshcars.com/admin (admin login is /admin/login).
- Sales Suite: https://skyshcars.com/admin/sales-suite (eight tabs: Owner report, Pipeline, Quotations, Manual ads, Inventory, Agent room, Training lab, Health).
- Reply oversight: https://skyshcars.com/admin/ai-agents/oversight
- Hosting: Hostinger Business Node.js hosting. It builds and deploys automatically when GitHub main is pushed.
- Repository: https://github.com/muud04-maker/skyshcars (branch main). Local clone: C:\Users\muud_\Documents\deepseek-harness\default-workspace\skyshcars-work

## State at handover

- PREVIOUS LIVE COMMIT: 5628b44 "Document new-ad recognition, natural model/price wording and lead corrections" (main and origin/main before this work).
- Deployment record: Hostinger build 01a29d34-d1d4-7618-9357-e92fc63c0573, log logs/01a29d34-d1d4-7618-9357-e92fc63c0573/2026-12-22_10-03-35_deploy.log, built from github main 5628b44. Source checked: it matched main 5628b44 byte-for-byte after CRLF normalisation (705 files).
- THIS SESSION ADDED: Sales Suite (8-tab) + Reply oversight release from Downloads/SkyCars-Sales-Suite.zip, merged onto 5628b44 on local branch sales-suite-integration.
- Latest code deployment: d9d96e2b14500b8c763021c6236b08d4e2eea268, build 01a29dc8-ca84-7b3b-9217-84aeb6c80d91, completed 12:47:22 UTC (20:47:22 +08). Preceded this session by 021208d and eb0f67b (all live-verified builds).
- Deployment commit/time and post-deploy measurements are recorded in SKYCARS_PRODUCTION_STATUS.md and SKYCARS_DEPLOYMENT_LOG.md. Read those for the current truth.

## Important paths and access facts (no secrets here)

- Hostinger SSH: u110431207@185.232.14.56 port 65002, key C:\Users\muud_\.ssh\skycars_hostinger (ed25519, local only).
- hbuilds root: /home/u110431207/domains/skyshcars.com/hbuilds
  - current -> versions/<build-id> (symlink; the running version).
  - last-source = source snapshot used for the newest build.
  - logs/<build-id>/*.log = Hostinger build/deploy log (includes commit, Node version and build output).
  - config/.env = production environment (private; never copy values into docs or Git).
- The Node app root is <version>/nodejs (built standalone tree; docs and public are next to .next).
- Hostinger database: u110431207_skycars_full on 127.0.0.1:3306 via SSH. MariaDB 12.3.4-log (reported by SHOW VARIABLES). DB charset utf8mb4; database default collation utf8mb4_unicode_ci. DB user u110431207_skyrestore has ALL PRIVILEGES on that database only (cannot create another database).
  - The database name in the request, u110431207_ok, does NOT exist on this host. Verified via SHOW DATABASES.
- Hostinger runs Node.js 22 for the build (deploy log "Node.js: 22", .metadata.json node_version 22). Local is Node 24.21.0. Both runtimes passed the build (see SKYCARS_TEST_RESULTS.md). DEPLOY-FIRST says Node 24; the host setting was left as-is because both are build-compatible and changing the host runtime was not needed.
- Production cron: Hostinger job SM4RbxuuH2 (per previous session record) runs every minute with /opt/alt/alt-nodejs22/root/bin/node --env-file=<hbuilds>/config/.env <current>/nodejs/public/tools/skycars-cron.mjs. The script calls BOTH /api/cron/ai-replies and /api/cron/automation with Authorization: Bearer AUTOMATION_CRON_SECRET. ssh shell has no crontab command so verify by the two sc_ticks write timestamps plus the cron tool output; do not add a second schedule.
- The Hostinger environment does not currently define NEXT_PUBLIC_SITE_URL (cron script falls back to https://skyshcars.com) and has no SC_OWNER_* keys -> daily owner WhatsApp digest is OFF. SC_BACKUP_AT is also unset -> Health shows Unknown for latest backup time.
- Backup (taken just before this deployment): remote /home/u110431207/skycars_recovery/pre-sales-suite-20261222-115018 and local C:\Users\muud_\skycars_recovery\pre-sales-suite-20261222-115018. See SKYCARS_RECOVERY_GUIDE.md for hashes and steps.

## Immediate invariants (do not break)

- WHERE to check reply delay: src/lib/ai-rules/ai-queue.ts: NORMAL_REPLY_DELAY_SECONDS = 60, REPLY_DEBOUNCE_SECONDS = it; also REPLY_DELAY_SECONDS = 60. Do not change these.
- The 60-second countdown starts after the LATEST WhatsApp/Messenger customer message and is reset by a newer message. Every new inbound schedules a new random pending_generation. Do not send before the due time.
- Human takeover always wins. An outbound human message makes last_outbound_id > last_inbound_id; the engine refuses to send. Supervisor holds (conversation_state.paused_by = supervisor_wait) also block.
- No autonomous paid advertising. ai_ad_campaigns is for matching inbound ad referrals; spend can only be typed manually in Sales Suite -> Manual ads (sc_spend).
- Never reset the production database or import seed SQL. Do not drop the new additive tables after a rollback (the old app simply ignores them).
- Do not expose secrets, environment values, tokens, cookies or customer phone numbers in reports, screenshots, logs or commits.
- Send no real customer messages or Facebook posts unless the owner explicitly authorises that exact live test.

## What changed in this session (high level)

- Integrated the Sales Suite ZIP without replacing the live tree: branch sales-suite-integration, 36 files modified (incl. tests) + 22 new files. No main-only feature was removed; production last-source was proven equal to 5628b44 before starting.
- Additive schema: 8 sc_ tables (sc_ticks, sc_reports, sc_deals, sc_offers, sc_spend, sc_market, sc_assets, sc_runs) plus sales_turn_reviews and sales_dispatch. All are created by lazy CREATE TABLE IF NOT EXISTS on first page load / first cron tick; no destructive migration.
- New autonomous review pipeline: reviewedReply() (src/lib/turn-oversight.ts) runs local checks (inspectTurn) then optional Work->Supervisor model review in the 60s window, saves the reviewed draft in sales_turn_reviews, and the dispatch ledger sales_dispatch reserves sends (sending -> accepted/uncertain/rejected/delivery_failed). Definite rejection retries max 3; uncertain delivery is never blindly resent.
- Cron de-duplication: /api/cron/automation no longer also drains the reply queue (ai-replies owns it); ai-replies adds recoverDrafts(); both endpoints tick sc_ticks via after().
- New UI: /admin/sales-suite (8 tabs) and /admin/ai-agents/oversight. New links in AdminShell and AgentDashboard tabs.
- New customer tools: six-language inquiry selector + local price watch + optional video/inspection links on available vehicle pages (BuyerPanel), and private /offer/<token> quotation page with print/PDF and interest acceptance.
- Extra integration fixes made here: owner report adds 24h new customers, 24h active chats, 24h quotes/acceptances, priority buyer count, popular current vehicles, explicit sample range; Manual-ads spend now validates the campaign id exists.

## Docs to read next

- SKYCARS_PRODUCTION_STATUS.md - what is live now, with evidence.
- SKYCARS_DEPLOYMENT_LOG.md - chronology and commit/build details.
- SKYCARS_AGENT_ARCHITECTURE.md - hierarchy, review flow, commands, delay rules.
- SKYCARS_TEST_RESULTS.md - commands, passes, staging verification, remaining gaps.
- SKYCARS_KNOWN_ISSUES.md - pre-existing and new limitations.
- SKYCARS_RECOVERY_GUIDE.md - rollback/restore, hashes, exact paths.
- SKYCARS_SALES_SUITE_INTEGRATION_COMPARISON.md - production vs ZIP vs GitHub comparison.

## How to verify quickly when resuming

1. SSH: ssh -i "$env:USERPROFILE\.ssh\skycars_hostinger" -p 65002 u110431207@185.232.14.56; check readlink ~/domains/skyshcars.com/hbuilds/current and tail the newest hbuilds/logs/<build>/*.log.
2. On the server: set -a; . ~/domains/skyshcars.com/hbuilds/config/.env; set +a; then mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -e "SELECT * FROM sc_ticks; SELECT worker,seen FROM sc_ticks; SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND (table_name LIKE 'sc\_%' OR table_name IN ('sales_turn_reviews','sales_dispatch'));"
3. Open https://skyshcars.com/admin/sales-suite?tab=health in a logged-in owner browser; confirm both worker check-ins are recent (age < 300s) and no overdue/new errors.
4. Local checks from skyshcars-work: npm ci; npm run check:ai (704 tests at this time); npx tsc --noEmit; npm run build. Do not run `npm start` against production DB with cron enabled.
5. Staging procedure is in SKYCARS_TEST_RESULTS.md (local MariaDB 11.4 on 127.0.0.1:3307, database skycars_staging, staging env with outbound credentials blanked). It is disposable and was not committed.

## Things that were deliberately NOT done

- No advertising launched, no ad spending entered for production, no customer messaged, no public post published.
- No second cron schedule added, no server restart except the Hostinger auto-deploy.
- No new Trust & Verification Center or Order/Payment/Shipping management system.
- No dependency upgrades; npm audit reports 1 high advisory (was already present with lockfile; not fixed as part of this release).
- No change to authentication credentials or existing admin roles.

## Evidence locations (not committed; local only)

- _ops/baseline/baseline/results.json + shots/: pre-deployment Playwright crawl (70 routes).
- _ops/baseline/baseline/lowpages.json: slower client-loaded admin page recheck.
- _ops/check-ai-integration.log, _ops/build-integration.log, _ops/build-node22.log, _ops/tsc-integration.log.
- D:\skyshcars-staging\: local MariaDB data, staging.env, staging state and screenshots (temporary; contains a copy of private data — delete after use).

## Latest follow-up (2026-12-22 evening)

See SKYCARS_QUALITY_UPGRADE_2026-12-22.md for the confidence-based Sales/Work/Supervisor consultation upgrade, bounded auto-correction, Supervisor-hold review, and /admin/conversation-quality (final code commit 5aef4c3, build 01a29e32, completed 14:43:08 UTC; three live deterministic-check false-positive hotfixes are recorded there). It supersedes the old "every turn is triple-reviewed" description in earlier docs.

### 23 Dec follow-up (owner-reported French replies + shipping agencies)

See the final section of SKYCARS_QUALITY_UPGRADE_2026-12-22.md. Commit 9a135fb / build 01a29ea5 fixed a weak "plus" match that put Changan A487 into history_recovery for 9 conversations (wrong answers in 934,940,959,962), corrected six states to Kawasaki A559, stopped 962 for staff, and added GTC Cargo South Sudan plus BuyPlus Arusha / Dar es Salaam shipping contacts with addresses. No customer message was sent.


Later 965 follow-up: commit 9e68865 / build 01a29eae fixed a false multiOffer check (comma thousands split + Spanish y) and 965 was recovered by watchdog (reply 19331 at 17:00:09 UTC). 716 tests pass; final holds 6 including necessary unreadable-media 966; verdict counts incorrect4 / necessary7 / unnecessary8.


Stored-budget 968 follow-up: commit 750652a / build 01a29edf; inspectTurn now receives slots.budget_usd so valid budget references do not false-block. 717 tests pass. Final hold counts after classifying 966/970/972 necessary and clearing 968: 8 current holds, verdicts necessary9/unnecessary9/incorrect4.

## 22 Dec late-evening owner outreach round

See SKYCARS_OUTREACH_2026-12-22.md: fixed 931/888 context, cleared 907/757/979 false holds, sent 12 reviewed admin follow-ups + 979 photos/text + 907 AI reply, added owner guidance 612-614 and instruction 400/training correction 2514, 9 necessary holds remain. Weekly review and 24h-window/consent limits are recorded there.
