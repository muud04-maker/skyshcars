# Round 21 — 21 Dec 2026 inventory-truth audit

Owner request (15:45 +08): review all motorcycle / conversation history and the last 3 months, especially the last hour, because agents were sending wrong inventory and declining stock we actually have; then guide the agents to recognise the inventory and act on time.

## What was reviewed

- Live all-history diagnostics after the audit: **875 conversations, 16,394 messages** (4,576 customer, 2,911 AI, 7,912 human, 995 system) and 871+ conversations with message history.
- Exported **36,172 history events** (1 Oct → 21 Dec 07:56 UTC) through `/api/admin/all-history` day × kind windows: 13,336 message, 17,652 system, 590 referral, 9 quote, 2,393 memory, 2,192 learning.
- Last 60 minutes before the audit (06:53–07:56 UTC): **215 messages across 41 conversations** — 74 customer, 93 AI, 48 human; 6 referrals, 18 memory events, 14 learning events; 590 events in total.
- Today (00:00–07:56 UTC exported sample): 197 AI replies; **16 contained denial wording**; 10 were the bare `Let me confirm that for you.` holding line.
- Every denial reply today was checked against the live 272-vehicle AI catalogue (213 cars, 54 motorcycles at the time of the audit).

## What was actually wrong

### 1. Wrong photos because a model name matched inside another phrase (critical)

Conversation 826: customer asked for a picture of the **2015 Kawasaki Z1000 (A522)**. The reply text named the Z1000 correctly, but the photo planner sent **3 photos of the 2015 Honda Fit A427**. Cause: `matchVehicles()` searched a compacted query (`sendmeapictureofit`) for the compact model `fit` — so `picture of it` matched Honda **Fit**. `narrowToNamedModel()` had the same substring logic.

Fix: both now compare against **adjacent-token joins** only (`mt 09` → `mt09`, but never mid-word / across word boundaries). Regression test: `Send me a picture of it` returns no match and must not narrow a shortlist.

### 2. False `we don't currently have ...` replies for vehicles we really have (critical)

Real replies sent on 21 Dec:

- `Kawasaki gtr1400` → “We don't currently have a Kawasaki Gtr 1400 in stock. Here are some Kawasaki options … - 2012 Kawasaki GTR1400 - $2,981 (A486)”. The vehicle was listed in the same reply.
- pasted title `Kawasaki Z1000 2015 1043cc · Price: $5,156 USD` → “We don't currently have a Kawasaki Z1000 and Kawasaki Usd in stock … - 2015 Kawasaki Z1000 (A522)”.
- `The Ford Mondeo is it the same pricing too` → “We don't currently have a Ford Same Pricing in stock … - 2018 Ford Mondeo - $3,706 (A386)”.
- `…300cc automatic motorcycle … Sym, Kymco, Yamaha` → “We don't currently have a Yamaha Check Product Possible Find 300cc Near Sym Kymco in stock …”.

Causes & fixes (`src/lib/ai-rules/match.ts`, `src/lib/sales-compose.ts`, `src/lib/ai-rules/inventory-intent.ts`):

- `unexplainedTokens` treated currency/spec/filler words (`usd`, `300cc`, `possible`, `find`, `near`, `same`, `pricing`, `motorcycle`, unstocked scooter brands such as Sym/Kymco) as a missing model. These are now ignored, as are unit/spec tokens (`300cc`, `1043cc`, `hp`, `kw`, `km`…).
- The numeric fallback regex split `gtr1400` into `gtr 1400` and called it missing even though the matched row was A486. It now checks the matched rows first (`matchedHay.includes(phrase)`).
- Dirty catalogue brands (`Kawasaki Z1000` + `Kawasaki`) produced the nonsense label “Kawasaki Z1000 and Kawasaki”. `brandLabel()` now collapses a brand contained in a more specific one.

### 3. Budget wording not recognised (high)

- `1800us` → holding line; `$2000` → holding line; `Any bike for 2k` → answered 48 “newest” motorcycles (many above 2k); `Budget is 10 000 and for an off road` → parsed as **$10** and answered “no vehicles matching that budget”.
- `budgetRange()` now recognises `$2000`, `$2,000`, `1800us`, `2k`, `for 2k`, and space-grouped thousands (`10 000` → 10,000). It still rejects year-like ranges (1980–2035).

### 4. Existence questions lost their category filter (medium)

- `Hie do you have cars that are not left hand drive` → “Yes, we have 272 vehicles available…” (counted motorcycles too). The `exists` / `list` branch of `inventoryIntent` dropped the category/body/year it had already parsed.
- Now it carries them (`category: car`) and `inventoryAnswer` says `Yes, we have 213 cars available…`. When a narrowed class has zero matches the English answer now says honestly that no such vehicles are currently listed instead of quoting the total.

