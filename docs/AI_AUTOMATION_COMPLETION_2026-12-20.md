# Sky Cars — AI automation completion, 2026-12-20 (round 2)

Continues `PRODUCTION_ACTIVATION_2026-12-20.md`. Code deployed (prior to this docs commit): 974214d.

## Added / repaired in this round

- **Facebook permission verification**: added META_APP_ID + META_APP_SECRET to Hostinger. `facebookPublishPreflight` now reports debugAvailable=true, connected=true, managePostsVerified=true, publicationReady=true, publicationReadiness="verified", 29 scopes, 0 missing.
- **Live Facebook publication**: posted genuine available Kawasaki GTR1400 (vehicle 101201, stock SC234350, 2012, $2,981, exact photo) via the existing guarded `publishVehicleToFacebook` → post `1288907587634252_122130425733429569`, permalink https://www.facebook.com/122130425805429569/posts/122130425733429569. Graph API read-back confirms created_time and 141-char message. Second attempt returned "Already posted" (duplicate guard). The previous failed attempt from 16 Dec (expired token) is succeeded by this retry.
- **Telegram pricing gate unblocked**: `telegram_automation_v36` settings had `markup_usd=null` and `min_extraction_confidence=1`, so no Telegram listing could ever pass `telegramSellingPrice` / the auto gate. Set approved default markup $1,000 (MASTER_PROMPT_SKY_CARS.md) and default confidence 0.65. enabled/auto_publish/auto_approve_new/auto_facebook were already true; auto_whatsapp_group stays false.
- **Telegram webhook re-registered**; the pending 403 was an unauthorized private chat ("Hi", chat 6800744892) correctly rejected by the source-chat allow-list. The authorized supergroup is -1004401473313 (Skyshcars), bot @Skyshcarsbot, admin.
- **WhatsApp Group Reader bridge repaired to start**: Puppeteer 25 expected Chrome 156 but this PC has Chrome 159/158; .env now sets PUPPETEER_EXECUTABLE_PATH to C:\Program Files\Google\Chrome\Application\chrome.exe (the bridge already supported this env var). The bridge is now running and heartbeating: state `qr_required` (WhatsApp account must be linked by scanning the QR page). Local .env: bridge dir; state dir C:\Users\muud_\skycars_recovery\group-reader-state; QR page http://127.0.0.1:3199/?token=<QR_ADMIN_TOKEN from .env>. The bridge runs only while this computer is on.
- **WhatsApp supplier source (Dr Mohamud)**: new additive table `whatsapp_supplier_sources`; only phone +8618587586441, display "Dr Mohamud Bashir", verification_status=verified, enabled. Verified against Sky Cars customer #4 Dr Mohamud Bashir, phone +8618587586441, China, 146 history records (the user-supplied 18587586441 → +86 prefix). WhatsApp Desktop UI verification could not be completed (CUA access approval timed out); not retried.
- **Bridge supplier-contact support**: /api/bridge/whatsapp-group/config returns `contacts`; bridge loads allowedContacts; `contactAllowed(chat)` accepts only exact authorized phone chat id (not @g.us); processMessage allows group OR contact; ingestion route accepts supplier-contact sources (isSupplierContactAllowed: enabled=1 AND verification_status=verified) and rejects all other chats. No outbound messages are sent by the bridge (read-only).
- **New AI Automation dashboard** `/admin/ai-automation` + `/api/admin/ai-automation`: overview cards (Telegram, WhatsApp bridge/supplier, Facebook, worker, counts), Telegram settings + probe/queue/retry, supplier source enable/disable/add, group-reader sync request, vehicle import queue with original text, photos, extracted data, source/advertised price, validation, website/Facebook status, approve/reject/re-extract/retry Facebook, supervision and policy summary, readiness checks.
- **New Integrations & Credentials dashboard** `/admin/integrations`: linked from System & Settings nav; shows connection state, last verification, warnings/expiry and all readiness checks without secret values.
- **Automation pause**: `ai_automation_paused` business setting + `/api/admin/ai-automation` POST action. Enforced in `processTelegramQueue`, `maybeAutoPublishTelegram`, bridge ingestion route (423) and `processAutomaticSupervision`. Toggled true→false live and verified via GET.
- **Import failures reach the existing AI supervision**: telegram processing/publication failures now emit agent events through `agentEvent` (vehicle_import_processing_failed / vehicle_import_publication_failed → classifier → agent_supervision_queue → Work → Supervisor), reusing V3, no parallel architecture.
- **Bridge startup safety**: source config fetched before WhatsApp link (so authorized contacts show), guard prevents manual-sync catch-up before client ready.

