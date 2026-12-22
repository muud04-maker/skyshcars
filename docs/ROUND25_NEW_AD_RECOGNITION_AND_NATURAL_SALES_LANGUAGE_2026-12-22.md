# Round 25 - New two-vehicle Facebook ad + natural sales language (22 Dec 2026)

Owner: "don't let sales ask stock number, human like model and price so always send and ask
according to that. now we running this new ads let ai know these and work accordingly and sell these.
if customers want something else sales ai should find and sell to them using our inventory."

## The new ad

Facebook ad ref **52572574187652** (Sky second hand cars and motorcycle, 22 Dec):
- **2021 Kawasaki Ninja 400**, 400cc — **$3,594** — stock **A559** — vehicle id 116774
- **2018 BMW X1 xDrive20Li Zunxiang Edition**, 2.0T, 8-speed automatic, 70,000 km, white — **$11,606** — stock **A558** — vehicle id 116773

Registered both vehicles as active rows in `ai_ad_campaigns` with the shared facebook_ref
52572574187652, priority 100, featured 1, plus the ad notes / ai_instructions (answer these exact
advertised units first; if the customer wants something else, search the live AI catalog and sell
from there; never ask for a stock number).

## Live problem found as the ad went live (09:40-09:55 UTC)

The ad launched before the mapping existed and 7 leads arrived (conversations 931-934, 938, 940, 941):

- The generic referral matcher saw two prices and two models and returned **8 candidates** (the 2 ad
  vehicles plus 6 unrelated ones: Highlander, Sylphy, Benelli, Wuling, Z400, CB400).
- Conversation 934 and 940 received **Changan Eado PLUS $5,469** (A487) - an unrelated car - because
  our model-only branch from Round 22 accepted the lone token "plus" in "en savoir plus" as evidence
  for model "Eado PLUS".
- Conversation 938 asked for "picture for that motorcycle" after an 8-vehicle list; the photo
  shortlist picked the **first stock in SQL order with a photo = Toyota Highlander (car)** and sent
  3 Highlander photos, and asked the customer to send a stock number.

## Fixes (commit cc6dc8d, pushed and deployed)

1. `ad-campaigns.ts`: `activeAdVehiclesForSource()` returns ALL active campaign rows for one post id.
2. `referrals.ts`: when the shared post maps to several active campaign rows, return ONLY those exact
   advertised vehicles as the candidate shortlist (method campaign). The generic text matcher is not
   used for registered multi-offer ads. Old five-car shared ad gets its exact 5 offers the same way.
3. `ai-rules/match.ts`: added `strongName` - only a full model/trim phrase, compact full model or an
   adjacent-word model join (mt09) counts as strong name evidence. A lone token inside a longer
   model ("plus" in Eado PLUS) is not. `sales-compose.ts` requires dm.strongName for the model-only
   branch.
4. `ai.ts` photo follow-up: when the recent shortlist has several stocks, "that motorcycle" /
   "the car" filters the list by the category noun the customer used; only a single matching unit is
   used for the photo plan. No blind SQL-first pick.
5. `sales-compose.referralNote`: tells the model these are the exact ad vehicles, to search the
   live inventory if the customer wants something else, and to NEVER ask for a stock number.
6. Natural language instead of stock-number requests, in every language:
   - inventory shortlist tail: "Which one do you like? Tell me the model or the price and I will
     send you its photos and details."
   - clarifyVehicle: "Which vehicle do you mean? Tell me the model name or the price ..."
   - photo no-vehicle lines in ai.ts + photo-guard.ts.
   - ai.ts prompt: never ask the customer for a stock number; talk naturally about model and price;
     stock numbers may be shown beside a vehicle as an identifier only.
   - SALES_PLAYBOOK.md: bold rule "NEVER ask a customer for a stock number"; use model/year + price
     (e.g. "the 2021 Kawasaki Ninja 400 at $3,594"); if several options were shown, ask "Which one
     do you like?" or repeat the model + price.

## Lead remediation

After deployment the obvious wrong answers were corrected by hand from the admin inbox (human
messages, AI remains able to answer new customer messages):

- 934 (French, wrong Changan): current car cleared + apology + correct two ad vehicles.
- 931, 932, 933 (8-vehicle list): short "quick correction" naming only the Ninja 400 $3,594 and
  BMW X1 $11,606, then "Which one would you like more info on?".
- 942 (prefilled ad message without referral): asked for model or price and named both ad vehicles.
- 938, 940, 941 had already been corrected with Ninja / BMW photos by the owner/staff and were left
  alone. 942 was not linked to a referral record but sent the exact same prefilled ad message.
- `current_vehicle_id` for 934 (wrong A487) was cleared.

## Verification

- Admin dry-run with `referral_source_id=52572574187652` and "Hello! Can I get more info on this?"
  returns exactly: "2021 Kawasaki Ninja 400 at $3,594 (A559) and the 2018 BMW X1 xDrive20Li at
  $11,606 (A558). Which one would you like to explore?" (method campaign).
- Admin dry-run "I want the 2018 MT_09" still returns the correct 2018 A341 details.
- Admin dry-run "Bonjour ! Puis-je en savoir plus à ce sujet ?" no longer replies with the Changan
  Eado; it asks which model/car-or-moto the customer means.
- "Toyota Corolla" -> 8 Toyota Corollas; the ad-context candidates do not block normal inventory
  search. "if they want something else, search live inventory" is in the playbook + ad instructions.
- Suite: **685 tests, 685 pass** (new 76-new-ad-and-natural-language.test.cjs, 4 tests).
- tsc + build pass. Deployed as version 01a29d2f-f6e7-7f3f-98b3-d6bffeb3b3db.

## Files / data
- Code: src/lib/ad-campaigns.ts, src/lib/referrals.ts, src/lib/ai-rules/match.ts,
  src/lib/sales-compose.ts, src/lib/ai.ts, src/lib/ai-rules/{inventory-intent,vehicle-answer,photo-guard}.ts, SALES_PLAYBOOK.md.
- Data: ai_ad_campaigns ids 8 (A559/116774) and 9 (A558/116773), facebook_ref 52572574187652, active.
