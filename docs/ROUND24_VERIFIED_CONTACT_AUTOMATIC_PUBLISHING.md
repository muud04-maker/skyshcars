# Round 24 — Verified Contacts and automatic supplier publishing

Date: 2026-12-21 (UTC) · Production: https://skyshcars.com · Admin: /admin/verified-contacts

## 1. Outcome

Verified Contacts is live in the Sky Cars admin. It authorizes an existing WhatsApp contact by the authenticated WhatsApp phone number (never by display name, a forwarded contact card, or message text). Authorized supplier messages enter a durable server-side batching/extraction pipeline that reuses the existing WhatsApp group import, Work Agent extraction, vehicle matching, website publication and organic Facebook Page publisher.

The real end-to-end path was verified with production data:

- **Dr Mohamud Bashir, +8618587586441** — the previously owner-verified contact — sent a real Nissan Sylphy advertisement at 12:25:53–12:25:58 UTC. After a batching bug found in that event was fixed, all 7 photos and the description were merged into one import. It automatically became **import 65 → vehicle 116764 → stock A549**, price **$5,313**, status **available**.
  - Website: https://skyshcars.com/vehicles/116764 (HTTP 200, Nissan Sylphy and $5,313 present).
  - Facebook organic post: https://www.facebook.com/122130425805429569/posts/122130678999429569 (Graph API confirms the post: id 1288907587634252_122130678999429569; 5 exact photos).
- **Round 24 QA Verified Supplier, +15550002424** — a clearly labelled test record — sent the approved 2024 Toyota RAV4 2.5L Automatic test advertisement (24,000 km, red, $27,500; three phone-converted demo photos) **after the Windows Group Reader had been stopped**.
  - Automatically became **import 66 → vehicle 116765 → stock A550**, price **$27,500**, status **available**.
  - Website: https://skyshcars.com/vehicles/116765 (HTTP 200).
  - Facebook post: https://www.facebook.com/122130425805429569/posts/122130680283429569 (id 1288907587634252_122130680283429569; 3 exact photos).
  - This run proves the Cloud API path was independent of the Windows computer.

The Windows WhatsApp Group Reader and its watchdog were stopped. Its Startup VBS is renamed SkyCarsGroupReaderWatchdog.vbs.disabled; the bridge files remain in the repository and are not deleted. The legacy Dr Mohamud supplier source in the old bridge configuration was disabled so a future manual reader restart cannot double-process him; the old reader still has its authorized group source. Website group-reader health is offline (last heartbeat 12:35:46 UTC).

## 2. What was added / changed

| File | Change |
|---|---|
| src/lib/verified-contacts.ts (new) | Verified Contacts schema/migration, phone normalizer, admin save/revoke/remove logic, 20-second quiet-window message batching, media download/audit storage, supplier auto-publish, dashboard stats/activity, background worker and retries. |
| src/app/api/admin/verified-contacts/route.ts (new) | Admin GET dashboard/candidates and POST actions: save_contact, mark_from_conversation, set_active, revoke, remove, retry_job, process_now, retry_facebook; DELETE. |
| src/app/admin/verified-contacts/page.tsx + VerifiedContactsClient.tsx (new) | Verified Contacts screen: candidate search, add/edit form, all required fields, permissions/category checkboxes, statistics, activity, messages, imports, pause/revoke/remove and retry controls. |
| src/app/admin/_components/AdminShell.tsx | Verified Contacts link added under Communications. |
| src/app/admin/_components/ConversationDesk.tsx | **Mark as Verified Contact** and **Open Verified Contacts** inside the WhatsApp conversation quick menu. It calls the admin API for the active conversation id. |
| src/app/api/whatsapp/webhook/route.ts | After the existing verified-signature webhook and inbound message store, a phone match to an active verified contact is routed to supplier intake and returns before Sales AI scheduling. Ordinary senders keep the original path. |
| src/app/api/cron/automation/route.ts | Adds processDueVerifiedContactBatches(5) to the existing every-minute Hostinger automation cron. After-webhook acceleration is optional; MySQL due_at is the source of truth. |
| tsconfig.check.json + scripts/check-ai/30-verified-contacts.test.cjs | 15 new regression tests in the existing check-ai suite. |

