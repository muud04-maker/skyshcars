# Round 22 - Inventory truth + the complete sale (22 Dec 2026)

Owner request: inventory recognition is very bad, sales sometimes says we do not have a vehicle
while we do have it, the messages are not good, and the sales flow is not complete: check what the
customer wants -> confirm and show the vehicle -> send details/photos -> help them decide ->
arrange payment and shipping. Also check Hostinger and keep the website working.

## Live audit (production, 21 Dec 12:45 UTC -> 22 Dec ~09:30 UTC)

- 264 AI replies were sent after the last deployment. **14 contained a "we don't currently have ..."
  style denial, and 15 were the bare "Let me confirm that for you." holding line.**
- The cause was mostly deterministic, not the LLM:

### 1. Pasted listing titles became nonsense missing models (critical)

Staff sent a full product title (e.g. A558 BMW X1); the customer pasted it back. The matcher read
the labelled spec fields as model-name evidence and said:

- "We don't currently have a BMW Manufacturer Brilliance Manufacturing Date June Speed Displacement Actual in stock ... - 2018 BMW X1 xDrive20Li Zunxiang Edition - $11,606 (A558)"
- "We don't currently have a Toyota Manufacturer Gac Manufacturing Date ... in stock ... A555"
- "We don't currently have a Dongfeng and Venucia Manufacturer Dongfeng Manufacturing Date Displacement Insurance March ..."
- "We don't currently have a Toyota Highlander Cvt 4wd Seat Manufacturer Gac ..."

Also `Insurance: March 2027` became modelYear 2027, and `Price: $11,606` became a budget filter.

Fix: `stripSpecFields()` (ai-rules/match.ts) removes the labelled spec sections of a pasted
listing (Manufacturer, Manufacturing date, Engine, Transmission, Displacement, Colour, Mileage,
Insurance, Price, Steering, Fuel, Seats, ...) and keeps the vehicle heading. It is applied in
`inventoryIntent`, `budgetRange`, `unexplainedTokens` and `matchVehicles`. A Price field is no
longer a budget and no longer filters the results. `isListingPaste()` also prevents
listing text from ever generating a "missing model" sourcing label.

### 2. Spec words, plurals and typos became missing model names (high)

- "Are these Toyota corrola models?" -> "We don't currently have a Toyota These Corrola Models in stock"
- "Toyota Yaris" / "Four cylinder" -> "We don't currently have a Toyota Yaris Four Cylinder in stock"
- A long French negotiation message -> "We don't currently have a Zhangxue 500RR Merci Pour Les Informations ... in stock"

Fix: added the missing generic/spec words (cylinder, four, cvt, 4wd, seat, models, these, ...),
plus a small edit-distance tolerance for typos such as corrola -> corolla, and a plural check.
Long customer prose (>140 chars or >18 words) and listing pastes are no longer mined for
"missing model" words. Genuine missing models are still reported.

### 3. The amount guard blocked real catalogue prices (critical)

All 15 bare "Let me confirm that for you." replies came from `decideHold` at the very end:
"AI reply quoted unverified amount(s) $6515 - confirm before replying". The amount was the real
catalogue price (e.g. 2018 Yamaha MT-09 A341 = $6,515) but the "verified" list only contained the
prompt facts. The composer had answered correctly, then the guard held it.

Fix: the verified amount list now includes every Available + ai_enabled catalogue price and the
recent customer text. Amounts that do NOT exist in the catalogue (e.g. an invented $526 deposit)
are still held.

### 4. Model-only requests were not matched (high)

"I want the 2018 MT_09" has no brand word so `inventoryIntent` returned null and the reply went
to the LLM (which quoted the right price and got held by the guard). Fix: if `inventoryIntent`
is null and `matchVehicles` is confident about ONE unit in the live AI catalog, compose the
verified vehicle details deterministically, remember it as the current vehicle and offer the
next step. (Works in hardcoded languages through vehicleDetails; other languages get the same
verified fields as a fact note for the model.)

### 5. Constraints were ignored and the wrong next step was asked (high)

