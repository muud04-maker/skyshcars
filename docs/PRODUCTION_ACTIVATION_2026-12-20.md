# Sky Cars — production activation 2026-12-20

Operator: autonomous DeepSeek Harness session. All times are local (Asia/Shanghai, UTC+8).

## Final state

- Production commit: **4a546ff** (Hostinger GitHub auto-deploy: Completed, Current at 15:18:37).
- Previous production commit: **5fd7111** (tag `pre-activation-5fd7111`, kept in git).
- Intermediate activation commits: b34b33a (semantic command verification + configurable limits), 82bf10d (Work/Supervisor JSON truncation retry), 4a546ff (semantic-call cost guard).
- GitHub origin/main is now equal to local main (the previous 11-commit drift was pushed). No force-push was used.
- Agents: Sales AI, Work Agent AI and Supervisor AI all enabled in `agent_control_settings`.
- Follow-up auto-dispatch and auto-approval were turned OFF because owner authorisation is not yet recorded and the two Meta templates are PENDING.
- Cooldowns / caps (DB-backed in `agent_work_policy`): Work 5 min / 12 per day; Supervisor 10 min / 6 per day.

## Problems found and repaired

1. **Expired Facebook Page token** (190/463, expired 28 Oct 2026). The system user `whatsapp_ai_agent` had no Page asset. Assigned only the Sky Cars Page (1288907587634252) with partial access Content + Messages and calls, then fetched a fresh non-expiring PAGE token via `/me/accounts`; replaced META_PAGE_ACCESS_TOKEN. Readiness now shows the correct Page connected (connected:true).
2. **WHATSAPP_APP_SECRET was missing** (signature mode compatibility). Captured it from the Meta app dashboard, added the env var, set REQUIRE_WHATSAPP_SIGNATURE=true; signature mode is now `secure` (HMAC-SHA256 X-Hub-Signature-256 over the raw body, timing-safe).
3. **AUTOMATION_CRON_SECRET was missing** (cron fell back to WHATSAPP_SERVICE_SECRET). Generated a dedicated 43-char secret, added it, restarted via Hostinger. Verified 200 with the secret and 401 without / wrong secret.
4. **AI analysis limits were env-only and not editable**. Added four additive columns to `agent_work_policy` and admin API action `automation_limits`; added the four numeric inputs on the AI dashboard. Defaults 5/12 (Work) and 10/6 (Supervisor) preserved. AGENT_AUTO_WORK_DAILY_CAP=12 and AGENT_AUTO_SUPERVISOR_DAILY_CAP=6 also set explicitly in Hostinger.
5. **Command completion was not semantic.** `verifyAppliedGuidance` marked a command complete because an outbound message id existed. Replaced with realistic verification: deterministic checks for repeat instructions / explicit price corrections; an independent DeepSeek semantic verifier for one-shot scoped commands (command vs. actually sent reply text + previous reply + last customer message + current vehicle); on failure record `verification_failed`, reopen once, and after 2 failures set status=failed + create a Supervisor review job + record escalation history. History stages: created → validated → active → applied → verified → completed (with `reopened`, `verification_failed`, `escalated` branches).
6. **Work/Supervisor analysis JSON was truncated at max_tokens=1000** (DeepSeek finish_reason=length at ~4248 chars; repeated production failure of Work runs). Raised cap to 2400 and added a one-time retry at 4000 when finish_reason=length. Verified live: Supervisor→Work task #26 completed with a 5k-char audit report after the fix.
7. **Semantic verification cost risk**: the first reply applied 9 persistent global guidance items and made 7 semantic LLM calls. Added a guard: persistent/global guidance (re-applied every reply) gets delivery-level confirmation without a semantic model call; semantic verification is reserved for one-shot/scoped correction commands.
8. **Two WhatsApp reply templates didn't exist at all** → submitted `skycars_followup_check` (MARKETING) and `skycars_review_request` (UTILITY) via the WABA message_templates API. Both PENDING. No template env vars are set yet so drafts cannot be approved/sent until Meta approves (and owner authorises).

## Environment variables (names only)

24 keys existed initially; five were added during this session (29 total). Verified initial 24:

- DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD — validated by a live mysql2 connection and a full backup.
- ADMIN_EMAIL, ADMIN_PASSWORD — validated by admin API login (role owner).
- AUTH_SECRET, AUTH_URL — present, session/login API working.
- DEEPSEEK_API_KEY — validated 200 from api.deepseek.com; deepseek-flash available (deepseek-v4-pro also listed).
- META_PAGE_ID — equals the Business Portfolio Page 1288907587634252.
- META_PAGE_ACCESS_TOKEN — replaced with a fresh valid PAGE token (expires_at=0).
- WHATSAPP_ACCESS_TOKEN = WHATSAPP_TOKEN (identical duplicates) — system-user token, is_valid true, user 122140783347469608, expires_at 0, broad whatsapp/pages scopes; /me returns whatsapp_ai_agent.
- WHATSAPP_PHONE_NUMBER_ID = PHONE_NUMBER_ID (identical) — 1211951222010481, linked to +86 157 7802 5441, quality GREEN, CLOUD_API, LIVE.
- WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN (identical) — present, 23 chars.
- WHATSAPP_SERVICE_SECRET — present (bridge secret), reused by bridge; cron no longer relies on it as fallback.
- TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_SOURCE_CHAT_ID — present; not re-validated this session.
- SUPABASE_URL, SUPABASE_API_KEY — present legacy keys, no code reference in src (candidate cleanup).

Added during this session: WHATSAPP_APP_SECRET (secret, validated secure mode), AUTOMATION_CRON_SECRET (43-char, validated), REQUIRE_WHATSAPP_SIGNATURE=true, AGENT_AUTO_WORK_DAILY_CAP=12, AGENT_AUTO_SUPERVISOR_DAILY_CAP=6.

