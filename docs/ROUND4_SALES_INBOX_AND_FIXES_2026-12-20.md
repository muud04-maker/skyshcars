# Sky Cars — Sales WhatsApp Inbox, follow-up send, and Sales context/supervision fixes

Date: 2026-12-20 (round 4, Asia/Shanghai). Production web code: **46910c6**. (Round-4 base: ee2a456; previous: 5d487dc.)

## What was added

### Sales WhatsApp Inbox — /admin/sales-inbox
- New Communications nav item **Sales WhatsApp Inbox**. Live data is the same Hostinger MySQL inbox (`/api/admin/conversations/inbox`) and the same reply path as Inbox / Sales Assistant — not a parallel message store.
- **New messages** tab: counts Active last 24h, Waiting for a reply, AI/BOTH conversations, Needs staff; search; table with customer, phone, country, detected language, mode, waiting time, last message, Open chat, Follow up. On load it showed 64 waiting, 10 active in 24h, 232 AI/BOTH, 27 needs staff.
- **WhatsApp follow-up desk** tab: waiting/follow-up candidate list sorted by priority; selecting a customer shows full customer context from the real record: phone, country, language (en/fr/...), mode, priority, saved slots (budget, destination, etc.), current vehicle stock, needs-staff reason, and up to the last 30 stored messages.
- Composer supports an editable message, **Draft follow-up in customer language** (new admin API `/api/admin/sales-inbox/followup-draft` with customer name, preferred/detected language, saved slots, current verified vehicle and recent transcript), and **Send WhatsApp follow-up** through the existing `/api/admin/conversations/[id]/reply` path.
- Open chat deep-links to `/admin/whatsapp?focus=<id>` (ConversationDesk now selects that conversation).

### Follow-up message actually sent (example)
- Customer: **LORDSHANGO**, conversation **257**, customer 259, phone +233595417440, Ghana, English, mode BOTH, priority 60 Warm buyer, stock SC234350 (2012 Kawasaki GTR1400), destination Ghana, shipping task open.
- Full context read: 2012 Kawasaki GTR1400 1400cc, 18,000 km, stock SC234350, $2,981; shipping to Ghana $300 (staff said 2026-12-19); full documents confirmed by staff; last customer message "Ok" 2026-12-19 11:32:41 UTC (inside the 24h service window).
- The AI draft was reviewed/edited to include the verified mileage and documents:
  "Hi LORDSHANGO, following up on the 2012 Kawasaki GTR1400 1400cc (stock SC234350) at $2,981. It has 18,000 km, shipping to Ghana is $300, and the motorcycle has its full documents. Would you like us to prepare the paperwork to get this started?"
- Sent from the new follow-up UI after confirm at **2026-12-20 09:48:14 UTC**. Stored as message **#15276** (human/outbound). UI confirmed "Follow-up sent through the WhatsApp reply path." Waiting count went 64 → **63**; conversation 257 needs_reply 0, last_message_at 09:48:14, mode remains BOTH. delivery_status field is null (no delivery receipt recorded by the reply path).
- Language check: draft API for French customer #558 returned lang **fr** and a French draft (not sent).

### Fix — Dr Mohamud R6 replies (Sales context)
- Live transcript: customer sent "Motorcycle ... Yamaha R6 2013 600cc · Price: $4,188 USD" + photos. AI replied with 2014/2012/2007 R6s as available; then to "this motorcycle i just send you" replied with "48 matching motorcycles" and asked budget/brand again. Saved current vehicle was old stock 844, not the requested R6.
- Root cause 1: after brand filtering the AI catalog only had three same-model R6s, so `namedSpecificModel` was false and the requested year was never enforced. `narrowByYear` fell back to all years when 2013 did not exist.
- Root cause 2: category-only intent on a back-reference ("this motorcycle...") ignored the previous customer listing and listed the whole category.
- Fixed `src/lib/sales-compose.ts`: (a) a back-reference like "this motorcycle I just sent you" reuses the prior customer text as inventory intent; (b) for a named model (including when all brand matches are the same model) the requested year is enforced; (c) when no exact year exists the reply must acknowledge it and may offer only real alternatives with different years, never present them as the requested year; (d) photos/current-car only set when a real exact-year match is found.
- Production AI Test dry-run after deployment (after deploy completed) now returns: "We don't have a 2013 Yamaha R6 listed right now, but we do have other R6 years available: a 2014 R6 at $3,650 (stock 862), a 2012 R6 at $4,061 (stock 867), and a 2007 R6 at $3,152 (stock 866). Would you consider one of those instead?" (dry-run, nothing sent)

