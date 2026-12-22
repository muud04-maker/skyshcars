# Sky Cars production status

Last verified: 2026-12-22 12:52 UTC (20:52 Asia/Shanghai), after the third production deployment and during post-deploy supervision.

## A. Production deployment

| Item | Value |
|---|---|
| Deployment status | DEPLOYED and serving; post-deploy browser, DB, cron and service checks passed. |
| Final code commit | d9d96e2b14500b8c763021c6236b08d4e2eea268 |
| Commit history this session | 5628b44 (old live) -> eb0f67b (Sales Suite integration, 12:21:02 UTC commit) -> 021208d (live-observation year-mismatch + verified-contact watchdog fix) -> d9d96e2 (French numbers + multi-vehicle false-block fix, 12:44:30 UTC commit). A docs-only commit follows this file. |
| Deployment method | Fast-forward local main onto the integration commit, git push origin main, Hostinger GitHub auto-deploy. No manual file overwrite, no database reset. |
| Latest deployment time | Hostinger log ended 12:47:22 UTC (20:47:22 +08:00); build 01a29dc8-ca84-7b3b-9217-84aeb6c80d91; deployment completed in 2m 1s; Node.js 22. Log: hbuilds/logs/01a29dc8-ca84-7b3b-9217-84aeb6c80d91/2026-12-22_12-45-13_deploy.log. |
| Current build | hbuilds/current -> versions/01a29dc8-ca84-7b3b-9217-84aeb6c80d91 (metadata node_version=22). |
| Website availability | https://skyshcars.com HTTP 200; https://skyshcars.com/admin => 307 to /admin/login when signed out, 200 in an authenticated owner browser. |
| Rollback | Available: previous Hostinger builds 01a29dc1-0197-7af5-9d2f-5abdf3fb3969 (021208d) and 01a29db3-0f28-735c-8020-a26d9d1c4fda (eb0f67b), and the pre-session build 01a29d34-d1d4-7618-9357-e92fc63c0573 (5628b44). Database backup + hashes in SKYCARS_RECOVERY_GUIDE.md. |

Builds completed this session:
- 01a29db3 (eb0f67b): log 2026-12-22_12-21-30_deploy.log, completed 12:23:38 UTC (1m57s).
- 01a29dc1 (021208d): log 2026-12-22_12-36-42_deploy.log, completed 12:38:45 UTC (1m57s).
- 01a29dc8 (d9d96e2): log 2026-12-22_12-45-13_deploy.log, completed 12:47:22 UTC (2m1s). This is the latest code deployment; documentation-only commits are expected to rebuild but do not alter behaviour.

## B. Existing system preservation

- Before any change: production source exactly matched GitHub main 5628b44 (705 files; CRLF-normalised); 109 tables; 548 vehicles; 18,932 messages; 947 conversations; 957 customers; 2,104 vehicle_media; 9 quote_requests.
- After: 119 tables (109 + 10 new), 554 vehicles, 19,084 messages, 949 conversations, 959 customers, 2,134 vehicle_media, 9 quote_requests at 12:49 UTC. Increases are normal live traffic/created records. No existing table was altered, dropped or seeded. All existing data preserved.
- New quotations were not created in production; production writes this session were normal code-driven schema creation (new tables), two admin actions on conversation 951 (Return to AI + AI Reply Now to correct a false hold), and ordinary inbound data. No test customer, quote, ad or publication was created in production.
- Existing services remain: WhatsApp Cloud API config + webhook traffic, Facebook Page, Telegram bot config, DeepSeek key. Verified via read-only Graph/Telegram/DeepSeek requests and production events.
- Existing custom Round 1-25 improvements remain in the tree (no diff deletions). The only removed duplicate is automation cron no longer drains the AI reply queue.
- Existing authentication/cookies/roles/env not modified. No env value changed. No admin account added.

## C. New feature status (exact status vocabulary)

