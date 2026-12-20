# Sky Cars — newest-first inbox, follow-up rules, WhatsApp auto-publication, Facebook cleanup, public AI branding removal & daily budget picks

Date: 2026-12-20 (round 5, Asia/Shanghai). Web code ends at e093fc5; follow-up docs commit after it. Production main is synced.

## Sorting / follow-up changes
- Conversations list now defaults to newest activity: `ORDER BY co.last_message_at DESC, co.id DESC` (was needs_reply/priority). Live API check after 10:19: top = 4 (10:19), 257 (09:48), 145 (08:34), 645 (08:13), 644 (08:01).
- Sales WhatsApp Inbox new-message list defaults newest and has Sort by: Newest first / Oldest first / High purchase priority.
- Follow-up desk now only shows candidates with >= 7 full days of inactivity (waiting_minutes >= 10080). Sorts: Longest waiting first (default), Most recent contact first, Oldest contact first, High purchase priority (serious first).
- Added persistent exclusion table `whatsapp_followup_exclusions` + `/api/admin/sales-inbox/exclusions` GET/POST; UI: “Remove from follow-up” on each candidate and “Excluded from follow-up” panel with Restore. Tested live exclude→restore on conversation 688 (work flow returned 200; count 1 → 0 after restore).
- Work Agent `scanFollowups` and `checkCandidate` skip excluded customers. Work policy now: auto_dispatch=true, auto_approve_high=true, supervisor_hold=false. Existing 7-day inactivity + approval + Meta-template gates still apply.
- LIMIT: automatic Work follow-up sending is still blocked externally because both Meta templates (skycars_followup_check, skycars_review_request) are PENDING and the sale inbox has zero recorded marketing opt-ins. The automation is enabled and will act when those legal/phone gates are satisfied. No bypass was implemented.

## WhatsApp automatic import → website → Facebook
- New `whatsapp-auto-publish.ts`: only authorized WhatsApp group or verified supplier source; complete USD source price; at least one verified import photo; associations confident; duplicate risk <0.8; extraction quality complete. Approves via reviewGroupImport with sellNow + automatic, attaches all photos to the vehicle, sets AI enabled, calls publishVehicleToFacebook (multi-photo).
- Triggered automatically from bridge ingest route after createGroupImport returns created listing; admin action `POST /api/admin/imports/group {action:auto_publish}` for pending items.
- Photo grouping fix after real-photo verification: the shop sends PHOTOS FIRST then the listing text. Rebuilt grouping: text-less photo bucket is claimed by the next listing text; new photos after a completed listing start a fresh bucket. Corrected all mis-attached imports; new imports 19–29 verified with their own photos.
- Auto-publish result: **9 WhatsApp imports approved + live on website + Facebook**: ids 19 Toyota RAV4, 20 Kawasaki Ninja 500, 21 Mazda CX-4, 22 Kia K3, 23 Honda Breeze, 24 Yamaha R6, 25 Honda Civic, 27 MG MG6 Pro, 29 Honda XR-V. Each website page returned 200. New Facebook posts: 9, with 4–6 photos each and exact_photo=true (e.g. R6 photoCount 4, Civic 5, MG 5, Breeze 5, XRV 5…).
- Remaining pending WhatsApp imports are correctly held: 28 R6 (risk .99, duplicate of approved 24), 26 BYD (risk .82), 31 XR-V (risk .83 no photo), 30 incomplete/ambiguous. They were not published. Total WhatsApp: 9 approved, 4 pending.
- No markup: all source_price == advertised price in these records (RAV4 8438, Ninja 5313, CX-4 11719, K3 3438, Breeze 14500, R6 4188, Civic 7031, MG 8250, XR-V 8281).

## Sales context fix from a new live XR-V message
- New 10:18 XR-V 2020 message again produced “22 Honda vehicles” because `narrowToNamedModel` included legacy record 20177 (brand/model “Honda NM4-2 2015”) — its model part became numeric “2015”, which matched the compact text.
- `narrowToNamedModel` now rejects all-numeric model parts. Production AI dry-run after deploy returns the specific **2 Honda XR-V** options ($8,281 stock SKY-MXVP1292-5D6U; $8,615 stock 828) instead of 22 Hondas. Regression test mirrors production brand pollution.

