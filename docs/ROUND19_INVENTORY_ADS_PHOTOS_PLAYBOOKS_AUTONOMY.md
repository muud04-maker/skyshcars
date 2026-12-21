# Round 19 — Full inventory coverage, correct ads, photos, three playbooks and real autonomy

## 1. Inventory fixes (the main complaint)
- The AI catalog had only 227 of 266 available vehicles enabled. I enabled the remaining 39 via the admin vehicle API; counts now **aiCount=266 availableCount=266** (211 cars + 50 motorcycles).
- Multi-brand queries now union ALL named brands: "I need motorcycles Yamaha, Honda, Suzuki" → **26** matching motorcycles, not a made-up "Honda Motorcycles Yamaha Suzuki" and not 27 Honda cars.
- Year filters added and combined with brand/category/budget: "motorcycles after 2022" → minYear=2023 → **5** matches (2025 Ninja 500 x2, 2025 Zhangxue 500RR, 2025 CFMoto 675SR, 2024 BMW R nineT). "2023+" works; "before/under/up to" and year ranges work. Budget 2000-3000 is never read as model year 2000.
- Fixed dirty brand/model data effects: `narrowToNamedModel` no longer lets the mislabeled "Kawasaki BMW / model BMW" (A471) hijack "BMW motorcycles". BMW now returns **4 BMW motorcycles** (R nineT, S1000R, F700GS + A471).
- Fixed unavailable model logic: "Honda XR 150" now says it is not in stock and offers **Honda motorcycles** (CBR1000RR etc), not Honda cars. Fixed literal `${inv.brand}` and "Toyota options" wording.
- Fixed filtered-zero replies: "Honda motorcycles after 2022" says no Honda matches those filters (not "we do not have Honda").

## 2. Facebook ads finally recognized
- Root cause: the 5 active campaigns had the old post permalink in `facebook_ref`, while WhatsApp sends the current ad source id **52572172282452**. Updated all 5 active campaigns to that source id.
- Shared ad has five vehicles: the resolver now passes `referralCandidates` (with stock/year/price) through engine-core into Sales. referralNote now lists the five options + prices and asks which they want, instead of claiming "the ad details didn’t come through".
- Live simulated ad referral (ai-test with real source id, headline and body) reply: "…2013 Yamaha R6 $4,188, 2012 Kawasaki GTR1400 $2,981, 2014 Toyota Land Cruiser VX-R $5,469, 2023 Haval Raptor Hi4 $20,000, 2022 SANY SY95C $27,344. Which of these would you like to explore?"
- ai-test now accepts referral_body/source URL and passes hint/candidates/prices, so referral behavior can be tested accurately.

## 3. Photos now automatic after a shortlist
- Added fallback in vehicleMediaForMessage: if customer says "send photos" right after a list, it reads the A### stock numbers in the recent messages, picks the first listed unit that has exact approved photos, and sends automatically. Recent successful sends (A464 3 photos, A333 1, A508 3) confirm the verified path works.

## 4. Three dedicated playbooks, wired into the live prompts
- docs/agents/SALES_PLAYBOOK.md — greet/answer/narrow (category → budget → brand/model → year → destination), multi-brand and year rules, photos, ad handling, negotiation/FX/payment/shipping, no unrelated inventory.
- docs/agents/WORK_PLAYBOOK.md — mandatory continuous QA, evidence rules, QA PASS/FAIL, immediate customer-specific corrections, scope discipline, auto-execute tasks.
- docs/agents/SUPERVISOR_PLAYBOOK.md — independent governance, verify/correct Work & Sales, supersede wrong commands, escalate only genuine risk.
- src/lib/agent-playbooks.ts loads the md files with a cache; all three prompts now append their own playbook. Next config traces docs/agents in the deployment.

## 5. Always-working autonomy
- Work/Supervisor cooldowns remain 0. Raised daily caps: **Work 500, Supervisor 300** (was 100), per-minute batch Work=3 Supervisor=2. Limits persisted in the DB.
- Work is running: 97 calls today by 06:21, no pending backlog; new reply_quality_review loop processes as before.

## Verification
- **643 tests pass, 0 fail**; build passes.
- Commits: d5ea110 (catalog/multi-brand/year/playbooks/caps), 838e29a (wording+photo fallback), e457e81 (BMW/XR150), 23248f9 (ai-test referral sim), plus this report.