| Feature | Status | Evidence / limits |
|---|---|---|
| Sales Suite shell and all 8 tabs | VERIFIED LIVE | PTC Chrome visited all 8 after first deploy, HTTP 200; Playwright post-crawl 70/70 200 after first deploy; pages reloaded after later builds. No new browser errors. |
| Owner report metrics (incl. added 24h new customers, active chats, quotes, acceptances, priority buyers, popular vehicles, sample range) | VERIFIED LIVE | rendered from real DB after deployment; values change with live data. Heuristic scores labelled as triage hints. |
| Pipeline list/search; stage/loss save | UI VERIFIED LIVE; write action VERIFIED IN STAGING | staging UI wrote Qualified + note to sc_deals; no production test write. |
| Quotation create / private link / accept interest / price-change invalidation / revoke | VERIFIED IN STAGING; list UI VERIFIED LIVE | staging: SC-1 token link; accept sets accepted; price change says no longer current; revoke -> 404. No production quote created. |
| Quotation print / Save as PDF button | IMPLEMENTED BUT UNVERIFIED | button and print CSS rendered in staging; no actual PDF file was produced. |
| Manual ads attribution / manual spend entry | UI/list VERIFIED LIVE; spend write VERIFIED IN STAGING | campaign id validated; no production spend entered; no ads launched. |
| Inventory extras: video/inspection links, market reference, duplicate photo scan, supplier notice review | UI VERIFIED LIVE; write actions IMPLEMENTED BUT UNVERIFIED | controls/data present; no production writes. |
| Agent room | VERIFIED LIVE | shows live workflow jobs + ai_agent_events (real data). |
| Training lab 540-case simulation | page VERIFIED LIVE; action VERIFIED IN STAGING | staging Run checks -> 540/540; sc_runs row; no production lab run. |
| Health tab / sc_ticks worker check-ins | VERIFIED LIVE | ai-replies + automation ticks observed repeatedly: 12:24:02/03, 12:27:02/03, 12:32:05/03, 12:33:02/03, 12:38:03/04, 12:40:04/04, 12:49:03/04 etc; Health rendered them. |
| Reply oversight page | VERIFIED LIVE | 200 after deploy: metrics, budget, playbook loaded, DB connected, qualification bands, unresolved list, recent review events. |
| Turn review / Work->Supervisor model review / dispatch ledger | PARTIALLY WORKING - corrected, now demonstrating live accepted reply | Live: draft_checked events; sales_dispatch accepted; after fixes conversation 951 got issues [] and reply 19087 delivered. Defects found and fixed are listed below. No automatic 60s-window reply has yet completed without manual intervention. |
| 60-second delay (WA + Messenger) | LOCALLY TESTED (unchanged) | src/lib/ai-rules/ai-queue.ts unchanged vs 5628b44; NORMAL_REPLY_DELAY_SECONDS = 60; unit suite covers; no real customer delay test done. |
| Six-language BuyerPanel selector | VERIFIED LIVE (rendered); VERIFIED IN STAGING (interactive) | /vehicles/116774 rendered Enquiry language; staging: 6 options, French switch, watch stored/cleared, price drop shown. |
| Local price watch | VERIFIED IN STAGING; visible live | localStorage sc.watch.<stock>; no server notification; documented limitation. |
| Quote private link | VERIFIED IN STAGING | 48-hex random token; noindex; customer name absent. |
| Video/inspection links on vehicle page | IMPLEMENTED BUT UNVERIFIED | render only if sc_assets record exists; no production record set. |
| Owner WhatsApp daily digest | IMPLEMENTED BUT UNVERIFIED (off) | no SC_OWNER_* env configured -> Health says Off; not sent. |
| Owner report additions (our patches) | VERIFIED LIVE | labels rendered in live report. |
| Weekly follow-up policy / no-early-outreach | LOCALLY TESTED / preserved | no follow-up change in this diff. |
| Existing public web features and admin pages | VERIFIED LIVE | 70-route post-deploy crawl 70/70 200; 3 pre-existing page-hydration errors remain. |

## D. AI agent system

