# Round 16 — Budget range, Toyota Wish follow-up, and kwacha FX reply

## Last complaint: “not offering cars to the price the customer wants”
- Conv 765 (Judah) wrote “Which cars ranges from 2000-3000”. The old `inventoryIntent` PRICE regex only recognized phrases like “under $7000”; a bare range had no maxPrice, so the reply claimed **“227 matching vehicles”** and showed $15,000 cars.
- Fixed `inventory-intent.ts`: parse ranges (`2000-3000`, `2k-3k`, between/from/to/and), add `minPrice` filtering, treat explicit “cars” as car category, and say “31 matching cars”.
- Live AI replay after deploy: “Yes, we have 31 matching cars. Here are the newest: 2021 Geely Emgrand - $3,000 (A345); 2018 Haima M6 - $2,828 (A473); 2018 Haima M6 - $2,728 (A460)…” (correct, not 227).

## Next message “Toyota wish cost how much”
- The model is not in stock. The vehicle-intent branch returned an early English “Which vehicle do you mean?” without using the named Toyota Wish or recalling the $2,000–3,000 budget.
- Fixed: named brand/model now falls through to inventory; a recently stated budget is carried from recent messages; `unexplainedTokens` detects the unmatched model (wish); English reply acknowledges “We don’t currently have a Toyota Wish in stock”, offers only real Toyotas (with budget context: 2012 Corolla $2,948 A317; 2011 Camry $2,850 A265) and queues sourcing.
- Sent conv765 a corrected reply: earlier budget answer was wrong, 31 cars in $2,000–$3,000, no Toyota Wish, in-budget Corolla/Camry with prices and asking if they want details/photos.

## Conv766 — R6 photos and “It’s how much in Zambia kwacha”
- The customer sent R6 photos, then asked for the price in Zambian kwacha. salesReply set A508 and quoted USD $4,188 plus conversion, but `decideHold` recomputed `facts` with **undefined conversationId**, losing the current vehicle’s $4,188, so it saw the amount as unverified and flagged/held it.
- Fixed: verification facts now use `i.conversationId` (`sales-compose.ts`). Currency conversion itself was already correct (1 USD=21.986 ZMW).
- Sent corrected reply: “2013 Yamaha R6 (stock A508) at USD 4,188 is about ZMW 92,100; USD price confirmed, rate indicative.”

## Live checks
- New lead 770: “Hi” → proper welcome “Hi Mohamed … car or motorcycle?” followed by WhatsApp group link then website link. Confirms link order is live.
- 631+ tests pass; build pass; commits c582bdd (budget range), 08258f2 (Toyota Wish fallback), 3e3b63c (FX verification).
