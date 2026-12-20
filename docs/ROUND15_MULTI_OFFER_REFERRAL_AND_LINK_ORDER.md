# Round 15 — Shared-ad headline was still resolving as R6; correct order now details → group → website

## Recurrence found in conv 764 (Gnare Mercenaire)
At 17:35 UTC “Where are you located?” again produced “Let me confirm that for you.” + links. The agent event said `referral_matched method: headline → vehicle_id 113323` — the shared five-car Facebook post headline was again resolving to the R6.
Root cause: `rankReferralCandidates` collected all models named in the ad text, but `categoryHint` preferred motorcycle because the company name says “Sky Cars Motorcycles”, and the first year in the text (2013) then narrowed the pool to the R6. I added an early distinct-model guard in 1baa6ad, but it broke two legitimate single-model ads (Chevrolet Sail / Haval H6) because brand/model naming variants create more than one model string. I narrowed it (79511f1): when the ad text has multiple years or multiple prices, treat it as a multi-offer, return candidates and skip the category hint (374ca57).
Verified with the real five-vehicle ad text: rankReferralCandidates now returns `{kind:"candidates", reason:"multiple_offers", count:5}` — all five vehicles, no R6 guess.

## Recovery actions for 764 and link order
- Cleared its wrong A508 current-vehicle state, switched back to AI, cleared the staff flag, and sent the correct Guangzhou HQ / Foshan office-warehouse / visits-welcome reply.
- Changed first-contact welcome ordering in both builders (`ai-rules/welcome.ts`, `language-detect.ts` mapping, `sales-engine.ts` composition): answer/details first, then **Join our WhatsApp group** link, then **See more vehicles** website link.
- Sent the group-then-website link block after the corrected details to 760, 761, 763, 764. New lead 765 (17:52) got the correct location answer, but its automatic links came in the old order during the deployment window; I sent it the group→website block afterwards as well.
- Updated tests for the narrowed guard; 631 pass, 0 fail, build pass, main synced. Key commits: 1baa6ad, 79511f1, 374ca57, fa3ac6f.