- "300cc automatic", "right-hand drive", "not left hand drive", transmission and fuel are now
  parsed from the message and enforced by `filterInventory` against the real fields
  (engine cc via engineCc('1.5L')/600cc/'2.0T'; steering RHD/LHD; transmission includes CVT=automatic;
  fuel). CCs inside a pasted product title are not treated as a search filter.
- When no unit matches the constraint the reply says so honestly instead of "we don't have the brand".
- After a shortlist, the old tail "Tell me your budget or preferred brand and I will narrow it down"
  was wrong when the customer had just given a brand. It is now one clear next step:
  "Would you like photos or details of one of these? Send me its stock number."

### 6. Body type data was missing / pickups falsely denied

Available JMC pickups existed but `matchesBodyType` only looked at a non-existent body_type/title.
Added description to the AI-catalog select and pickup model names (Baodian, Yuhu) so
"Do you have any JMC/FOTON/JAC pick up trucks?" can confirm the real JMC units instead of saying
the whole brand is missing. Multi-brand brand labels now use the neutral "matching" wording.

## The complete sale playbook (docs/agents/SALES_PLAYBOOK.md section 9)

Added a mandatory end-to-end flow and wired the parts that can be deterministic:

1. Understand the need (use stored slots/current vehicle; never re-ask).
2. Check the live catalogue first - never say "we don't have" without the match list.
3. If we have it, show it (year, model, price, stock).
4. Offer and send exact photos (or say honestly there are none + yard request).
5. Advance the decision with ONE next-step question: shortlist -> photos/details ->
   shipping -> quote.
6. Handle price honestly (a "changed price" may be a different stock unit; one approved $100
   discount only after a real negotiation).
7. Lock in the buyer: confirm unit + price; never invent deposit/reservation.
8. Arrange shipping from the approved business-policy estimate; ask for country/port; offer the
   /quote?vehicle=<stock>&country=<country> quote link.
9. Arrange payment with the approved third-party arrangement wording; the team confirms payment.
10. Never go silent and never send a bare holding line when a verified fact exists.

WORK_PLAYBOOK.md and SUPERVISOR_PLAYBOOK.md got the corresponding Dec 22 QA watch-outs.

## Verification

- `npm run check:ai` -> **655 tests, 655 pass** (new file 74-audit-dec22-inventory-truth.test.cjs: 6 regression tests).
- `npx tsc --noEmit` -> exit 0. `npm run build` -> exit 0.
- Two pre-existing test expectations were stale after the Dec 21 All-History changes; refreshed the
  All-History keyset predicate assertion (CAST source_id AS BINARY) so the suite is truthful.
- After deployment: admin dry-run tests for the failing messages (BMW title, Venucia title,
  "Are these Toyota corrola models?", "I want the 2018 MT_09", RHD) and live monitoring for
  the next customer replies.


## Addendum - rebased onto Round23/24 and two extra matcher fixes

- Upstream already added advanced filters (cc window, transmission, steering, fuel, mileage, colour,
  shipping directory, Verified Contacts). Our fixes were rebased on top; the advanced filters stay.
- Live dry-run after the first deploy showed: "Toyota Yaris Four cylinder" and "Are these Toyota
  corrola models?" still listed 28 Toyotas (the model was not narrowed), and
  "I want the 2018 MT_09" matched a 2015 MT-09 (A553) because the 2018 unit has a dirty brand
  ("Yamaha MT-09") that never matched the model-only query.
- Fix: multi-word token joins (mt09, toyotaharrier) are now model evidence, and model narrowing
  compares model words with a typo tolerance (Yaris L -> yaris; corrola -> corolla).
  Live-catalog offline replay: "I want the 2018 MT_09" -> one, A341, 2018; "Toyota Yaris" -> A555;
  "corrola" -> the Corolla family only.
- Final suite: 680 tests, 680 pass.
- Final follow-up: "shipping cost and delivery time to Rwanda" was classified as a PRICE question because "cost" matched before the shipping check (it returned specs and no shipping answer). Shipping is now tested before price. Also accepted Corolla-family narrowing when variants differ (Corolla vs Corolla EX), and guarded the model-only branch so shipping/details questions never get plain specs. Suite: 681 pass.
