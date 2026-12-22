# AI sales fixes - progress (branch claude-dev4)

Resume rule: parts are done in order 1 -> 9. Each part = one commit.
Offline tests: `npm run check:ai` (compiles src/lib/ai-rules with tsconfig.check.json, then runs scripts/check-ai/*.test.cjs).

Last verified on this branch: `npx tsc --noEmit` PASS | `npm run build` PASS (next build --webpack) | `npm run check:ai` PASS (80 tests).

| Part | Status | Wired into the live flow | Tested offline | Needs manual live test |
|---|---|---|---|---|
| 1 AI Catalog | DONE | vehicles.ai_enabled + one-time 72h migration; catalog filter in AI search, stock lookup, inventory summary and photo selection; disabled car named -> "not available right now"; empty catalog -> honest message + staff flag; checkbox in the vehicle form and Group Reader approval; admin page /admin/ai-catalog; business_settings.ai_catalog_mode selected/all | catalog SQL (01-catalog) | migration on the live DB; the toggles |
| 2 Welcome once | DONE | welcome_log with a unique key per customer, claimed atomically BEFORE sending and released if delivery fails; backfill so existing customers never receive it; first reply carries the answer + website + WhatsApp-group invite in ONE message (EN/AR/SO); settings in business_settings `whatsapp_welcome`, editable at /admin/settings; after the welcome, the site root and chat.whatsapp.com links are stripped from AI replies unless the customer asks (staff messages are never filtered). Uses the ONE reply engine, so the welcome also counts as the only reply for that burst. | 02-welcome (11 tests: first message, later message, webhook retry, parallel workers, existing customer, ad-click, failed send + retry, link filter, disabled setting) | first-contact delivery on real WhatsApp; backfill against the live DB; Admin Settings save |
| 3 Referral | DONE (core) | Webhooks store `message.referral` (WhatsApp + Messenger) into `chat_referrals`; resolution order = saved staff correction -> `social_publish_log` (`external_id`, status='sent') -> strict headline/body match against the AI catalog (`ai-rules/match.ts`, handles truncated "..."); matched car becomes the CURRENT CAR and the reply is told to answer name/year/price/key specs and ask ONLY the destination; AI-disabled match -> "not available right now", no price/photos; unmatched -> honest line, never "which vehicle?"; logs referral_matched / referral_unmatched; `GET/POST /api/admin/referrals` saves a source_id -> vehicle correction. | 03-referral (12 tests: matcher never forces a wrong car, generic-only = none, brand-only = candidates, stock number, truncated headline, year narrowing, multi-token brand, matched/unmatched/disabled wiring) | the real Meta referral payload shape; the admin correction control (API exists, the chat-panel button lands with Part 7); social_publish_log rows on the live DB |
| 4 Strict matching + photos | DONE (core) | findVehicles now uses the strict matcher (`ai-rules/match.ts`): brand and/or model evidence or an exact stock number, never generic words; ambiguous -> a short candidate list, never a forced car; empty -> honest. Per-chat CURRENT CAR in conversation_state: set by a referral, a stock number or a single confident match, and used for follow-ups ("price?", "photos?", "still available?", "engine?", "mileage?" via `ai-rules/vehicle-intent.ts`). Photo requests send only EXACT approved photos (`whatsappPhotosForVehicle`, `exactPhotoSql`); no exact photos -> one honest line; an ambiguous photo request asks which car instead of sending an arbitrary one. Webhooks no longer switch a chat to HUMAN because media arrived (they flag staff and keep AI on). | 04-matching (7 tests: follow-up topics, anaphora vs fresh request, pure follow-up matches nothing, year disambiguation, AI-catalog-only guard, stock number in a follow-up) | real customer photo/voice handling; the reply text on live DeepSeek; perceptual photo matching is NOT implemented (falls back to the media-AI description, else a short "which of these?" list) |
| 5 Reply quality, one reply | DONE (core) | Context is now ONLY the last 25 messages of this conversation, labelled [CUSTOMER]/[STAFF]/[AI] (`ai-rules/context.ts`). Deterministic slot tracking (`ai-rules/slots.ts`): destination, budget, body type, steering, fuel, transmission are remembered in `conversation_state.slots` and known_slots is passed to the model, which is told never to ask again. Facts block is capped at the current car + 8 cars. Prompt rules: staff ([STAFF]) override the AI, memory is only a hint (never "you were looking at X" unless it is in this conversation/referral/current_vehicle), answer first, at most ONE question, <=3 short sentences, customer language, never invent. One reply per burst: per-chat lock + ~3s burst merge + answered marker written BEFORE send (two workers can never produce two replies). | 05-reply (9 tests: 25-message window, labels, roles, slot capture, budget styles, year-is-not-a-budget, merge, no repeat); burst/retry/parallel in 02-welcome | real WhatsApp bursts; the reply text from live DeepSeek; whether the historical "two replies a minute apart" is fully gone can only be confirmed on live traffic |
| 6 Staff + AI | DONE (core) | Staff replies from the WhatsApp app are captured from Meta echoes (`value.message_echoes`, plus any `messages` entry whose `from` is one of our own numbers) and stored as `human`/outbound so the transcript shows them as [STAFF]; deduped by external id; the AI is paused (business_settings `staff_ai_pause`, default 15 min, editable in Admin Settings) and never answers an echo. The automation cron now sweeps expired pauses (`sweepDuePauses`) so the AI returns by itself to a customer who is still waiting. Admin sent-replies also pause the AI. Quick actions API `POST /api/admin/conversations/[id]/quick-action` = sold (vehicle status sold) / not_available (status hidden). `GET /api/admin/conversations` now returns needs_staff, ai_paused_until, lock_until, current car and waiting_minutes, and floats HUMAN chats with a waiting customer to the top. | 06-staff (4 tests: echo recognition incl. +/formatted numbers, pause expiry, paused = no reply, sweep after expiry = reply) | real `smb_message_echoes` from Meta (must be enabled on the webhook); the "AI paused for 12:34" badge + quick-action buttons are Part 7 UI |
| 7 Real-time admin inbox | DONE | /admin/whatsapp is rebuilt on a delta polling endpoint (`GET /api/admin/conversations/inbox`, ~1s while the tab is visible, slower when hidden, backoff on errors) that returns only changes (conversations when the list cursor moved, messages newer than after_message_id plus delivery-status changes, and the small per-chat state row) and `{unchanged:true}` otherwise. Left panel: search + filters (all/waiting/ai/human/paused/needs staff), unread dot (new `conversation_state.last_read_message_id`), needs-reply badge, waiting time, mode chip, current-car chip, needs_staff badge, "PAUSED 12:34" countdown, "REPLYING" lock state. Right panel: strict chronological thread with day separators, CUSTOMER/AI/STAFF/SYSTEM labels, sent/delivered/read/failed badges with the failure reason (new `messages.delivery_error`), inline customer photos/voice/video/document metadata and clickable links (admin-only media proxy). Auto-scroll only when already near the bottom, otherwise a "New messages" button; browser title counter + optional sound. Reply box sends a staff reply, has quick replies, a vehicle picker and "send exact approved photos" (refuses when a car has no exact photos). Controls: Take Over / Return to AI / Pause / AI Reply Now / Sold / Not Available. Context panel: current car (+ correct it), known slots, Facebook referral card (+ correct the referral vehicle via the existing correction table), customer memory/notes. | 07-inbox (9 tests: unread, pause countdown, lock, waiting label, filters, search, delta merge, day separators, delivery badges) | live polling against the real DB; real media rendering with a Meta token; the "AI paused for 12:34" badge with a real staff echo |
| 8 Website + admin sales flow | DONE (audit + fixes) | Audited the public site first. Fixed: the vehicle CTA is now "Chat on WhatsApp" with the pre-filled message built by one tested helper containing the stock number AND the vehicle name (e.g. "Hello Sky Cars, I am interested in SC00129 - 2014 Chevrolet Trax.") plus the page link, used by both the vehicle page and every card; vehicle cards now label "Exact stock photo" (the "Representative image" label already existed); the homepage newest-stock section is labelled NEW ARRIVALS; a small dismissible WhatsApp-group banner (link + name from business_settings via welcomeConfig, once per visitor in localStorage, hidden on /admin and /lab, hidden when disabled) is wired into the site chrome. Verified by audit and left alone where already correct: login/signup hide provider buttons when unconfigured and never print setup text (AccountsUnavailable is neutral), the quote form already collects vehicle/name/WhatsApp/optional email/country/port/method/notes, cards use lazy loading and a "photo coming soon" placeholder instead of broken images, and no public page prints env/setup errors (grep-verified). | 08-site (3 tests: enquiry contains stock + name, URL appended, no dangling separator) | the real rendered pages on Hostinger; the group banner against the live business_settings value; motorcycles + shipment CRUD end to end |
| 9 Readiness, AI test box, tests | DONE | Readiness now adds real metrics with GREEN/YELLOW/RED semantics: AI Catalog count + mode, welcome messages sent today, ad/post referral match rate (7 days), last staff echo, chats waiting >10 minutes, last AI reply error, and open quotes/shipments/leads (on top of the existing DB, WhatsApp live check, signature mode, DeepSeek, media AI, Facebook Graph, Group Reader heartbeat, inventory/photo/import counts and customer-auth checks). New admin dry-run tool at /admin/ai-test (link added to the Sales nav) + `POST /api/admin/ai-test`: shows detected intent, matched car, current car, extracted slots, referral result, AI catalog decision, welcome decision, photo action, the cars the reply may mention, needs_staff and the final planned reply - with conversation id 0 and dryRun, so it never sends WhatsApp/Messenger, never writes an outbound message and never changes a production conversation. New deterministic invented-history guard (`ai-rules/reply-guard.ts`) used on every AI reply. Regression suite `09-regression` covers the live failures A-H (referral, old-stock leak, wrong generic match, duplicate reply/burst merge, invented history, short answers, staff labelling, media) plus no-group, pure-thanks, first-message, zero-inventory, unconfigured channel, answered-slot, disabled-car and failed-send cases. | 57 -> 74 tests total (07/08/09 added) | live DeepSeek output in the test box; the readiness metrics against the live DB |

## Shared reply engine (foundation shared by parts 2/4/5/6)

- `src/lib/ai-rules/engine-core.ts` - the ONE production reply path. It has no DB and no network: everything arrives through injected `deps`, which is why it can be tested offline.
- `src/lib/sales-engine.ts` - wires the real MySQL/Meta dependencies into the engine.
- Triggers that use it: WhatsApp webhook, Messenger webhook, return-to-AI catch-up, Admin "AI reply now", and the engine's own post-reply re-check.

## Not committed code / repo hygiene

- `Microsoft/` (a PowerShell ModuleAnalysisCache folder) and `.claude/` are now in .gitignore; they are local tool artifacts, not application code.
- PROGRESS.md is the source of truth for what is wired vs. what only exists.

## Part 10 - owner UX, AI behaviour and phone admin (this round)

- AI Catalog: lists EVERY vehicle (any status) with a Status column/filter and "Turn ON all shown", so the owner can always find and enable the cars they want. A car is only *sold* by the AI when its status is Available (the AI queries still require available + ai_enabled); enabling does not change public visibility.
- Admin inbox: rebuilt as list | conversation | customer drawer. The conversation keeps the space; the customer details (current car, photos, referral, slots, memory) live in a collapsible right drawer; quick replies are one dropdown that only inserts text; the header uses compact controls with a "..." menu (archive, mark unread, clear current car, vehicle sold / not available, delete).
- Bulk chat management: tick conversations (or select all shown) then Take over / Return to AI / Pause / Mark unread / Archive / Delete. Archive hides a chat from the inbox but keeps history and it stays searchable under the "Archived" view. Delete is owner-only, requires confirmation, removes the conversation + its messages and never touches the customer record.
- Responsive: `src/app/inbox.css` removes page-level horizontal overflow, contains tables, wraps long text and collapses the drawer/inbox on tablets and phones.
- AI behaviour: when there is no grounded answer for a real question/request the AI sends ONE short holding line ("Let me confirm that for you." / "Waan kuu xaqiijinayaa." / Arabic), flags the chat for staff and PAUSES so it waits for the owner; the holding message is never repeated. The prompt is capped at 1-2 short sentences (3 only if the customer asks for details) and must never guess a price, shipping cost or availability.
- Welcome/links: the first-contact welcome (answer + website + group invitation, once per customer) is unchanged. Staff can always send the website / group link manually from the inbox Quick replies dropdown; staff messages are never filtered.
- Phone admin (PWA): `manifest-admin.webmanifest` + `icon-admin.svg` + admin layout metadata make /admin installable to the home screen in standalone mode with a 6-tab mobile bar (Dashboard, Inbox, Inventory, Add car, Quotes, More). See MOBILE_ADMIN_BUILD.md.
- Android APK: NOT created here (no Android SDK/Gradle/network in this environment). The PWA is the supported phone path; MOBILE_ADMIN_BUILD.md has the exact Capacitor steps for the owner to build the wrapper locally.
- Still open from the request: full admin dashboard redesign (owner KPIs/quick actions), the marketing website polish pass, and per-vehicle step-by-step add form.

## Part 11 - master-plan completion pass (tasks 1-16)

Status (tests 90 passing, typecheck PASS, build PASS):

- Task 1 AI Catalog: DONE - all vehicles (any status), search incl. trim, filters (AI on/off, status, cars/motorcycles, brand, no exact photos, newest, added-in-N-days), pagination (25/50/100), per-row checkbox, select-all-visible, clear selection, bulk enable/disable server-side, "+ Add vehicle to AI" multi-select picker over Available inventory, "+ Add new vehicle", mobile card layout, no page overflow.
- Task 2 Add Vehicle: DONE - /admin/vehicles/new 5-step flow (Basic, Details, Pricing, Photos, Sales) with photo previews/reorder/cover/remove, AI + Facebook sales toggles, motorcycle category, success screen. "Save draft" not offered (the API has no draft state).
- Task 3 Dashboard: DONE - Today / Sales / Communication / System (green-yellow-red) + quick actions.
- Task 4 Inbox: DONE - list|chat|drawer, drawer collapsible (auto-narrow), bulk take over / return to AI / pause / mark read / mark unread / archive / restore / delete(owner), per-chat archive+delete, quick-replies dropdown (insert only) with Send website / group, Send vehicle picker, Sold / Not available, referral correction, archived view, mobile single-pane with Back.
- Task 5 AI behaviour: DONE - 1-2 short sentences, one holding line (EN/SO/AR) + needs_staff + pause + never repeated.
- Task 6 Staff override: DONE for sold / not available (deterministic rewrite of availability claims + prompt rule). Price and shipping corrections are detected (staffFact) but still prompt-level only.
- Task 7 Links: DONE - welcome-once unchanged, explicit ask allowed, staff quick replies for website/group.
- Task 8 Website polish: DONE - public trust/support strip (Why Sky Cars + Browse/Quote/WhatsApp/Contact) rendered on public pages only; mobile one-column layouts for grids and forms; no page-level sideways scrolling; safe-area aware CTA; homepage already carries hero search, New Arrivals, Cars, Motorcycles, Popular Brands, How Buying Works, Shipping to Africa and the WhatsApp CTA.
- Task 9 Motorcycle workflow: DONE - /motorcycles filters category='motorcycle', hides the legacy blank-brand rows, has a real empty state, uses the shared filters/sorting, the Add Vehicle flow saves category=motorcycle, the AI Catalog can filter motorcycles, and quote/WhatsApp/Group-Reader approval run through the shared vehicle paths. Covered by Part 13 static tests.
- Task 10 PWA: DONE (manifest, icon, standalone, safe-area, 6-tab mobile bar); inventory becomes cards on the AI Catalog page only.
- Task 11 Android wrapper: files created in mobile/admin-app (package.json, capacitor.config.ts, www/, README, .gitignore) + MOBILE_ADMIN_BUILD.md. Gradle/APK build is BLOCKED BY ENVIRONMENT (no Android SDK/network) - manual final step.
- Task 12 Quote/shipment UX audit: PARTIAL - both admin forms collapse to one column on phones and remain fully usable; the public quote form keeps port as a required field (server validates it), so "port optional" is the one item still open.
- Task 13 Privacy audit: DONE (public API whitelist, tracking safe fields, supplier feed secret, photo proxy, no env text on public pages).
- Task 14 Responsive audit: DONE at the shell level - html/body never scroll sideways, admin tables scroll inside their own containers, tables/cards collapse, long text wraps anywhere, safe-area padding, mobile tab bar, inbox single-pane, AI Catalog card layout, dashboard one-column. Individual pages were fixed through these shared rules rather than per-page rewrites.
- Task 15 Tests: 97 passing (adds 11-catalog, 12-staff-override, 13-website static checks). Not automated (needs a live DB): inbox bulk endpoints, vehicle/motorcycle creation, live PWA install.
- Task 16 Remaining after this pass: only Task 12's "port optional" and live-account verification (WhatsApp / Facebook / auth / Group Reader / PWA install / APK Gradle build).

## Part 12 - vehicle creation / duplicate stock fix + admin action audit

- Root cause of "Save Vehicle does not complete": `vehicles.stock_no` is UNIQUE. `POST /api/admin/vehicles` answered a duplicate with a bare 409 `"That stock number already exists"` (no code, no which-vehicle, no next step) and other failures returned `e.sqlMessage` to the UI. The old inline add form on `/admin/vehicles` had no duplicate guidance, so a duplicate dead-ended the flow. A stock number that already exists is a TRUE duplicate - the backend is the authority and still rejects it.
- Fix: structured errors `{ok:false, code, message}` + server validation (STOCK_REQUIRED, STOCK_INVALID, BRAND_REQUIRED, MODEL_REQUIRED, CATEGORY_INVALID, DUPLICATE_STOCK, CREATE_FAILED). DUPLICATE_STOCK returns `Stock number <X> already exists.` plus the existing vehicle (id/title/status).
- New admin-only `GET /api/admin/vehicles/check-stock?stock_no=` pre-check. The 5-step flow calls it on blur/Next and on save failure, showing "Stock number X already exists." with `View existing vehicle` and `Use another stock number` (entered values are preserved).
- One creation path: `/admin/vehicles` is now list + edit only (prominent "+ Add Vehicle" -> `/admin/vehicles/new`); Edit keeps PATCH, Hide keeps `status='hidden'`, the status dropdown keeps PATCH, and the list reloads after each action.
- Error handling: removed every `e.sqlMessage` leak (vehicles + shipments). Other failures now return friendly messages.
- Buttons: shared semantic classes `.btn-primary` (gold), `.btn-success`, `.btn-info`, `.btn-warning`, `.btn-danger`, `.btn-neutral` with hover, focus-visible, disabled and loading states, used by the vehicles list, the add-vehicle flow and the dashboard/catalog action rows.
- Tests: `15-admin-actions` (20 checks: create, duplicate code/message, AI flag, motorcycle category, status, list refresh, hide, edit wiring, catalog toggle, inbox bulk, quote/shipment/settings endpoints, no silent success, check-stock guarded, no sqlMessage, every admin route authenticated, button system, single creation path). Suite is 132 tests.
- Audit leftovers (not blocking): the quote/shipment admin forms still use plain `.btn` wording (no SQL leak), and the remaining admin pages use `.btn`/`.miniBtn` which map to the same palette but are not yet labelled semantically.

## Part 13 - three live UX/behaviour fixes + homepage New Arrivals

- A) Outbound photos in the admin transcript: `sendPlannedPhotos` returned the Meta image id but discarded it and stored only one text row, so the admin had nothing to render. Now every accepted photo is stored as its own outbound `message_type='image'` row with our own media URL (never a supplier URL), the Meta message id and a delivery status; the success label carries the real count and nothing is claimed when all sends fail. `ConversationDesk` renders images (thumbnail + click-to-enlarge lightbox, lazy loading), audio players, video previews and an "Open document" control; `mediaSrc()` uses the admin media proxy only for `meta:` references.
- B) AI Catalog UX: compact header (AI Inventory, counts, mode, `+ Add vehicles`, `+ New vehicle`), one search row with compact filters + a "More filters" panel, the bulk toolbar appears only when rows are selected (Enable AI / Disable AI / Clear / Select all visible), dangerous global actions moved behind a "More" menu with confirmation, and the Add-vehicles picker defaults to vehicles that are NOT in the AI yet with a sticky "Add N vehicles to AI" action. Same functionality, far less clutter.
- C) First-contact welcome: the "holding reply" branch skipped the welcome claim, so a brand-new customer whose first message had no grounded answer received only "Let me confirm that for you." with no website/group. The claim+append now runs for BOTH normal and holding first replies (still exactly once, still atomic, still released if the send fails). Added an owner/admin "Reset welcome" action in the conversation More menu (with the required confirmation) and a compact "Welcome: Sent <date> / Not sent" line in the customer drawer. Backfilled/old customers are unchanged.
- D) UTF-8: removed the double-encoded sequences (bullets/em dash/middle dot) across source and text files and replaced the generated caption separators with plain ASCII (`2024 Dongfeng Forthing T5 | 585 | $7,468`). A regression test now fails if any mojibake sequence returns.
- Homepage: New Arrivals is now ONLY `status='available' AND created_at >= NOW() - INTERVAL 10 DAY`, newest first, capped at 12, with "No new vehicles added in the last 10 days." + "Browse all vehicles" when empty. `/vehicles`, `/cars`, `/motorcycles`, AI Catalog and admin inventory are untouched.
- Tests: `16-live-fixes` (30 checks: photo transcript, welcome (incl. holding reply + reset), catalog UX, encoding, homepage arrivals). Suite is 161 tests.

## Part 14 - customer language + inventory answers

- Customer language: added `ai-rules/language.ts` with a deterministic detector (Arabic script, CJK, distinctive Somali words, English structure) plus `resolveLanguage()` implementing latest message -> explicit admin preference -> recent conversation -> English. Short/ambiguous messages ("ok", "yes", "hi", emoji) return null so the caller INHERITS the conversation language. The old detector needed two Somali clues, which is why "Gaari ma haysa" fell back to English. The reply instruction to the model now says to always answer in the customer's language and never translate stock numbers, prices or URLs; the detected language is stored additively in `conversation_state.slots.detected_language` (no schema change) and shown in the inbox drawer as "Detected language: X" (or "Language: X" when an admin set it).

## Part 15 - any-language replies + the 60-second AI reply queue

- Language (hybrid, any language): Level 1 deterministic - script detection (Arabic, CJK, Hangul, Cyrillic, Devanagari, Thai, Hebrew, Greek) plus distinctive Somali words and English markers; Level 2 inheritance - very short/ambiguous messages ("ok", "yes", "hi", emoji) keep the conversation language (latest -> explicit admin preference -> recent conversation -> English); Level 3 - a tiny DeepSeek classifier (`{"language_code","language_name","confidence"}` only, low confidence rejected) runs ONLY when the Latin text is undecided (`needsModelClassification`). French/Swahili/Spanish/Portuguese/Urdu etc. are now answered in the customer's language; the resolved language is stored additively in `conversation_state.slots.detected_language`, and the drawer shows "Preferred language: X" (admin-set) separately from "Detected language: Y".
- Dynamic hold + welcome: en/so/ar/zh keep fast hardcoded strings; any other language gets a generated short hold line and generated website/group lines (URLs never translated), cached in the additive `ai_language_labels` table so the model is called once per language. The engine takes the block/hold through optional deps (`welcomeBlockText`, `holdText`) implemented in `sales-engine`, so the welcome is still claimed exactly once and the hold is still sent only once.
- Inventory answers in any language: en/so/ar/zh use the deterministic grounded text; other languages get the SAME facts (count + up to 3 real cars) passed to the model with "answer in <language>, do not invent" - never the hold.
- 60-second reply queue: customer messages no longer get an instant reply. The webhook schedules `conversation_state.pending_ai_reply_at = NOW() + 60s` (a newer message resets it, durable across restarts) and sends nothing. `/api/cron/ai-replies` (secret-protected, run every minute - see `docs/AI_REPLY_CRON.md`; `/api/cron/automation` also drains it) picks due chats, re-checks the cancel rules (staff replied, HUMAN, paused, archived, nothing to answer) and lets the ONE reply engine produce a single reply, then clears the deadline. Staff replies, HUMAN/pause switches, archiving and the admin "AI Reply Now" all cancel or process the queue immediately; the inbox shows "AI reply in 42s" / "AI reply queued" with **Cancel AI reply** and **AI Reply Now**.
- Tests: `19-queue` (17 checks) and `20-language-dynamic` (13 checks) -> suite is 218 tests.

## Part 16 - AI / TAKE OVER / BOTH modes with turn-based blocking

- Modes: `conversations.mode` gained `both` (additive ENUM widening). `ai` = the AI answers new customer messages through the 60s queue (staff may also reply - human wins). `human` = TAKE OVER, the AI stays completely silent. `both` = AI available AND staff allowed to reply (human always wins). `paused` is kept for compatibility but moved into the chat "..." menu, not the header.
- Turn rule (the real safety): the engine may only send when the latest CUSTOMER message id is newer than the latest outbound (ai/human) id. A staff reply therefore silences the AI until the customer writes again. There is NO timer-based wake-up any more: the automation cron no longer runs `sweepDuePauses`, so 15 minutes / 2 hours passing changes nothing - the AI is re-armed ONLY by a new customer message (which schedules a fresh 60s queue entry).
- Return to AI / Both never answer the old turn (the old catch-up reply is removed); the AI waits for the next customer message. `AI Reply Now` remains the explicit manual override (force) that may answer the current unresolved turn.
- UI: ONE compact mode control in the header - `[ AI ] [ TAKE OVER ] [ BOTH ]` - plus conditional actions (AI/Both: AI Reply Now + Take Over; Take Over: Return to AI), a compact status line ("CUSTOMER WAITING" / "WAITING FOR CUSTOMER" + "AI REPLY IN 42s"), and Cancel AI reply only while a reply is pending. The yellow "Mode: ..." strip and the duplicate mode dropdown are gone; Pause lives in the "..." menu. Bulk actions: Take Over / Return to AI / Set Both.
- Tests: `21-modes` (20 checks) -> suite is 231 tests.

### Follow-up: staff silence applies only to the answered turn

A staff reply also set a 15-minute pause, which meant a customer message inside that window was still
blocked - the AI was not "eligible again" as required. Fixed: a staff pause (and the hold pause) now
silences ONLY the turn the human answered. The engine compares the newest customer message time with
`conversation_state.last_staff_at` (and the queue worker does the same), so:

- human replies -> the AI stays silent (turn rule: latest outbound is newer than the latest customer message);
- time passes -> still silent (no timer wake-up anywhere);
- the customer sends a NEW message -> the AI is eligible again immediately, even if the 15-minute pause has not expired.

Tests: `21-modes` grew to 23 checks (staff pause hides the answered turn, a newer customer message re-arms
the AI, and the worker applies the same rule). Suite is 234 tests.

## Part 17 - sales-agent answers + a live inbox (branch deepseek-dev)

- Problem 1 (inbox not live): the delta endpoint only returned the conversation list when its cursor
  changed, so previews/waiting/unread/mode/countdown could stay stale until a manual refresh. The
  inbox API now ALWAYS returns the capped list (300 rows) and the desk polls every 2.5s while the tab
  is visible and every 15s when hidden, with automatic retry/backoff and a LIVE / RECONNECTING /
  OFFLINE badge. Messages still merge by id (no duplicates), the staff draft is never touched by the
  poller, and scrolling only auto-follows when the reader is already near the bottom.
- Problem 2 (AI too passive): new pure module `ai-rules/vehicle-answer.ts` resolves the vehicle the
  customer means (referral -> conversation current car -> matched record) and answers "more info on
  this", "price?", "photos", "what else?" from the REAL record - stock, price, mileage, engine, fuel,
  transmission, steering, colour, location, status - skipping blank fields and never inventing values.
  It also ranks up to 3 real alternatives (same model -> same brand -> category -> close price,
  honouring a stated budget) from the AI Catalog (Available + ai_enabled), and when the vehicle truly
  cannot be resolved it asks ONE concise clarification instead of a vague hold. Other languages get the
  same facts handed to the model with "do not invent". "More info on this" no longer becomes needs_staff
  when the car can be resolved; the welcome is still appended AFTER the useful answer and still once.
- Queue diagnosis (Problem K): `conversation_state` gained `pending_attempts`,
  `pending_last_result`, `pending_last_attempt_at`. The worker records every attempt, retries a failed
  send up to 3 times (60s apart), then stops, flags the chat for staff with a visible reason - so a chat
  can never hang silently. The inbox drawer shows "AI queue: due <time> | last: <result> | attempts N".
- Tests: `22-sales-agent` (13 checks incl. details/alternatives/clarify/live-polling/queue diagnostics)
  -> suite is 246 tests.

## Part 18 - AI-first replies (3-5s debounce; cron is fallback only)

- `REPLY_DEBOUNCE_SECONDS = 4` is now the normal AI delay for both `ai` and `both` modes: the webhook
  writes the durable deadline (`pending_ai_reply_at = NOW() + 4s`) and then processes due replies right
  after the response via `after(...)` + `processDueAiReplies(5)` - normal replies no longer wait for the
  once-a-minute cron. A newer customer message pushes the deadline forward, so a quick burst ("hello",
  "Toyota", "under 8000") is merged into ONE reply about 4s after the LAST message.
- The cron (`/api/cron/ai-replies`, still `AUTOMATION_CRON_SECRET`) and `/api/cron/automation` remain as
  the fallback/recovery path for anything missed after a restart or a crash; `REPLY_DELAY_SECONDS = 60`
  is now only the failed-send retry delay. Nothing relies on an in-memory timer: the deadline is MySQL,
  and the engine lock + answered marker + single-reply rule make an immediate runner and the cron safe
  to overlap.
- Staff/TAKE OVER rules are unchanged: staff replying first cancels the pending reply, the AI stays
  silent for that turn, and a NEW customer message re-arms it; RETURN TO AI / BOTH never answer the old
  turn; `AI Reply Now` stays the explicit immediate override.
- UI: the long countdown is replaced by `AI replying in 4s` -> `AI sending...`, plus
  `AI reply failed - retrying` (and the cancel/give-up reasons) in the header and the drawer queue line.
- Tests: `23-ai-first` (12 checks) and updated queue/mode assertions -> suite is 257 tests.

## Part 19 - Add Vehicle is ONE page again (shared with Edit)

- The 5-step wizard (`AddVehicleClient.tsx`) is gone. `/admin/vehicles/new` now renders ONE reusable
  `admin/vehicles/_components/VehicleForm.tsx` (mode="create") with every section on the same page:
  Basic information (category, brand*, model*, year, trim, stock number with auto-generate, manufacturing
  date), Vehicle details (mileage, engine, fuel, transmission, steering, colour, body type, drivetrain),
  Pricing & location (selling price, location), Exact vehicle photos (multi-upload, thumbnails, set cover,
  reorder, remove, attached to the created vehicle id), Sales & visibility (status = public website,
  AI Catalog switch labelled as separate), description and an optional extra photo URL.
- One `Save Vehicle` action (sticky action bar, single submit path, `busyRef` double-click guard, friendly
  errors beside the fields, duplicate-stock box with `View existing vehicle` / `Use another stock number`,
  no SQL text ever). Success shows `Vehicle saved successfully` + Stock and offers View / Edit /
  `+ Add another vehicle` (which resets the form and photos) / Back to inventory.
- Edit Vehicle uses the SAME component (mode="edit", `Save changes`), so Add and Edit no longer diverge.
  Nothing else changed: check-stock, stock uniqueness/auto-generation, AI Catalog, status rules, exact-photo
  logic, photo storage, motorcycle support, the API and the public catalogue are untouched. No DB changes.
- Tests: `24-vehicle-form` (12 checks covering the 20 requested items) and the earlier vehicle assertions
  were repointed from the deleted wizard to the shared form -> suite is 269 tests.
- Hold + welcome language: the hold builder gained Chinese and the welcome block gained a Chinese variant, so a Somali/Arabic/Chinese customer gets the hold line, the website line and the group invitation in their own language (URLs untouched, welcome still exactly once).
- Inventory questions: added `ai-rules/inventory-intent.ts` (exists / list / brand / category / budget / filter) and wired it into the reply path BEFORE the model call. "Do you have cars?", "Gaari ma haysa?", "What cars do you have?", "Any Toyota?", "Do you have motorcycles?", "SUV?", "cars under $7000" are now answered from the AI Catalog rows (counts and cars come from the catalog, max 3 listed, nothing invented) instead of the "Let me confirm that for you." hold. A brand with no stock gets an honest no-match answer; a genuinely empty AI catalog gets the honest message + needs_staff; shipping/tracking/document questions still use the hold path. Short follow-ups like a bare "Toyota" are brand filters.
- Tests: `17-language` (18 checks) and `18-inventory` (16 checks). Suite is 191 tests.


## Part 20 - Round 22: inventory truth + complete sale flow (Dec 22)

See docs/ROUND22_INVENTORY_TRUTH_AND_FULL_SALE_FLOW_2026-12-22.md.

- Live audit after the 21 Dec deploy: 264 AI replies, 14 false denials, 15 bare holding lines.
- Pasted listing titles (Manufacturer/Engine/Price fields) were read as missing models and the Price field as a budget -> stripSpecFields fixes all of it.
- Spec words/plurals/typos no longer become missing model labels; prose messages are not mined for missing models.
- amount guard now accepts every live AI-catalog price + recent customer text (15 false holds were real catalogue prices); invented amounts are still held.
- model-only requests ("I want the 2018 MT_09") now resolve from the live catalog.
- RHD/cc/transmission/fuel constraints are parsed and enforced; empty results say so honestly.
- next-step tail after a shortlist is now "Would you like photos or details of one of these? Send me its stock number."
- pickup body-type matching uses description/pickup model names.
- complete sale playbook added (section 9) + work/supervisor QA watch-outs.
- Tests: 655 pass (74-audit-dec22... 6 new). tsc + build pass.


## Part 21 - Round 25: new two-vehicle ad + natural language (22 Dec)

See docs/ROUND25_NEW_AD_RECOGNITION_AND_NATURAL_SALES_LANGUAGE_2026-12-22.md.
- New FB ad ref 52572574187652: 2021 Kawasaki Ninja 400 $3,594 A559 + 2018 BMW X1 $11,606 A558 registered as active ai_ad_campaigns (ids 8,9).
- Shared multi-offer ad now returns ONLY its exact campaigns as candidates (was 8 unrelated vehicles); old five-car ad benefits too.
- strongName evidence stops the Changan Eado PLUS 'plus' false match and required category-aware photo follow-up.
- Never ask stock number: all shortlist/clarify/photo prompt wording now uses model + price; playbook updated; 4-language tails updated.
- Corrected affected leads via admin (931/932/933/934/942); owner had already handled 938/940/941.
- 685 tests pass.


## Sales Suite integration (Dec 22 evening)

- Sales Suite ZIP applied on top of 5628b44; branch integration then fast-forwarded to main.
- Three automated Hostinger deploys: eb0f67b -> 021208d -> d9d96e2 (final code). Final build 01a29dc8...; both worker ticks active.
- 704 automated tests pass; tsc/build pass Node 24.21.0 and 22.24.0; staging verified all 8 tabs, quotations, pipeline, ads spend, buyer panel, lab, role, cron ticks.
- Live supervision fixed two review defects: wrong-year reply passed (conversation 4) and French multi-vehicle reply falsely blocked (951). 951 delivered after correction via explicit AI Reply Now.
- Docs: SKYCARS_MASTER_HANDOVER.md, SKYCARS_PRODUCTION_STATUS.md, SKYCARS_DEPLOYMENT_LOG.md, SKYCARS_AGENT_ARCHITECTURE.md, SKYCARS_TEST_RESULTS.md, SKYCARS_KNOWN_ISSUES.md, SKYCARS_RECOVERY_GUIDE.md, SKYCARS_SALES_SUITE_INTEGRATION_COMPARISON.md.
