# Round 18 — Autonomy/performance audit: recapture missed leads and repair the reply gate

## What the overnight audit found
- Work/Supervisor did run: 172 supervision queue items processed, 19 Work + 4 Supervisor calls since midnight by 02:06. But the pipeline had gaps.
- **Ack-only bug lost real buyers:** c816 “Cruiser”, c828 “Motorbike”, c835 “نعم اريد” (yes I want) and “if installments, I’ll buy the Z1000” were all recorded `reply ignored / ack_only`. Same for 785 “500000 Fca”, 770 “I don’t like it”, 786 “هادي”, 784 etc.
- Cause 1: the question detector required “?” at the very end of the last outbound. Our appended group/website links or a follow-up photo caption moved the question away from the end.
- Cause 2: the request lexicon did not include motorbike/vehicle nouns or buying words/model names such as “اريد”, “سأشتري”, “بالقسط”, “Z1000”.
- **False unverified holds:** c827 quoted legitimate active-ad prices ($2,981/$4,188) → unverified amount → holding line. Later c785’s correct 500,000 FCFA ≈ $814 conversion was also treated as unverified. The verified list omitted active-ad context and FX rates.
- **QA agents over-corrected:** Work/Supervisor evidence omitted the inventory/policy snapshot, so they called real catalog prices and the approved $300–$500 shipping range “unverified” and created harmful directives #131–#134.
- **Old guidance returned** (manual admin edits at 19:27–19:29 reactivated stale global directives #63/#52 etc.). #63 again claimed “2000-3000” meant model year 2000. Revoked again.

## Code fixes deployed
- `intent.ts`: broaden REQUEST with car/bike/vehicle nouns, installments/finance, and model-like tokens (Z1000, RAV4); expanded Arabic request words without fragile word boundaries.
- `reply-policy.ts` + `engine-core.ts` + `sales-engine.ts`: question detection now finds “?” anywhere (not only end), looks at the last 5 outbound messages (so photo captions don’t erase questions), and treats period-ending prompts like “Tell me your budget…” and French/Arabic prompts as questions.
- `sales-compose.ts`: the unverified-amount guard now includes verified active-ad context and live FX context in addition to policy, knowledge, vehicle facts and facts JSON.
- `agent-workflow.ts`: Work/Supervisor evidence now includes `verified_inventory_snapshot` (category counts, cheapest/newest items, cited stock records) and the full business policy. Prompts now say an item in these sources IS verified; do not call a real catalog price unverified just because a short reply didn’t list its stock.
- Cleaned stale/harmful guidance again: revoked 16 reactivated old/wrong directives and then the false #131–#134 and now-stale directives attached to corrected chats.

## Recovered missed opportunities
- 827 → proper apology/motorcycle answer; 828 → 50-motorcycle list; 835 → Arabic answer on Z1000 + payment (installments not promised; team checks options).
- 816 → Cruiser reply; 807 → corrected with in-budget offer (Benelli Imperiale 400 $1,544 A425; Suzuki GSX250 $1,942 A372), after first answer was incomplete.
- 770 → “I don’t like it” reply + verified alternatives Z1000 $6,382 A374 and Ninja 400 $2,769 A385.
- 798, 786, 784, 785 answered. 785 apology: 500,000 FCFA ≈ USD 814 at today’s FX; cheapest motorcycle ~$2,769; offered lower-price bikes. 786 “هادي” answered with exact MT-09 context.
- Remaining 24h needs_reply fell 15 → 8, and those left are mostly “thanks/ok/unsupported” (not sales opportunities).

## Verification
- Tests now 639+ pass; build passes; latest commits b427d00, 897ac90, 9b47e91, b95264e.
- Live replay: “Motorbike” after a question with appended links → `answer_to_our_question` + a real motorcycle list.
- New QA after evidence fix produced grounded directives: #135 in-budget Zambia options; #136 correct FCFA reading.