## 3. Database changes

Pre-change backup: ~/skycars_recovery/round24_verified_contacts_before.sql (imports, media, ledger, legacy supplier sources, social publication tables).

New tables (created by ensureVerifiedContactsSchema()):

- **whatsapp_verified_contacts** — id, phone (unique), contact_name, supplier_name, conversation_id, customer_id, authorization_status (pending/verified/revoked), authorized_at/by, active, auto_website, auto_facebook, review_mode (manual/automatic), category_permissions JSON, pricing_rule, notes, last_message_at, updated_by, created_at/updated_at.
- **whatsapp_verified_messages** — contact_id, conversation_id, message_db_id, whatsapp_message_id (unique), message_type, raw caption text only, media_id, media_mime_type, stored_media_url, batch_id, state, import_item_id, error, raw_payload, received_at.
- **whatsapp_verified_batches** — contact_id, state (open/processing/completed/ignored/failed), due_at, attempts, last_error, import_item_id, auto_result JSON.

Added column: inventory_import_items.verified_contact_id BIGINT NULL + index. It links a normal whatsapp_group import to the verified contact that caused it.

Existing table/flag effects:

- The old owner-verified Dr Mohamud record in whatsapp_supplier_sources (verified_at 2026-12-20 08:05:59, verified_by muud04@gmail.com) was migrated once into Verified Contacts. This preserves an evidence-based prior verification; no other contact was authorized by name. All 250 recent WhatsApp conversation candidates remain visible to the owner for explicit selection.
- Dr Mohamud's per-contact auto_facebook was enabled via the new admin API before the Nissan publication, because the feature requires permission to auto-post to Facebook.
- The legacy whatsapp_supplier_sources row was then disabled (enabled=0), while the reader bridge and its group source remain untouched and stopped.
- Round 24 QA test records: Verified Contact id 2 (+15550002424) and vehicle 116765 / stock A550 are left as proof. They are labelled "Round 24 QA". Remove the QA contact from the dashboard when you no longer need it. The QA ad and its 3 photos are real public publications.

## 4. How the pipeline works

1. **Authenticity & identity**: existing x-hub-signature-256 validation is unchanged. The branch uses the verified webhook's m.from phone. getVerifiedContactByPhone(from) is a normalised digits-only MySQL match. Display names, messages, forwarded contact cards and payload profile names are never used for authorization. Ordinary customer messages keep the exact pre-existing path (inbound → scheduleAiReply → cron).
2. **Authorized contact**: inbound() still stores the conversation message for audit. recordVerifiedContactInbound() records the raw message, then assigns it to an open batch. If the contact is paused/inactive/revoked, the message is logged as ignored and no batch is created. A Verified Contact message never reaches the Sales AI reply queue.
3. **Batching (quiet window)**: each message moves due_at 20 seconds forward. Seven photos followed by one caption, a caption followed by later photos, and multi-message descriptions stay in one open batch. The batch never includes a message from another conversation/contact. A later new listing-start text starts a new batch. Final delivery still passes through the old duplicate/identity gate.
4. **Extraction**: processDueVerifiedContactBatches() (every-minute Hostinger cron /api/cron/automation, plus after() accelerator) claims a batch atomically. It downloads Cloud API media using downloadWhatsAppMedia, stores a permanent private-audit blob (/media/grp-vc-...), joins the text, and calls the existing createGroupImport() → extractSupplierVehicles() Work Agent path. Sent photos/caption/price are saved in inventory_import_items and inventory_import_media.
5. **Publication**: autoPublishVerifiedContactImport() requires the contact still be verified+active and review_mode automatic, auto_website on, the extracted category in the contact's category permissions, and then uses the existing decideTelegramAutoPublish safety gate (requires make, model, year, USD selling price, original photo, confidence, association, and duplicate risk below 80%). Nothing is invented to fill missing fields. The rule "Use the supplier-extracted USD price exactly; no automatic markup." is stored as the pricing_rule and no markup is added. The existing reviewGroupImport(... approve ... sellNow:true automatic:true) changes the same vehicle to available; approved original photos are attached. Uncertain/incomplete records stay pending for manual review in Inventory Review.
6. **Facebook**: only when the vehicle is successfully approved and auto_facebook is on, reviewGroupImport calls the existing publishVehicleToFacebook() organic publisher. It posts at most one post per vehicle through the existing social_publications claim and exact photo gate (>=3 photos). No paid advertising is started. If Facebook fails, the website publication is preserved; retry_facebook calls the same existing publisher for the already approved vehicle without creating a new import/vehicle. social_publish_log may contain two sent rows for one post after concurrent attempts, but external_id is identical and social_publications shows attempt_count 1; the dashboard counts distinct external post ids.
7. **Retries**: failed batches retry automatically up to 3 attempts with backoff. The admin UI lists failed batches per contact with "Retry failed job". "Retry Facebook" appears on an import whose latest log is failed.
8. **Idempotency**: messages.external_message_id is unique, whatsapp_verified_messages.whatsapp_message_id is unique, source_message_id for imports is vc:<first WhatsApp message id>, inventory_message_ledger prevents double processing, createGroupImport's own source_message_id duplicate protection applies, image fingerprints + vehicle matching retain duplicate-vehicle/photo detection, and social publication locks prevent duplicate Facebook posts. A signed repeat of the Nissan message produced no new message/import.
9. **Dashboard**: shows connection/authorization status, authorized date/by, active/paused, auto website/Facebook permissions, review mode, categories, pricing rule, notes and per-contact counts: total vehicle messages, successfully imported vehicles, website posts, Facebook posts, duplicate advertisements, pending review, failed processing jobs. Controls: add/edit, pause/enable supplier, enable/disable automatic website/Facebook, view received messages, view imported vehicles, review pending vehicles link, retry failed jobs, retry failed Facebook, remove publishing authorization, remove record.