### Fix — Work/Supervisor now catch wrong-year replies
- Added `detectRequestedYearMismatch(customerText, reply)` in automatic-supervision-rules: fires when the customer named a year, the reply named year(s) and none matches. The exact real wrong reply is a regression test.
- `classifyAgentEvent` maps event type `vehicle_year_mismatch` (status failed) to issue `incorrect_vehicle_information`, priority 97, immediateCorrection true, requiresAiReview true. `customerCorrectionForSignal` creates a customer-specific Work→Sales instruction to never present another year as matching.
- `sales-engine.storeOutbound` now runs the detector after every completed AI send (alongside the existing price contradiction check) and calls `agentEvent(... "vehicle_year_mismatch","failed", ...)`, feeding automatic-supervision queue → Work → Supervisor. Confidence/history is in tests.
- Additionally created a customer-specific Supervisor correction command for conversation #4 (command id **31**, target Sales, source Supervisor, active): it states the 2013 R6 request, the wrong-year/generic replies and the correct rule.
- Note: the two original wrong replies remain in the transcript as historical facts; this does not rewrite message history.

### Fix — group reader now receives new group messages and separates listings
- After pairing, startup catch-up used cutoff = now when no checkpoint existed, so it saved 0 messages; scheduled syncs consequently stayed at 0 and the Group Reader never showed new messages. Added a **24-hour initial look-back when no checkpoint exists**.
- Manual sync then caught **39 messages** incl. 34 photos. The old 20-second same-sender grouping merged four different vehicles into one huge import (13) with 34 photos. Fix: a message with price + model year starts a new listing bucket; following photos attach to the latest pending bucket. After reset+restart, catch-up produced **imports 14-18**:
  - 14 Yamaha R6 2013 — 9 photos — $4,188 USD — pending
  - 15 Honda Civic 2016 1.5T — 9 photos — $7,031 — pending
  - 16 BYD Tang DM-i 2021 — 8 photos — $13,875 — pending
  - 17 MG MG6 Pro 2021 1.5T — 8 photos — $8,250 — pending
  - 18 Yamaha R6 2013 repeat (same text, 0 photos) — pending duplicate review
- New group imports preserve source_price = advertised_price exactly: 4188=4188, 7031=7031, 13875=13875, 8250=8250 (no markup). They stay pending review; they are not published automatically.
- Old merged import 13 was rejected and its temp vehicle 112962 deleted. Any stale duplicate outbox files were cleared; bridge restarted; sync **succeeded** at 09:58:01 UTC and lastSuccessfulSync is now correct.
- Group reader now shows 39 messages in `group_messages`; WhatsApp Groups membership remains 204 with 161 customer matches; bridge state online, 4 visible groups, authorized group Sky Cars motorcycles.

## Tests / deploy
- Existing + new: **617 check-ai tests pass**, `npx tsc --noEmit` pass, `npm run build` pass.
- New tests: scripts/check-ai/62-sales-context-supervision.test.cjs (exact transcript year mismatch, corrected reply not flagged, back-reference intent, event wiring); 63-sales-inbox.test.cjs (new inbox/follow-up UI/API/deep-link; bridge listing split + initial lookback).
- Pushed to main: 46910c6 (same-model year check), ee2a456 (Sales Inbox etc). Hostinger deploy verified live via actual page load and production dry-run.
- Physical Chrome check: /admin/sales-inbox rendered; 64 waiting etc; follow-up desk loaded LORDSHANGO full context; draft button produced message; send → confirm dialog → notice → message #15276. After send page counted 63 waiting.

## Remaining notes / limitations
- The follow-up reply path stores delivery_status null; no delivery read-receipt is recorded. The API accepted the send and the message is in the outbox/human message record.
- New group imports remain **pending review** (14-18); user must approve/reject; no automatic publication was performed. Import 18 is a zero-photo repeat of R6 (pending).
- Saved slots for LORDSHANGO only had language+destination; other context (price/shipping/docs/mileage) came from verified transcript and vehicle record.
- Meta App Secret remains unchanged per instruction (outstanding security issue recorded earlier).
- Readiness at round end: 15 ok, 1 warn (66→63 old waiting chats), 1 fail (historical AI reply error).
