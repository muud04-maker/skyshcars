# Round 13 — Facebook ad inspection, ad lead routing, and 24h agent availability

## Chrome / Facebook Ads Manager check (read-only)
- Used the user’s Chrome window to inspect the open “Create ad” tab and Ads Manager ad account 262521962 (new tab opened for the check).
- The new boosted post is confirmed: post id **1288907587634252_122130534141429569**, created 2026-12-20 16:24:40 UTC, permalink https://www.facebook.com/122130425805429569/posts/122130534141429569. The post contains the 5-vehicle copy (R6 $4,188; GTR1400 $2,981; Land Cruiser $5,469; 2023 Raptor Hi4 $20,000; 2022 SANY $27,344).
- Ads Manager: campaign id **52572172144052**, 1 ad set and 1 ad, all switches ON, Delivery = **Preparing**; no Ad errors shown for the Sky Cars campaign. Meta help: Preparing = ad passed review and is being set up for delivery. At the check it had no impressions yet, so the “Active ads” filter (“No campaigns found”) did not include it.
- There is an unrelated pre-existing draft in the account (DFSK Blue Electric E5, “New Engagement Ad”) whose “Fix error” opened that DFSK draft. The global “Review and publish (1)”/“Discard drafts” button corresponds to that draft, not the Sky Cars boost. Nothing was published, discarded, or edited in Ads Manager.
- Billing page checked: available funds ¥100.70; daily spending limit ¥362.67; projected spend today within limit; Auto refill is not set. The ad could pause when prepaid funds run out — owner should top up or enable auto-refill.

## Ad → Sales AI routing
- Attached the confirmed post reference 1288907587634252_122130534141429569 to all 5 active `ai_ad_campaigns` records (#3–#7) plus boost campaign note 52572172144052.
- Added ambiguity guard: `activeAdVehicleForSource` now returns a vehicle only when exactly one active campaign matches the ref. Since this is a shared 5-car post, it returns null rather than guessing one car; active-ad context + text matching handle the 5 options.
- The text matcher remains active: verified dry-run responses still resolve “2013 Yamaha R6 at $4,188” → A508 details, and “2023 Haval Raptor Hi4 from your Facebook ad” → A478, $20,000.

## 24h agents
- All three enabled (sales/supervisor/work=1), auto_coaching/auto_dispatch/auto_approve_high=true, supervisor_hold=false, automation paused=false.
- Raised caps from work 12/day & supervisor 6/day to **100/day each** and shortened cooldowns from 5/10 min to **2/5 min** via automation_limits. Without this Supervisor was already at 6/6 for the day and Work at 11/12.
- Scheduler proof: after the change at 16:50:44 UTC, Work ran 16:51:06 → work_count 12, Supervisor 16:51:12 → supervisor_count 7, pending queue 2→1; Work ran again 16:54:08 → work_count 13, pending processed 8. Agents continued without a day-cap stop.
- The daily caps now cannot shut the agents off; queue/cooldowns still prevent looping. Sales replies continue event-driven 24h; Work/Supervisor react to new signals/escalations from the running cron.

## Final
- Tests 629 pass after ad-reference guard build; production build pass; main synced (code commit a23aab9 + this docs commit).