## Controlled tests this round

- **Telegram webhook controlled update** (update 990000001, authorized group, QA text "2025 Zhangxue 500RR motorcycle, 14,250 km, 500CC, manual, petrol, price $4,344 USD. Available. QA controlled duplicate test") → 200 stored, processed. New import #11: brand Zhangxue, model 500RR, year 2025, mileage 14250, engine 500CC, fuel petrol, transmission manual, source price 4344 USD, advertised price 4344, category motorcycle — extraction OK. It went to pending review (association ambiguous, extraction confidence 0, 0 photos) and was NOT published. Rejected afterwards (review_status rejected).
  - Note: the duplicate match was classified "new" (duplicate risk 0) because the existing vehicle 101359 has brand and model both "Zhangxue 500RR"; this is a matching data-quality observation. It stayed pending because other gates blocked it.
- **Facebook live publication**: as above — success + Graph verify + duplicate guard.
- **Pause control**: ON → GET paused=true → OFF → false.
- **New pages**: /admin/ai-automation 200 (contains AI Automation), /admin/integrations 200 (contains Integrations), authenticated.
- **Readiness/API**: ai-automation API 200; build passed; 607 check-ai tests passed (604 previous + 3 new automation-completion tests); TypeScript passed.
- **Waiting chats**: admin list (latest 300) has 66 needs_reply>10min (readiness reported 67 across all): human mode 26 (all >7d old, 5 needs_staff), both 7 (6 >7d, 2 staff), ai 33 (17 >7d, 9 staff). 16 total needs_staff, 0 with future ai_paused_until, 0 locked. Oldest last activity 2026-10-01, newest 2026-12-19. No messages were sent; old chats require staff/context review, not automatic replies.

## Not completed / limitations

- **WhatsApp link is not active**: bridge is state qr_required. No WhatsApp supplier or group message has been ingested this round. Need the owner to scan the QR on the local machine (or ask me again after opening the QR page). No real WhatsApp vehicle extraction/photo matching/group membership sync was tested live.
- **Meta App Secret rotation blocked by password re-auth**: the previous session's app secret was sent as a Chrome omnibox Google search query (found in Chrome "Network Action Predictor" URL q=<secret>). We attempted the Meta Show/Reset flow; Meta requires re-entering the account password (owner Mohamud Bashir Hussein). We cancelled without entering it. The secret is NOT rotated yet. Owner action: Meta App settings → Basic → Reset App Secret; then update WHATSAPP_APP_SECRET and META_APP_SECRET in Hostinger (same value), Apply, and verify webhook signature mode stays secure. Also clear that Chrome history entry / browsing data. We could not delete the live predictor row (Chrome has DB locked).
- WhatsApp Desktop saved-contact verification could not be done by UI (CUA consent timed out); it was verified from the customer DB record instead.
- No genuine Telegram listing with photos has arrived since the markup gate was fixed; auto-publication from Telegram was not live-tested. The manual Facebook publication path was live-tested instead.
- Group participant names/roles/membership matching requires the bridge to be linked; not produced. Group reader schema/heartbeat is ready and the page shows qr_required.
- Existing readiness fails remain (historical old errors, waiting chats) as previously reported; no cleanup of old records.

## Useful production checks

- ai-automation API (admin): GET https://skyshcars.com/api/admin/ai-automation
- new pages: /admin/ai-automation, /admin/integrations
- Facebook post: https://www.facebook.com/122130425805429569/posts/122130425733429569
- bridge QR page (local only): http://127.0.0.1:3199/?token=<QR_ADMIN_TOKEN in tools/whatsapp-group-bridge/.env>
