# Round 14 — Response-quality audit, correction, and recovery after the ad launch

## What was wrong (last 7 conversations after 16:24 UTC)
- Post-ad ad leads 760/761/763 were incorrectly assigned current vehicle A508 (2013 R6) because the shared 5-car ad post reference had been attached to all five campaigns. The AI then mentioned the R6 $4,188 price in unrelated replies (“Hello”, location, friendly intro); decideHold correctly saw $4,188 not in verified context and replaced the reply with “Let me confirm that for you.” + group link. The conversations were flagged needs_staff and paused.
- Conv 712 (Lordmens, Ghana) lost the GTR1400 context: the vehicle was shown only in a human message three days earlier, so current_vehicle_id was null. “May I know the shipping cost?” → “Which vehicle do you mean?” despite previous GTR1400 photos/details. Staff later gave $300 shipping.
- Conv 762 (unsupported media) got two conflicting clarifications in one reply.
- Conv 759 (BMW R1250R photos) also wrongly had A508 current state from the same ad reference; the reply about no BMW stock was otherwise fine.
- Conv 332 (human mode) has latest customer question “How much does a car cost in customs?” unresolved — left for human as mode=human. 51 old needs-reply chats exist mostly from Oct–Nov; not part of the recent ad flow.

## What I fixed
- Cleared wrong A508 current state on 759,760,761,763. Restored conv712 current vehicle to 2012 Kawasaki GTR1400 (A486, $2,981).
- Set 760,761,763 back to AI, cleared staff flags, and sent corrected replies via the inbox reply path (delivered):
  · 760: warm welcome + car-or-motorcycle question.
  · 761: Mr Ibrahim — confirms official Sky Cars WhatsApp, Guangzhou HQ + Foshan office/warehouse, asks car or motorcycle.
  · 763: Guangzhou HQ, office/warehouse in Foshan City, visits welcome anytime, message WhatsApp to arrange.
- Issued formal active owner performance-correction guidance #60 (priority 95, global to Sales): never use “Let me confirm” for answerable greetings/location; recover “this one”/shipping context from earlier messages incl. human listings; for the shared five-car ad never assume A508/R6 without customer naming it; never send two clarifications; never quote unverified amounts. (Guidance is internal, not shown to customers.)
- Code commit debe9f4: added history context recovery in sales-compose.ts — when current state is missing, scan last 30 messages with matchVehicles (kind one) and restore current_vehicle_id with source history_recovery. This prevents the conv712 class of loss.
- Replayed current AI: “Hello” → proper welcome; “Where are you located?” → Guangzhou HQ, Foshan office & warehouse, visits welcome anytime; unsupported media → one clear clarification (no double).
- Site health: /api/health 476ms, home 584ms, /vehicles 581ms, /api/fx/rates 484ms — all HTTP 200. No site outage found.

## Verification
- Tests 630 pass, 0 fail; build pass; main synced.