- Hierarchy remains HUMAN ADMINISTRATOR -> SUPERVISOR AI -> WORK AGENT AI -> SALES AI -> CUSTOMER. New review path is src/lib/turn-oversight.ts; details in SKYCARS_AGENT_ARCHITECTURE.md.
- Supervisor/Work/Sales all enabled. agent_work_policy caps (owner-set): work 500/day, supervisor 300/day, 0/0 min cooldown; new reserveReview shares these atomically. No policy value was changed.
- Human takeover / supervisor hold: confirmed supervisor_wait blocks even with force path; conversation 952 is under a genuine Supervisor hold for an unreadable unsupported message (job 893: no Sales reply possible without staff). Do not clear it without reading the media.
- Agent communication: existing persistent command records (guidance) preserved; new reviewed drafts use guidanceIds and only mark applied after accepted reply; command_applied / command_verified events observed live (12 guidance records verified in the 951 reply).
- Shared context: all three roles read same conversation, state, catalogue, policy, ads, memory.
- 60s delay constants and queue reset generation: unchanged/verified by code diff and unit tests.
- Follow-up policy: untouched. Watchdog remains only for genuinely unanswered turns, not for marketing outreach.
- Important: our first live review observation found two real defects (below). After fixes, a delivered live reply was produced: conversation 951 "Bonjour ! Puis-je en savoir plus à ce sujet ?" -> draft_checked issues [] at 12:49:04 -> reply 19087 delivered at 12:49:05 -> reply_quality_review ok at 12:49:06. Its first attempt was blocked by false positives; the false hold was cleared through the Return to AI API and the reply sent via the explicit AI Reply Now action (standard product controls).

### Live defects found and corrected during supervision

1. 12:31 UTC, conversation 4 (a verified contact, owner number): reply watchdog re-queued it even though the webhook excludes verified contacts; new rules passed a 2014 Hayabusa answer for a message that said 2013 (post-send quality flagged vehicle_year_mismatch [2013] vs [2014]). Fixed in 021208d: watchdog now excludes whatsapp_verified_contacts; inspectTurn now blocks requested-year vs mentioned-year mismatch (with budget/currency-safeguard). 703 tests then pass.
2. 12:33-12:49 UTC, conversation 951 (French lead answering a two-vehicle Facebook ad): new inspectTurn falsely blocked a correct reply because French space-thousand amounts 3 594 / 11 606 were parsed as 594/606 and a legitimate multi-vehicle list was flagged ambiguous_vehicle. Fixed in d9d96e2: amountsIn now normalises space thousands; inspectTurn allows a clause-matched multi-offer when each year/model price matches its own catalogue unit; test added; 704 tests pass. Hold cleared via Return to AI + explicit AI Reply Now; reply 19087 was delivered; dispatch accepted; quality review ok. The customer waited about 15 minutes due to these defects; none was a wrong price.

## E. Integrations (verified evidence)

- WhatsApp Cloud API: configured. Read-only Graph request 200 on 2026-12-22: display "+86 157 7802 5441", verified_name "sky second hand cars", quality_rating GREEN. Webhook traffic: webhook_received/inbound events at 12:24, 12:40, 12:49; message statuses delivered; 356 AI + 1302 human outbound in 24h at baseline snapshot. No test message sent.
- Facebook Page: configured; Graph /me 200 id 1288907587634252 name "Sky second hand cars and motorcycle". Existing social_publications 37 sent, 4 failed, 1 uncertain. No post published by this session. Messenger configured; no live Messenger test.
- Telegram: getMe 200, username Skyshcarsbot, is_bot true. Telegram automation page 200. No message sent; no new source configured.
- DeepSeek: authenticated chat completion 200 in 979ms (model deepseek-flash; choices present; max_tokens 5 intentionally). Live AI replies and model reviews occurred (draft_decision model_pass). No prompt/key printed.
- Verified contacts: 2 records exist (owner number + Round24 QA supplier); preserved. Watchdog exclusion fix deployed.
- Background workers: ai-replies and automation ticks continuous after deployment; no cron config changed. sc_reports empty (digest disabled).
- Server automation: Hostinger auto-deploy from main worked 3 times (build logs); 1m57s-2m1s each. sc_ticks after each deployment. ps shows two next-server workers after each wake (Hostinger process behaviour; both same cwd/current build, RSS ~150-250MB); no stderr; site 200.
- Group Reader: FAILED/OFFLINE (stale heartbeat 2026-12-21 12:35:46 UTC), pre-existing; no fix or claim. Reader depends on local desktop bridge. Existing WhatsApp Web sessions not touched.

