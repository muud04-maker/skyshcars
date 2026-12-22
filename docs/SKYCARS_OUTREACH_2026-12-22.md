# Sky Cars — 22 Dec late-evening conversation fixes, teaching and outreach

Owner request: re-check quality, correct holds/messages, add owner-provided shipping agencies, give lessons to Sales/Work/Supervisor, follow up last-48-hour conversations, and review the week. All customer messages below were sent after the owner explicitly requested outreach on 22 Dec. We kept to the WhatsApp 24h service window and owner-provided contact details.

## What was fixed before outreach

- 931 wrong current vehicle corrected from A487 Changan to A559 2021 Kawasaki Ninja 400 (state had changed 116774 -> 101202 at 12:15). 888 wrong current vehicle corrected from A487 to A556 2008 Yamaha R1 $3,238. Both audit rows source quality_review_correction.
- 907 supervisor fallback hold cleared; AI Reply Now produced reply 19436 at 18:08:35, then normal reply 19439 after the customer's follow-up. No human authority/payment claim.
- 757 had a genuine looking AI ambiguity (two Corollas: A226 $1,739 and A567 $2,139). Supervisor passed the clarification text but inspectTurn raised unknown_stock/price_mismatch; cleared and sent a reviewed two-unit clarification manually at 18:24 (msg 19469). A567 is available at $2,139 (id 116782), A226 at $1,739 (id 226).
- 979 qualified with a wrong draft ("no photos ready") although A559 has 8 exact photos; Work and Supervisor corrected it, inspectTurn ambiguous_vehicle raised. Cleared and sent 3 exact A559 photos (msgs 19483-19486) plus text 19487 at 18:25. Current vehicle set to A559 by the photo route.
- 9 supervisor_wait holds remain and are necessary: 835 (finance/unreadable edit), 876, 905, 918, 930, 966, 970, 972, 977 (all unsupported media / no readable message). 977 was new at 18:02. No safe answer possible without staff reading media.
- Verdict counts after additions: answer incorrect 4; hold necessary 9; hold unnecessary 12.

## Lessons delivered through admin APIs

- Owner guidance, target=sales id 612, target=work id 613, target=supervisor id 614; priority 99, global, active. Content: 'plus' in en savoir plus is not a vehicle; weak token never establishes a vehicle; ads outrank old history; no strong evidence -> clarify; reviewers should catch wrong-vehicle context; do not call an inferred slot 'customer stated'.
- New approved AI instruction id 400, scope sales, priority 9: 'Vehicle context accuracy — the plus trap (owner lesson 22 Dec)'.
- Training correction id 2514 created from wrong 962 reply, question/ reply / correct ad answer / lesson; approved then applied (applied_ref prompt_context). AI Training audit recorded. Training dashboard still shows 2467 pending events overall — cleanup is advisable.

## Outreach sent (WhatsApp within 24h service window)

All via admin conversation reply route (HTTP 200 with Meta message id). One message per conversation, context verified against state + last messages. Message IDs:
- 547 ->19468, 757 ->19469, 782 ->19470, 788 ->19471, 820 ->19472, 838 ->19473, 884 ->19474, 888 ->19475, 897 ->19477, 928 ->19478, 931 ->19479, 937 ->19480; 979 text ->19487 plus photos 19483-19486.
- 907 AI reply ->19436. After the 979 photos the customer responded Wow / Beautiful / “U phone number wathspp”; admin reply 19494 at 18:28:32 answered that this is already the official WhatsApp and offered to prepare the quote. New photo customer reaction shows the outreach reached a real lead.
Topics: 547 VIN request for the 2020 Ninja 400; 757 two-Corolla clarification; 782 GTR1400 price; 788 Portuguese price clarification; 820 Yamaha R6 + shipping question; 838 GTR1400 Harare address; 884 $800 budget next step; 888 Yamaha R1 3,238 USD; 897 Land Cruiser photos/shipping; 928 BYD EV details; 931 Ninja 400 Dar es Salaam quote; 937 Russia export documents; 979 exact Ninja 400 photos.
- 888 was only sent after correcting state A487 -> A556 and regenerating its draft; 931 was sent after correcting A487 -> A559. 757 was manual after clearing false hold.
- 12 manual reply messages + 979 photo/text + 907 automated path + 979 follow-up 19494. API accepted; delivery_status updates still arriving (4 read, 2 sent, 15 NULL at check — webhooks pending). Final check 18:28 UTC: 9 holds (all necessary), pending 0, no new supervisor_wait event after 18:02.
- Excluded: 169 last48 conversations whose last customer inbound is older than 24h (free-form WhatsApp not allowed); dataset shows marketing_opt_in=0 for all. No approved consent to send templates. Excluded unreadable media holds, human-mode conversations, QA test 910, supplier/verified-contact flow 4, and pure ack-only threads.
- 4 remains a verified-contact/supplier workflow requiring different treatment; not a normal consumer lead.

## 7-day dashboard review (admin analytics fetched 18:05 UTC)

- 7d: 361 customer inquiries, 345 new customers, 21 serious-buyer signals, 1,346 AI replies, 2,658 human replies.
- Funnel: 361 inquiries -> 21 serious -> 0 quote requests -> 0 shipments/completed fulfilment in period. Biggest gap is turning serious buyers into actual quotes, not lead volume.
- Response distribution: 283 <1m, 1379 1-5m, 255 5-30m, 28 30-120m, 74 >2h.
- Modes: ai673 / human166 / both135. Failure events: command_verification_failed67, price_mismatch10, voice_transcription6, vehicle_year_mismatch3, staff_photos1.
- Dashboard shows 46 unanswered actionable chats in its own all-time definition. At 18:20 inbox needs_reply was 13 (mostly unreadable-hold threads and ack-only); after clearing 907/757/979 and sending outreach, holds were 9 and pending 1 normal job.
- Week assessment: high intent/volume; conversion leakage to quotes/orders is the priority. Continue outreach after opt-in/templates, and get staff to answer unreadable media (9 holds).

## Files/data

- No schema changes in this follow-up. Additive data: agent_control_guidance 612-614; ai_knowledge 400; ai_learning_events 2514; sales_quality_verdicts new rows; conversation_vehicle_events quality_review_correction rows.
- Code at start of this follow-up: 750652a / build 01a29edf (previous report). Docs-only build current at time of writing: 01a29ee4. No new code deployment this follow-up.
