# Sky Cars: Sales Suite integration comparison (2026-12-22)

## Inputs compared

- LIVE production source: Hostinger hbuilds/last-source (downloaded in the pre-deploy backup). Normalised for CRLF, it is identical to the local git checkout at 5628b44 across all 705 files (0 differences). Deploy log confirms source github main @ 5628b44 (build 01a29d34-d1d4-7618-9357-e92fc63c0573).
- GITHUB main at session start: 5628b44. origin/main = local main = 5628b44; working tree clean.
- ZIP: C:\Users\muud_\Downloads\SkyCars-Sales-Suite.zip (5,074,700 bytes), extracted to incoming/sales-suite. 726 files / ~8.5 MB. DEPLOY-FIRST.md read first. Source release only; no credentials or database backup in the ZIP.
- Method: branch sales-suite-integration from main, overlay ZIP contents (robocopy), review git diff, run tests/build, then merge to main only after verification. No production record was changed during the review.

## Difference summary after overlay

- 36 tracked files modified, 22 new files. Content change: about +370 / -177 lines before the two integration edits below (owner report metrics + campaign-id check).
- New files: DEPLOY-FIRST.md; 5 shared agent playbooks (docs/agents/COMPANY_CONSTITUTION.md, AGENT_COMMUNICATION.md, CUSTOMER_MEMORY.md, QUALITY_STANDARDS.md, SALES_EXAMPLES.md); 3 tests; src/app/admin/sales-suite/{page.tsx,actions.ts,suite.css}; src/app/admin/ai-agents/oversight/page.tsx; src/app/offer/[token]/{page.tsx,Print.tsx}; src/components/BuyerPanel.tsx; src/lib/{sales-suite,suite-monitor,turn-oversight}.ts; src/lib/ai-rules/{suite,suite-lab,turn-review}.ts.
- No merge-conflict markers and no main-only feature was dropped by the overlay. The release was authored from a tree that already contained the latest Round25 changes (ad reference recognition, never-ask-stock wording, etc.). Existing files the ZIP changed include deliberate new wording (e.g. remove asking for a stock number) and new guard changes; all 702 tests pass after the merge.
- 7 existing test files were edited by the ZIP to track the new architecture (string assertions changed to the new function/field names and six new engine tests). They were read line-by-line and do not merely relax failures. No production test was deleted.

## Existing production capabilities kept (spot-checked)

- Public site: home, cars, motorcycles, vehicles/filters, vehicle detail, sold, compare, quote request, shipping, contact, FAQ, destinations, exchange rates, tracking. 70-route pre-deploy crawl: 68 HTTP 200; the only 404s were the two URLs this release adds (/admin/sales-suite, /admin/ai-agents/oversight).
- Public customer features: currency conversion, shipping estimator, favourites/compare, recently viewed, six-language inquiry selector (new), price watch local to browser, WhatsApp enquiry links, testimonials, shipping pages.
- Existing AI system: 4 agents (Sales, Work, Supervisor, Human dashboard), 60s queue, reply burst merge, slot memory, current-vehicle context, referral resolution, photo-plan guards, watchdog, supervisor holds, guidance/command records, AI training/learning, knowledge, policy, ad-campaign awareness.
- Verified contacts + WhatsApp group reader + Telegram + Facebook organic publishing + social publication log + staff tasks + all existing admin pages.
- Existing database records: 109 tables, 548 vehicles, 18,932 messages, 947 conversations, 957 customers, 2,104 vehicle_media rows, 9 quote_requests at the pre-deploy snapshot (11:50 UTC). No data migration/reset or seed import performed by the integration.
- Existing route list, authentication, cookies, roles, env variable names and admin permission code were not replaced. The new admin pages add their own owner/admin-only checks; staff are redirected to /admin (verified in staging).

## What the ZIP actually adds (feature comparison)

| Area | Production before | Sales Suite ZIP | Integration result |
|---|---|---|---|
| Sales operations home | scattered admin pages | /admin/sales-suite with 8 tabs and CSS | kept; only owner/admin; added sidebar link |
| Pipeline stages | Work Agent qualifications / leads | sc_deals manual stage + loss reason + note, per conversation | integrated; staff-only, derived suggestions |
| Quotations | quote requests/shipments existed; no private offer page | sc_offers + /offer/<token>, issue/expiry, accept, revoke, print/PDF, share | added; additive |
| Manual ads | ai_ad_campaigns + ads awareness | spend ledger sc_spend, attribution by unique facebook_ref, perf prompts | added; never launches ads; spend manual; campaign-id check added |
| Inventory | vehicle management, AI catalog, photos | sc_assets (optional HTTPS video/inspection links), sc_market references, duplicate photo scan, supplier notice review | added; admin-only; links shown only on available vehicle page |
| Agent room | AI agent workspaces, workflow jobs, events | consolidated Agent Room view using real workflow events/jobs | reads real data; no simulated activity |
| Training lab | AI training and learning centres | deterministic 540-case simulation and sc_runs history | added; local rules only; no customer contact |
| Health | Launch/integration diagnostics, agent-health | sc_ticks worker check-ins, overdue queue, publishing exceptions, DB size, config presence | added; ticks only written by cron after() |
| Review oversight | agent dashboards + guidance | turn review ledger + Work->Supervisor pre-send review + dispatch ledger + /admin/ai-agents/oversight | added; new 2 tables; budgets shared |
| Reply pipeline | one reply per burst, 60s wait | early prepare (6s), draft reuse, final validation, reserve then send; uncertain sends not retried | added as above; delay constant unchanged (60) |
| Customer tools | currency etc. | BuyerPanel: 6-language inquiry text, local price watch, video/inspection links | added; watch is localStorage only and sends no notifications |
| Playbooks | Sales/Work/Supervisor playbooks | 5 additional shared docs + loader joins all playbooks | added; loader throws incomplete; docs must ship with app |
| Ads/attribution | campaigns | qualified counts and cost per qualified chat from last source_id | added; sample covers latest 1000 unarchived chats; missing/duplicate reference flagged |