## F. Performance snapshot

- Public homepage curl: ~1.25-2.0s total for 85.7KB response during measurements; admin login page ~0.86s. Acceptable but shared-hosting variable.
- Before-deploy DB: 109 tables; after 119. Database size reported 400.9 MB in Health. sc_ticks age <60s at checks. Pending 0 at final snapshot; overdue 0. No console ERROR/stderr after deployments; console log only at startup.
- Delay: 60s still after latest inbound (not reduced). Early prepare at 6s cannot send. Actual delivery = 60s + cron/model time. We did not measure normal queue end-to-end live; staging confirmed mechanics.
- Two next-server processes present while Hostinger served (same cwd, after wake). No evidence of duplicate sends (dispatch accepted 2 rows; replies unique). Repeated ticks show workers healthy.

## G. Remaining actions / caveats

- Real customer-facing normal-model-review path not yet observed completing unattended after deploy: the first live attempts exposed the two bugs above, fixed; a later 951 reply succeeded only with explicit AI Reply Now. Please watch sales_turn_reviews, draft_blocked and delivery_uncertain.
- Group Reader is offline (owner action or local bridge).
- 4 failed / 1 uncertain social posts remain. Pre-existing hydration errors and Invalid Date strings remain (see SKYCARS_KNOWN_ISSUES.md).
- No end-to-end real WhatsApp message was sent as a test; owner-approved test number still needed for that confirmation.
- Optional: approve owner digest configuration before enabling; align Node runtime; set NEXT_PUBLIC_SITE_URL.


## Supervision addendum (checked 13:03 UTC)

- Documentation-only commit b0fefaecaa88f52b5f857cde3cd0757146ab1aef deployed as build 01a29dce-dabf-7435-9f9f-53de0426f39b: log 2026-12-22_12-51-50_deploy.log, Deployment completed 12:54:44 UTC (2m54s). It contains no code change (same code as d9d96e2). Current symlink now points at that build. Monitoring continued to 13:03:16 (15m54s after the final code deploy).
- 12:58:40 UTC new lead (conv 954) "Hello! Can I get more info on this?": ai_queued delay 60; 12:58:49 early draft_decision + draft_prepared work model_pass, supervisor model_pass, issues []; 12:59:12 draft_checked reused=true, model_pass/model_pass, issues []; 12:59:13 sales_dispatch accepted; message 19094 delivered 12:59:14; reply_quality_review ok. This exercises early review -> reuse -> final gate -> dispatch -> delivered success. The reply event says trigger "manual" (likely a staff/owner AI Reply Now action; no audit row was found), so this particular success does not prove unattended cron delivery.
- 13:01:58 UTC conv 953 (after an earlier customer "Yes please, what kind of goods?" plus a staff voice note at 12:58:37): new message triggered early review; 13:02:07 both models answered model_revise (draft repeated intro); 13:03:00 supervisor_waiting_for_staff "Review required before sending this turn" (issues []). This is a legitimate staff-review hold, not cleared. Conversation 952's hold is also still valid (unreadable media).
- Final supervision state 13:03:16 UTC: ticks ai-replies 13:03:10 (age 6s) and automation 13:03:03 (age 13s); pending 0; 3 accepted dispatches (conv 4, 951, 954), 4 review rows; 119 tables; homepage HTTP 200 in 1.3s. Only console ERROR line after deploys was Hostinger's normal "lsnode: no request in 300 seconds, exit." idle manager line at 13:02:51 (server wakes on next request). Next next-server processes observed after wakes = two, same current cwd, no stderr.
- The 15-minute post-deployment observation window is complete. No persistent monitoring service was installed; continued monitoring relies on existing Hostinger cron and admin Health (reopen it later).