### 5. All-history export pagination bugs (medium)

- Published on main before the audit: `755e355` fixed missing joins (`c.customer_id`) that broke the export entirely.
- Page 2 then failed with `Illegal mix of collations (utf8mb4_unicode_ci…) for operation '>'` (cursor `source_id` vs connection literal). `414bbe3` compares both sides as BINARY.
- The cursor timestamp was `String(Date)` (`Thu Oct 01 2026 … GMT+0000 …`), which did not filter. `8298a51` emits an ISO datetime. Verified live: page 1 msg:1–2 → page 2 msg:3–4 → page 3 msg:5–6.

## Agent guidance added to the live prompts

- `docs/agents/SALES_PLAYBOOK.md` §8: confirm a vehicle when the matched list contains it; never build a “missing model” from price/cc/currency words; a pasted product title's price is not a budget; plural brands are not one brand; budget wordings; constraints such as 300cc automatic / right-hand drive need an honest “no exact match” answer; RHD is not “left hand drive”. Removed the stale “266 vehicles” count.
- `docs/agents/WORK_PLAYBOOK.md` + `SUPERVISOR_PLAYBOOK.md`: Dec 21 audit watch-outs (self-contradictory denial = QA FAIL; wrong photos = immediate customer-scoped correction; constraints must not be answered with a generic list; keep one-customer corrections customer-scoped).

## Verification

- `npx tsc --noEmit` → exit 0. `npm run build` → exit 0 (sandbox-only build settings were used for the local verify and reverted; not committed).
- AI rule suite: **649 tests, 648 pass**. The only failure is `group reader worker is valid JavaScript`, which spawns `node --check`; this Windows session's sandbox blocks child-process spawn (EPERM). It is an environment failure, not a code failure.
- New regression file: `scripts/check-ai/73-audit-dec21-inventory-truth.test.cjs` (5 tests), plus the updated `18-inventory.test.cjs` exists-category expectation.
- Live production `POST /api/admin/ai-test` after deploy (dry run, nothing sent):

| message | reply after 193bfdf |
| --- | --- |
| `Do you have cars?` | Yes, we have 213 cars available… (was 272 vehicles) |
| `Kawasaki gtr1400` | Yes, we have 1 Kawasaki vehicles available… 2012 Kawasaki GTR1400 - $2,981 (A486) |
| `The Ford Mondeo is it the same pricing too` | Yes, we have 1 Ford vehicles… 2018 Ford Mondeo - $3,706 (A386) |
| pasted `Kawasaki Z1000 2015 1043cc · Price: $5,156 USD` | Yes, we have 1 Kawasaki Z1000… 2015 Kawasaki Z1000 - $5,156 (A522) |
| `$2000` | 7 matching vehicles, all ≤ $2,000 (A425 $1,544 …) |
| `1800us` | 5 matching vehicles ≤ $1,800 |
| `Any bike for 2k` | 2 matching motorcycles: Benelli 400 $1,544, Suzuki GSX250 $1,942 |
| `Budget is 10 000 and for an off road` | 221 matching vehicles (was: none, parsed $10) |
| `…300cc automatic motorcycle… Sym, Kymco, Yamaha` | 8 Yamaha motorcycles (no more gibberish denial — but see below) |

## Still open (honest limitations)

- **Constraint filters are not machine-enforced**: `300cc`, `automatic`, `right-hand drive` are not filters in `inventoryIntent` yet. The gibberish denial is gone, but the reply is a generic Yamaha list (or 213 cars) and does not say “no exact 300cc automatic / RHD match”. This is the next code change.
- **Holding line still generated by the LLM** on unclear messages: 10 English `Let me confirm that for you.` + 3 French today (e.g. after `Okay 👍`, `Harare Zimbabwe`, `Yes`). The deterministic paths are fixed, but ambiguous conversational turns still depend on the model. Work/Supervisor do issue corrections; a deterministic retry/fallback is still desirable.
- **Supervisor scope hygiene**: active guidance included global-scope commands quoting one conversation (e.g. #297 for conv 801). 59 guidance records were active at 08:07 UTC. Needs periodic scope review; rule added to the Supervisor playbook.
- No real customer message was sent during this round (ai-test is dry-run); live behaviour of the next real reply still needs monitoring.

## Commits (main, deployed)

- `193bfdf` Fix Dec21 false not-in-stock replies, cross-word model match and budget parsing
- `414bbe3` Fix all-history cursor page comparison collation
- `8298a51` Use ISO datetime for all-history next cursor
- this document + playbook updates: next commit