## Missing from the ZIP (kept from production, not reverted)

- The complete previous main feature set (Round 24/25 corrections, verified-contact automatic publishing, full shipping partner directory, advanced filters, all QA fixes). Because the ZIP was applied on top of main and git diff showed no deletions of those blocks, they remain. Re-run the 702-test suite to confirm after any later merge.
- ZIP has no new Trust & Verification Center and no Order/Payment/Shipping manager (as requested). Existing payment policy, shipping partners, shipping estimate data, quotes/shipments are untouched.

## Database differences

- Before: 109 tables, no sc_ tables and no sales_turn_reviews/sales_dispatch. MariaDB 12.3.4-log; utf8mb4; DB default utf8mb4_unicode_ci; most existing tables utf8mb4_uca1400_ai_ci. DB user has ALL PRIVILEGES on its one database only.
- Added via CREATE TABLE IF NOT EXISTS on first use: sc_ticks, sc_reports, sc_deals, sc_offers, sc_spend, sc_market, sc_assets, sc_runs (ensureSuite). Plus sales_turn_reviews and sales_dispatch (ensureTurns on oversight/review). All InnoDB, utf8mb4. No foreign keys; integer/bigint references match existing style; added indexes cover primary lookups; token is CHAR(48) ascii_bin UNIQUE; sc_offers has conversation index; sales_dispatch PK (conversation_id,inbound_id) and INDEX(status,updated_at).
- No column changed on any existing table; no table dropped; no historical seed data imported.
- In staging, after opening the suite tabs: 8 sc_ tables exist. After opening oversight: 2 review tables also exist. Lab wrote one sc_runs row; the quotes flow wrote sc_offers/sc_deals; the ads test wrote sc_spend; both cron endpoints wrote sc_ticks.
- Risk: ensureSuite is cached per process; if an earlier partial schema existed, CREATE TABLE IF NOT EXISTS would not repair it. Before release there were no such tables (verified via information_schema), so first creation is clean. If manually creating later, compare with the definitions in src/lib/sales-suite.ts and src/lib/turn-oversight.ts.

## Configuration differences

- .env.example adds optional keys SC_OWNER_REPORT, SC_OWNER_NUMBER, SC_OWNER_TEMPLATE, SC_OWNER_LANGUAGE, SC_OWNER_UTC_HOUR, SC_BACKUP_AT. No production values were written or changed. The host has no SC_OWNER_* keys, so the daily digest is off; this is the required default.
- Requirements checklist says Node 24; Hostinger build log and .metadata.json use Node 22. Both Node 24.21.0 (local) and Node 22.24.0 (downloaded for the check) pass tsc and next build. No host runtime change was made. This is a documented deviation, not a functional failure.
- NEXT_PUBLIC_SITE_URL is absent in Hostinger env. cron script falls back to https://skyshcars.com; links use SITE_URL elsewhere. Not changed to avoid touching production env.
- New code reads docs/agents/*.md at run time from process.cwd()/docs/agents. Hostinger already deploys docs beside the app; check after deploy that agentPlaybook returns loaded (oversight says Playbooks loaded).

## Deployment risks and mitigations

- Overwriting recent main work: mitigated by branch + overlay diff + 702 tests + staging.
- Duplicate queue processing from two cron endpoints: fixed by removing processDueAiReplies from automation; ai-replies owns queue/watchdog/draft recovery. Both still tick; shared supervision lock remains.
- Duplicate/incorrect outbound sends: reserveSend in sales_dispatch before send; after acceptance only then markAnswered; uncertain (timeout/5xx/missing ack) is flagged and never automatically retried; definite rejection may retry max 3.
- 60-second delay regression: constants untouched and git diff 5628b44 -- src/lib/ai-rules/ai-queue.ts is empty. Early prepare path cannot send (prepareOnly returns before reserve/send).
- Long/expensive review loops: atomic reserveReview shares admin budgets/cooldowns; defaults governed by agent_work_policy (observed production policy caps 500 work / 300 supervisor; env caps 12/6 are overridden by policy). No budget values changed.
- API cost: new model calls use existing DeepSeek credential and daily policy caps. If provider fails, rules-only review continues.
- Production DB change is additive only; rollback can keep new tables (old app ignores them).
- Rollback: Hostinger deployment list roll back to previous completed build 01a29d34...; main at 5628b44 remains in git history. See SKYCARS_RECOVERY_GUIDE.md.

## Two small integration improvements made after the ZIP

1. Owner report: added new customers 24h, active chats 24h, quotes 24h, quote acceptances 24h, priority buyers (score 75+), most-discussed current vehicles, explicit sample size and last-message date range, and a triage-hint disclaimer. Queries remain parameter-free aggregates over the existing 1,000-chat sample.
2. Manual-ads spend action now verifies the campaign id exists in ai_ad_campaigns before writing sc_spend. It does not change the UI or existing data.