## 5. Tests and actual evidence

- npm run check:ai → **672 tests, 672 pass, 0 fail** (657 previous + 15 new Round24 tests).
- npx tsc --noEmit → exit 0.
- npm run build → exit 0 (includes /admin/verified-contacts and /api/admin/verified-contacts routes).
- Browser: signed-in Chrome loaded https://skyshcars.com/admin/verified-contacts; page rendered the stats, Dr Mohamud record, all fields and controls from the live production API.
- Webhook signature: production signature mode is secure; test payloads were signed with the production app secret and accepted 200 EVENT_RECEIVED. Invalid/unauthenticated requests remain rejected by the unchanged guard.
- After deployment an ordinary customer conversation (#909, "Hy" at 12:26:54 UTC) still received the normal Sales AI reply at 12:27:59 UTC. 3 AI outbound messages were recorded after 12:22 UTC. Sales AI queue is independent from Verified Contacts.

| # | Required test | Result |
|---|---|---|
| 1 | Ordinary customer receives normal Sales AI reply | PASS — live conversation #909 pair above after deployment. |
| 2 | Authorized Verified Contact sends a vehicle advertisement | PASS — Dr Mohamud's 7-photo Nissan Sylphy caption; after fixing the split-photo bug it became import 65. |
| 3 | Work Agent identifies the vehicle | PASS — import 65: Nissan Sylphy, 2016, 1.6L, automatic, 70,000 km, A549, $5,313. |
| 4 | Photos and captions correctly associated | PASS after fix — 7 messages (7 photos + caption) in batch 2 → import 65 has 7 media; all 7 vehicle_media approved; Facebook used 5 exact photos. |
| 5 | Vehicle published on website | PASS — /vehicles/116764 HTTP 200 and present in /vehicles; A549 available. |
| 6 | Vehicle published on Facebook | PASS — Graph-verified post 1288907587634252_122130678999429569, permalink above. |
| 7 | Repeated messages do not create duplicates | PASS — re-posted the same signed wamid; stats stayed total_messages=9, total_imports=1, approved=1; no new import/batch. |
| 8 | Unauthorized contact cannot trigger automatic publishing | Verified by regression checks (phone-only lookup + authorization gate). No real unauthorized outbound test was sent in production. |
| 9 | Incomplete advertisement goes to manual review | Verified while diagnosing: photo-only/text-only split attempts stayed pending with explicit auto gate reasons (missing make/model/year/price/photo/association). Regression test asserts the eligible=false path. |
| 10 | Failed Facebook post retried without another website vehicle | Code path and regression assertion verified: retry_facebook only loads the approved vehicle and calls publishVehicleToFacebook. No deliberate live failure was injected. |
| 11 | Disabling a Verified Contact immediately prevents new publications | PASS live — set QA contact active=false, sent signed next message; total_messages +1 / ignored_messages=1 / total_imports unchanged; no batch was created. Re-enabled the QA contact afterwards. |
| 12 | Works with Windows Group Reader stopped | PASS — reader/watchdog stopped and Startup VBS disabled; a new QA 4-message ad at 12:38:39 UTC became import 66 → 116765 (A550) → website 200 → Facebook post 1288907587634252_122130680283429569. Reader health is offline. |

### Incident found during testing and repaired

The first live Nissan delivery was split because the initial code stored the webhook placeholder "PHOTO Image received." into text_body for captionless images, so the textless-album matcher did not see them as an album. That produced 8 pending imports (ids 53–60, vehicles 116752–116759). Fixes: text_body is now NULL for captionless photos; grouping lets photos arriving after a caption join the same open batch; dashboard failed-job count and distinct Facebook post count were corrected. The invalid split rows were removed after verification and the 7 photos + caption were re-assembled into batch 2, reprocessed and auto-published. The final successful Nissan import is 65. Actual failed-job count after repair: 0. No other user data was deleted.

Commits: 74d78a5 (first implementation), 3115890 (placeholder/photo batching fix), bcd8741 (failed-job count), f72d6a3 (photos after caption stay in batch), c1ee260 (distinct Facebook post count). This report is committed separately.

## 6. How to use

1. Open https://skyshcars.com/admin/verified-contacts.
2. Search WhatsApp contacts by name/number, or open an existing WhatsApp conversation → quick menu → Mark as Verified Contact. A record is created with manual review and automatic posting off.
3. Edit: set supplier name, authorization status, review mode (automatic when reliable), category permissions, website and Facebook permissions, pricing rule, internal notes.
4. To allow automatic processing set Active=on, Authorization=verified, Review mode=automatic, Automatic website posting=on (and Auto Facebook if wanted). Turn on must be explicit per contact. A category not in its list goes to manual review.
5. Incomplete or low-confidence vehicles remain in Inventory Review. Use View received messages / View imported vehicles / Review pending vehicles. Retry failed jobs and Retry Facebook only act on the specific failed stage.
6. Pause supplier immediately blocks new messages from creating batches. Remove publishing authorization sets inactive and turns both automatic permissions off but keeps history. Remove deletes the record only.
7. Price: use the approved policy text in the record. No automatic markup is added.

## 7. Limitations / notes

- The legacy Windows Group Reader was stopped, not removed. It is not needed for Verified Contacts and should stay stopped. Before ever restarting it, note that its reader process also consumed group messages; the legacy Dr Mohamud supplier source was disabled to avoid duplicate processing, while its group source remains configured.
- Video messages are accepted, stored for audit and their captions are processed; no video-frame extraction is implemented, so a video without a qualifying photo stays for manual review. Same for captions-only/no-photo ads.
- Batching is a 20-second quiet-window heuristic. Very slow ads may split into multiple pending imports; the manual review flow remains the safety net and duplicate detection still applies.
- The automatic branch honours the per-contact auto_facebook permission and the existing organic Page publisher; it does not use paid ads. The legacy global facebook_auto flag was left untouched (it was false) and is not consulted for this new per-contact permission.
- The admin Review pending vehicles link opens the existing Inventory Review page; it is not filtered to a single contact.
- Live unauthorized-contact and forced-Facebook-failure scenarios were covered by regression/source checks, not by deliberate production outbound/failure injection. Live disable and duplicate delivery were exercised.
- The QA test record (contact id 2, phone +15550002424) and its RAV4 (A550/116765) remain visible for inspection. Remove the QA contact when done; the real Nissan (A549/116764) is attached to Dr Mohamud and stays published.
- Backup before changes: ~/skycars_recovery/round24_verified_contacts_before.sql. Rollback: git revert the commits above, disable the new route/page, and restore the relevant tables from backup; do not delete production social posts if rollback is not desired.
