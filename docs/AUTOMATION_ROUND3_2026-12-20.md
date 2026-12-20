# Sky Cars — WhatsApp live connection, no-markup, advertisement intelligence and admin verification

Date: 2026-12-20 (round 3, Asia/Shanghai). Production web code: 4a7377b (this docs commit follows it).

## Deployment and verification

- Code commits: 2cc57e7 (no markup, ad intelligence, multi-photo Facebook, member reporting), dcfadf7 (WhatsApp Groups dashboard), 98c8233 (ad-save/member-role/last-sync fixes), 4a7377b (Telegram unauthorized-update retry fix).
- `npx tsc --noEmit` pass; `npm run build` pass; check-ai 611 / 611 pass.
- After the last web deploy the admin pages were physically re-opened in Chrome: main dashboard, WhatsApp Groups (204 participants after member_role migration), Campaigns (manual-ads notice, target country), Group Reader (last successful sync now shown), Inventory Review.

## 1. Connected WhatsApp services

- The bridge QR pairing page (http://127.0.0.1:3199 with the private token) was physically opened in Chrome and the owner scanned it. Login was accepted at 16:36 local; heartbeat state: **online**.
- Account: 8615778025441@c.us. Visible WhatsApp groups: **4**. Authorized import group: **Sky Cars motorcycles**, id 120363429404519527@g.us (1 enabled).
- After pairing, whatsapp-web.js 1.34.7 threw an opaque `r: r` error from getChats()/getChat() (WhatsApp Web renamed message-key `_serialized` to `$1`). I upgraded the bridge to whatsapp-web.js **1.34.8**, which contains the upstream fix, restarted it, and the saved session reconnected without another QR scan. Exact group discovery then succeeded and the authorized group was pinned.
- Bridge version 36, read-only; heartbeat at 17:12:18, state online. Last successful synchronization: 17:09:32 (the `lastSuccessfulSync=null` bug was fixed).
- Admin: new **WhatsApp Groups** page (Communications navigation) — /admin/whatsapp-groups. Group Reader remains /admin/group-reader.

## 2. Individual supplier status

- Dr Mohamud Bashir, +8618587586441: enabled=1, verification_status=verified. In the live group snapshot he is superadmin and matches customer #4 (161 of 204 participants match Sky Cars customers).
- Supplier chat support exists via whatsapp_supplier_sources and is handled separately from group allow-listing. The group member list now also proves the number belongs to the authorized group.
- Controlled test through the real bridge ingest endpoint (x-sky-secret, supplier chat 8618587586441@c.us): "2024 Toyota Land Cruiser Prado, 22,000 km, 2.7L petrol, automatic, white, price $41,500 USD". Result: import 12 / vehicle 112761, pending review, association ambiguous (0 photos), extracted brand Toyota, model Land Cruiser Prado, year 2024, mileage 22,000, engine 2.7L petrol, fuel petrol, automatic, color white, source_price 41500 USD, advertised_price 41500 USD. Public /vehicles/112761 returned 404 (not published).
- Unauthorized contact 999999999999@c.us → HTTP 403 "Source is not authorized". An unrelated supplier chat ("Hello, how are you today? ...") → HTTP 200 `{created:false, listing:false, logged:true}` — logged but NOT classified/created as a listing.
- Cleanup: import 12 was rejected and QA vehicles 112761/112260 were deleted (previous QA import 11 had already been rejected). These were our controlled test records only.

## 3. Authorized group synchronization status

- WhatsApp Groups page shows 204 verified participants: superadmin 1, admin 5, member 198. **161** participants matched to existing customers. 43 have no confirmed customer record (shown as no confirmed record, never as "not a member").
- WhatsApp did not return participant display names for these objects (display_name null) — the page honestly says names shown come from customer matches; phone numbers come from verified participant IDs.
- Group name/id/import-enabled state, last membership verification (17:04:33), last successful sync, membership changes (first verified snapshot: 204 added events), and search by name/number all appear. Search "Mohamud" returned 3 participant rows.
- Membership reporting: new `whatsapp_group_members` and `whatsapp_group_membership_events` tables; the bridge reports participants immediately after ready and every 15 minutes (verified second report at 17:04:33). Admin page is /admin/whatsapp-groups (new). The old Group Chat & Members page remains reachable for legacy message display but does not show this new snapshot.
- The authorized group is enabled independently; each supplier source has its own enabled flag in AI Automation (Dr Mohamud is enabled). Detail: group controls on Group Reader; supplier controls on AI Automation.

## 4. Telegram import status

- Connection state connected. Authorized group -1004401473313. Bot @Skyshcarsbot. Webhook belongs to skyshcars.com and matches expected.
- We fixed an endless retry: an unauthorized private chat produced 403 and Telegram kept it pending ("Wrong response from the webhook: 403 Forbidden", pending 1). The webhook now acknowledges-and-ignores unauthorized sources without storing anything (still never enters import/extraction/agents). Deleted the pending update, re-registered the webhook → pending 0, last_error null.
- Stats: total 11 imports (includes rejected historical QA), pending review 5, approved 1, rejected 5, last Telegram success 17:11:46. No genuine new Telegram vehicle listing arrived; the earlier controlled Telegram text test remains the extraction evidence.

## 5. Website automatic publication status

- Existing guarded path: complete new listing + exact photos + confidence + duplicate risk gate → reviewGroupImport approve → vehicle available → optional Facebook. Unchanged in structure. The previously blocked Telegram gate now uses the supplier-stated USD price directly (no markup) and remains review-first where photos/association/duplicate-risk gate fails.
- The controlled supplier import stayed pending (no photos), public 404. The previously live-tested Facebook publication from round 2 remains intact. No bulk price changes were made.

## 6. Confirmed no-markup behavior

- `telegramSellingPrice` now returns the source price unchanged; it ignores any legacy markup arguments. `maybeAutoPublishTelegram` no longer passes settings.markup_usd/markup_percent. If price/currency is missing or not USD, it stays in review with a clear reason. The Telegram admin UI no longer offers markup inputs; AI Automation says "no automatic markup".
- Controlled supplier import: source_price 41500 → advertised 41500 USD (same), no +1000 or percentage. Example previously: 4500 with old markup args now also returns 4500 (test).
- Existing published prices untouched. Vehicle editing (including "Final Vehicle Price (USD)") remains the manual price control; I opened the edit dialog and cancelled without saving.
- Price used by website listing, Facebook caption and Sales AI is the same single vehicles.price_usd field. On a pending import price_usd is null even though source_price is 41,500; it is not public until approved.

## 7. Facebook organic publication status

- Organic posting is separate and unchanged in ownership. The caption now is structured: intro paragraph, specs block (year, mileage, engine, fuel, transmission, steering, colour, category, location, stock), clearly displayed USD price, vehicle website link, clickable WhatsApp link using the verified public sales number 8615778025441 (confirmed on skyshcars.com homepage), hashtag.
- Multi-photo flow: exactSocialPhotos() selects up to 5 approved exact photos (cover first, deduplicated). Publication requires **at least 3**; it uploads them published:false, then creates one feed post with attached_media. This is the max-5 / minimum-3 requirement; single-photo legacy posted items are unaffected. Native Messenger/WhatsApp button via organic feed is not available through the current Graph API method; a clickable wa.me link is included.
- Facebook preflight remains connected, publicationReady, missingScopes []. The existing live post from round 2 remains.

## 8. Manual advertising controls

- No paid-ad management code exists: static scan found no ads_management/ad budget/adset/create-ad calls. No AI agent can create, activate, pause or change budget/targeting; no money can be spent. There is no ad-account integration configured. Meta campaign reads (where supported) were not attempted because no authorized ads_read ad-account connection exists.
- Today’s Advertisements page now states in the UI: "Paid advertising is manual only." Its records are context only. Organic publication remains on its own Social Publishing page.
- Existing advertisement rows were stale: id 1 (Nov 11–13) was stored active after expiry → changed to ended. Our QA row id 2 (Kawasaki post, target Kenya) was created active for the test then changed to ended. Both now ended. No paid campaign was created or modified.

## 9. AI advertisement intelligence

- Added target_country to ai_ad_campaigns plus a Target country input and display in the admin. Fixed the insert mapping discovered in UI testing: column/value count mismatch (400) when adding target_country; now matches 11 columns/11 values.
- `snapshot()` now returns advertisements: recentActiveAdContext(20), so Sales AI, Work Agent and Supervisor all receive the same active-ad records (vehicle stock, price, brand/model/year, fb ref, dates, country, priority, notes, instructions). Sales AI prompt also receives recentActiveAdContext(8) with wording that confirmed ad referral/customer request takes priority and verified availability/price controls.
- Live proof: while QA ad id 2 was active (Kawasaki GTR1400, stock SC234350, facebook_ref 1288907587634252_122130425733429569, target Kenya, priority 90), `/api/admin/ai-agents` facts.advertisements contained exactly that record. After ending it, count returned 0.
- Referral matching remains: exact vehicle URL → social publish log external_id → active campaign facebook_ref → conversation inventory → strict text/category matcher;  existing ads context gives Sales the vehicle without re-asking. Unavailable advertised vehicle is never treated as available (existing availability guidance/price checks retained).

## 10. All three AI agents operation

- Enabled after tests: sales:1, supervisor:1, work:1. latest dashboard: guidance list 30, runs show successes; automatic supervision counts: work_ai_count 5, supervisor_ai_count 4, caps 12/6; last work 16:33:06, supervisor 16:33:09; pending processed 2; 1 earlier work run failed and remains recorded (no fabricated success).
- Enable/disable: sales toggle off→0→on→1 worked; work off→0→on→1 worked; supervisor off initially 400 "Turn Work Agent off first; Supervisor is the highest AI authority" (intentional guard). With work off, supervisor off→0, then supervisor on→1, work on→1 succeeded. Final all enabled.
- Human takeover: in WhatsApp Messages, filtered to afredrick conversation id 710, clicked TAKE OVER → UI showed HUMAN and API mode=human; clicked AI → API mode=ai restored. No message sent.
- Command/supervision history: agent-control guidance exists (30 in dashboard list); existing verified commands and Work/Supervisor review history remain. Sales context now includes active ads and prior guidance; Work reviews Sales activity via existing shared snapshot; Supervisor can issue tasks to Work (execution_mode task) and guidance to Sales (existing functions).
- Newly imported inventory visibility: after approve, vehicle ai_enabled/website status is the same catalog source the Sales AI reads; no retraining step is added. Our QA imports stayed pending and were rejected, so not sold.

## 11. Actual admin dashboard tests (Chrome, admin session)

- Main Control Center /admin (visited with ?audit=1 because Chrome autocomplete otherwise rewrites /admin to /admin/whatsapp): loaded.
- Vehicles: loaded 495 total, 251 available, 233 sold, 6 pending, 5 hidden; opened Edit dialog on first row (full form: category, brand/model, year, stock, mileage, engine, fuel, transmission, price field, photos, status, description, JSON specs, Save/Save Draft/Publish/Cancel) and cancelled without saving.
- Add Vehicle page loaded; Vehicle Photos /admin/media loaded; Inventory Review /admin/imports loaded ("12 Supplier posts").
- Customers loaded; Customer History loaded — searched "Mohamud" → 3 results including Dr Mohamud Bashir with 166 messages; filtered state visible.
- WhatsApp Messages loaded; search afredrick → 64 waiting → 1 result; TAKE OVER/AI tested (above). WhatsApp Groups loaded; search Mohamud → 3 participant rows (role superadmin etc).
- Telegram page loaded; Social Publishing loaded; Campaigns/Today’s Advertisements loaded with new Target country field and manual-only notice; AI Automation loaded; Integrations loaded (readiness 15 ok / 1 warn / 1 fail after bridge); Group Reader loaded ONLINE, 4 visible groups, last success 16:59:33, authorized group enabled.
- Sales AI, Work Agent AI, Supervisor AI, Human Agent pages loaded; AI Training & Commands loaded; Partner directory /admin/partners loaded with add-verified-partner form.
- No page returned 404/500 or a visible application error after deployment. (/admin?audit=1 main dashboard loaded 2,130-char DOM — the dashboard is compact but present.)

## 12. Problems fixed this round

1. whatsapp-web.js getChats opaque `r: r` → upgraded to 1.34.8 ($1 key fix).
2. Automatic markup removed from Telegram pricing; uncertain currency stays review.
3. WhatsApp group member reporting + new admin page + member-customer matching.
4. MySQL reserved word role in new member schema → member_role + migration; tests passed.
5. Group reader lastSuccessfulSync null due to nonexistent created_at → COALESCE(finished_at,started_at).
6. Ad campaign target_country insert/column count mismatch → fixed; test added.
7. Telegram repeated 403 pending update → ack-ignore unauthorized chats + pending cleared + webhook re-registered (pending 0).
8. Organic Facebook single photo → 3–5 exact photos + structured caption + verified WhatsApp link; tests added.
9. Ad context only visible to dashboard → now shared agent snapshot + Sales AI prompt.
10. Stale expired ads marked active → ended (data cleanup).

## 13. Remaining limitations

- Meta App Secret was NOT rotated, per your instruction. The previous exposure remains an outstanding security issue. Preserve current working config. Do not print/copy it.
- WhatsApp member display names are not returned by the linked WhatsApp participant objects; only phone + customer matches give names. 161/204 matched.
- No authorized Meta ad-account / ads_read connection exists, so no live campaign metrics were read. Today’s Advertisements relies on manually entered references (fb post id); no spend management was added.
- The legacy Group Chat & Members page (global old message log) has no messages from the new bridge; the new WhatsApp Groups page is the live membership source. Retained nav link for backwards reachability.
- Readiness: 15 ok, 1 warn (66 old waiting chats), 1 fail (old AI reply error 22 days ago). These are historical, not new failures.
- No genuine new Telegram listing arrived; our controlled tests cover the rules. The 3-photo minimum is deliberate and will block a vehicle with fewer approved exact photos.

## Production URLs
- Admin: https://skyshcars.com/admin
- WhatsApp Groups: https://skyshcars.com/admin/whatsapp-groups
- AI Automation: https://skyshcars.com/admin/ai-automation
- Campaigns: https://skyshcars.com/admin/campaigns
- Integrations: https://skyshcars.com/admin/integrations