## Facebook: links removed, WhatsApp CTA limitation
- Removed every URL from our recent Facebook Page posts via Graph message edits: 10 posts (all 9 auto-published 10:17–10:19 posts + the 08:11 GTR1400 post). Read-back: 0 recent posts still contain https://.
- Future captions (`organicFacebookCaption`) no longer include the website URL or wa.me link (nor “View full details and photos:” / “WhatsApp us:” lines); they keep intro, structured specs, price, #SkyCars.
- Native WhatsApp CTA on organic photo posts: Graph read-back proves existing Facebook-composer posts have `call_to_action:{type:"WHATSAPP_MESSAGE",value:{link:"https://api.whatsapp.com/send"},origins:"COMPOSER"}`. Our posts had null. We tried POST /{post-id} with call_to_action: API returned success but read-back remained null. Then tried cta_type=WHATSAPP_MESSAGE & cta_link=https://api.whatsapp.com/send: with cta_type alone API returned 400 (allowed field list excludes CTA fields); with message included API said success but CTA still null. Meta developer community thread confirms organic photo/carousel WhatsApp CTA is unavailable via public Graph API and can only be set from Facebook composer. LIMIT: button must be added manually in Facebook composer, or via a supported third-party integration; we cannot programmatically attach it while preserving the photo album.
- Facebook page/post inspection endpoint `/api/admin/facebook-inspect` added (GET page/posts; POST admin edit) — token sent via Authorization header, not URL.

## Public website: AI branding removed
- `WebsiteChat.tsx`: header now “We usually reply in a few minutes” (was “Sales AI · replies saved in your customer history”); robot icon → speech icon; message sender badge “Sky Cars team” for all replies (no “Sales AI”); busy state “Sky Cars team / Typing…”.
- `WhySkyCars.tsx`: removed “with AI help for quick questions”. Privacy wording changed from “AI assistant” to “our team”. Grep of public components/app found no remaining public AI branding.
- Live homepage fetched after deploy: no Sales AI/bot wording.

## Daily Under $5,000 picks (Work Agent managed)
- New `home_budget_picks` table (pick_date PK, car_ids JSON, moto_ids JSON, selected_by=work-agent-daily-picker) + `pickDailyBudget` in `src/lib/home-budget-picks.ts`.
- Exactly 2 available cars + 2 available motorcycles under $5,000, real card/photo required; daily per Asia/Shanghai date; prefers not to repeat yesterday’s picks (hash rotation by date+id); record stored/kept per day.
- Live homepage after deploy shows: **2020 Haval H6 $4,844, 2014 Buick Regal $3,750 (cars)** + **2009 Suzuki GSX-R600 $3,875, 2020 Suzuki GSX250 $1,942 (motorcycles)**. Balance changed from old 4-motorcycle list.

## Tests / deployment
- check-ai 622 pass; TypeScript pass; production build pass.
- Relevant deployment commits: 325f8d4 (sorting/exclusion/auto-publish) → 30151c7 (media count), 401df37 (numeric model fix), c43d692/ee95de8 (FB inspect), 2788b73/9107e35 (FB update action), 235a613 (no-link captions), e093fc5 (public copy/budget picks).
- State at close: readiness 15 ok/1 warn/1 fail unchanged; bridge online; WhatsApp group imports 9 approved, 4 pending. Work policy auto_dispatch/auto_approve_high enabled.

## Outstanding limitations
- Native WhatsApp CTA must be manual in Facebook composer (Graph API limitation).
- Meta follow-up/review templates remain PENDING and recorded marketing opt-in count is 0, so Work Agent automatic follow-up dispatch is enabled but cannot send to anyone yet; gate respects consent and template rules.
- Four WhatsApp imports remain pending due to duplicate/quality gates; not published.
- No bulk modification of existing prices or other existing records.