Not configured (safe defaults in code): WHATSAPP_GRAPH_VERSION / META_GRAPH_VERSION (v26.0), DEEPSEEK_MODEL (deepseek-flash), NEXT_PUBLIC_SITE_URL (https://skyshcars.com), VISITOR_HASH_SECRET (falls back to AUTH_SECRET), META_APP_ID/APP_SECRET (not needed for WA signature), WORK_AGENT_*_TEMPLATE_* (waiting for Meta template approval).

A secure before/after copy of environment values is stored outside the repository at C:\Users\muud_\skycars_recovery\production-env-before-after-2026-12-20.secure.json (ACL restricted to the Windows user).

## Meta / WhatsApp details

- App: Sky sedond hand cars AI (1377693417861222), Business portfolio Sky Cars and Motorcycles (1886606305651789).
- WABA: 2493775781044809 "sky second hand cars" — account_review_status APPROVED, business_verification_status not_verified.
- Phone: 1211951222010481 — display +86 157 7802 5441, verified_name "sky second hand cars", quality GREEN, platform CLOUD_API, account_mode LIVE, code_verification NOT_VERIFIED (pre-existing; not blocking test).
- Webhook: whatsapp_business_account → https://skyshcars.com/api/whatsapp/webhook, active. Fields: messages, group_status_update, group_lifecycle_update, history, smb_message_echoes (v26.0). Subscribed apps: our app + a pre-existing Botpress integration.
- Templates: before 0; now 2 PENDING (skycars_followup_check — MARKETING, en_US; skycars_review_request — UTILITY, en_US). No template env vars set until approved.
- Pre-existing stale subscriptions remain for object "application" and "user" pointing to old trycloudflare callback URLs. Not touched (outside WhatsApp flow).

## Cron / background automation

- Hostinger per-minute cron calls /home/u110431207/domains/skyshcars.com/hbuilds/current/nodejs/public/tools/skycars-cron.mjs (node 22, --env-file hbuilds/config/.env); it calls /api/cron/ai-replies and /api/cron/automation with the Bearer secret.
- Verified: with new AUTOMATION_CRON_SECRET both return HTTP 200; without/wrong secret 401. Output after deployment shows {"path":"/api/cron/ai-replies","status":200,"ok":true} and automation 200.
- Hostinger Cron page still has an old hourly job pointing at .../nodejs/cron (path not in current repo). Low risk legacy entry; not used by activation (optional cleanup).
- Automatic supervision state shows real automatic processing: work_ai_count=4, supervisor_ai_count=3, queue processed=1. Automatic work/supervisor runs were produced by the cron worker, not by a manual Run Analysis button.

## Command verification: design implemented

- New pure module src/lib/command-verification-rules.ts: deterministic verdict (repeat vs previous AI reply; explicit USD price correction vs verified vehicle) + needs_semantic.
- agent-control.ts verifyAppliedGuidance: fetch sent reply context; deterministic or semantic (callAgentJson, independent verifier); pass → verified+completed; fail → verification_failed history, reopen (attempt 1) or fail+Supervisor review job (attempt 2).
- Persisted columns: verification_state, failed_at, reopened_at on agent_control_guidance (additive).
- New history actions: verification_failed, reopened, escalated, verification_unavailable, command_verification_failed event.

## Live controlled tests (production)

- Created test website-chat conversation 758 / customer 764 named "QA Verification Test" through the public /api/chat/website route (Sales AI replied).
- **Test 5 (live)**: Supervisor issued conversation-scoped command #23 ("begin with exact phrase Sky Cars verification check:"). Next reply #15251 started with that phrase. Command lifecycle: created→validated→activated→applied→verified→completed. verification_state=passed, source=semantic (confidence 95% in verification_result).
- **Test 4 (live)**: Supervisor→Work task #26 with execution_mode=task. Applied automatically, Work ran and completed with a real report (Sales AI follow-up readiness audit) — verification_result recorded. Earlier #24/#25 failed due to the token truncation bug, now fixed by 82bf10d.
- Automatic supervision processed a `command_verification_failed` event from the first live semantic run; work/supervisor counters confirm automatic activity.
- Test 9 partial (live): commands persisted across three consecutive deployments (b34b33a → 82bf10d → 4a546ff); no duplicate commands because of unique command_key; no duplicate messages observed.
- Test 14 (live): website 200, health ok (database connected), schema-health 28 checks ok, 251 available (199 cars/48 motorcycles), 235 with exact photo, public vehicles API responds.
- Fixture-tested (check:ai 604 passing): repeat detection/correction (T1), price contradiction (T2), authority override (T3), customer-specific Supervisor sales command (T5), human escalation for sensitive cases (T6), ineligible follow-up gates (T7), human takeover blocks AI (T10), restart idempotency keys (T9), and the semantic verification module.
- Not live-tested: real WhatsApp inbound/outbound this session (no controlled recipient supplied), eligible follow-up delivery (blocked by pending templates + owner auth), live human-takeover race, full browser click-through of all dashboard pages.

## Backups and rollback

- DB backup: C:\Users\muud_\skycars_recovery\skycars-db-backup-2026-12-20.sql.gz (320,952,629 bytes gzip; gunzip tail `-- DUMP COMPLETE tables=97 rows=84669`; SHA-256 1cc1ab70fab1b1d0a018d2a785fc6c4fe5465fe1e5d4e650025a76f0195da6d5). Taken after activation through mysql2 streaming via a temporary Hostinger IP whitelist (37.9.33.50) that was REMOVED afterwards; DB page shows "No external connections yet".
- Pre-change candidate from previous session: Downloads/u110431207_skycars_full (2).sql (424 MB) is truncated (no charset footer) — not relied on. Two earlier 2026-10-29 / 2026-11-06 files appear complete but stale.
- Git backup bundle: C:\Users\muud_\skycars_recovery\skyshcars-all-commits-2026-12-20.bundle (all refs). Tags: pre-activation-5fd7111, activation-4a546ff.
- Env before/after secure copy: see above (ACL restricted file outside repo).
- Rollback app: Hostinger → Websites → Deployments → select a previous Completed deployment (e.g. 5fd7111, 14:15 or b34b33a) → Roll back, or revert commit and push (never force-push). The GitHub-connected deploy redeploys automatically.
- Rollback DB: phpMyAdmin → Import the .sql.gz (or gunzip + import). Note additive columns/settings can stay if rolling back code only.
- Rollback env: restore values from the secure env snapshot via Hostinger Environment variables, then Apply changes (triggers redeploy).

## Remaining limitations / owner decisions

- Proactive WhatsApp follow-ups remain OFF (auto_dispatch=false, auto_approve_high=false). Both templates PENDING; after approval, set WORK_AGENT_FOLLOWUP_TEMPLATE_NAME=skycars_followup_check / LANGUAGE=en_US / BODY=<exact approved body> and the REVIEW equivalents, then explicitly authorise. No campaign was sent; optedInCustomers=0.
- Group Reader bridge has never connected (pre-existing readiness fail; optional).
- Pre-existing readiness fails remain as historical log entries: fb_last (old expired-token failure), ai_last_error (22 days old), waiting10 (67 chats waiting >10 min). They did not re-occur after the fix in this session; dashboard data not cleaned.
- WhatsApp phone code_verification_status is NOT_VERIFIED (pre-existing; messages work; may affect template approval speed).
- Supervisor independent verification of Work task results (beyond recorded execution_result + automatic escalation jobs) is not a separate implemented step.
- No new live WhatsApp message was sent; a controlled recipient was not supplied. Signature validation and API token/phone validated by API.
- SUPABASE_URL / SUPABASE_API_KEY are unused legacy variables; optional removal after review. Old hourly Hostinger cron pointing at /nodejs/cron is legacy.
- Full admin dashboard browser click-through was replaced by authenticated API checks + production build (no visual redesign).
