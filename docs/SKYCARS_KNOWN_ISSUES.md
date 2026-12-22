# Sky Cars - known issues and limitations (post-Sales-Suite deployment)

Updated 2026-12-22 (Asia/Shanghai). Separates pre-existing production conditions from new-release limitations. None of the items below was hidden in the final report.

## Pre-existing production conditions (observed before this deployment)

1. Group Reader is RED / Offline (stale) on the Control Center. whatsapp_group_bridge_status last_heartbeat_at was 2026-12-21 12:35:46 UTC (about 24h old at our baseline); state says online but the freshness check is stale. Reader is a local desktop bridge dependency, not a server 24/7 service. No change was made. Supplier/group automation should not be assumed live until the bridge is running again. Owner action recommended.
2. Social publishing exceptions remained in production: facebook sent 36-37, failed 4 (last attempt Nov 28), uncertain 1 (Dec 20) at our snapshot. These were present before this release and are shown in Sales Suite Health. Review before retrying; never resend uncertain posts.
3. Client-side React error #418 (text content mismatch hydration) appeared in baseline on /admin/admins, /admin/customers and /admin/social. Pages still return 200 and display. Not caused or fixed by this release.
4. "Invalid Date" strings appeared in the baseline inbox rows and /admin/all-history rows. Database timestamps were valid; UI formatting is the likely cause. Not fixed.
5. Count definitions differ: Control Center showed 42 Waiting chats while the current inbox window (300 of 947) showed 4 waiting for a reply at the same time. They likely use different scopes/definitions; this is confusing and should be reviewed. Not changed.
6. Group reader API heartbeat clock discrepancy: the dashboard timestamp text is localised; trust the DB value. Not a new issue.
7. Hostinger build runtime is Node 22 while DEPLOY-FIRST recommends Node 24. Both Node 24.21.0 and 22.24.0 pass the build; no runtime change was attempted.
8. Production env has no NEXT_PUBLIC_SITE_URL; cron script uses its built-in https://skyshcars.com fallback. No env change was made. Optional cleanup.
9. Pre-deploy 24h ai_agent_events snapshot included 7 events with status failed; not triaged in this session. These are distinct from the new sales_dispatch ledger. Use oversight/agent-health to inspect.
10. There is a legacy Hostinger hourly cron pointing at a path that no longer exists (documented by previous sessions); not used by the current every-minute cron. Optional cleanup in hPanel (SSH shell has no crontab command).

## New release limitations (not failures by themselves)

- Quotation acceptance only records customer interest. It is not payment, a reservation, or staff confirmation. Anyone with the random link can accept; identity must be confirmed in chat. Links are private/noindex; never post them publicly.
- Quotation expiry: 1/3/7/14 days. After expiry, revocation, vehicle price change, stock change, unavailable status or leaving the AI catalog, /offer/<token> says no longer current (or 404 after revoke). Admin quote list shows Inactive/Revoked accordingly.
- Price watch is localStorage only on that browser/device. It compares to the previous price on a later visit; it sends no notifications and is not an account feature. The watch is cleared by Stop watching.
- BuyerPanel language selector translates the inquiry text only, not the whole website. Option labels: English, Francais, Arabic, Portugues, Soomaali, Kiswahili. The rest of the site already has its own language behaviour.
- The owner report is computed over the newest up to 1,000 unarchived conversations (947 at snapshot) and latest 500 quotes; it is not an all-time financial ledger. Counts without a 24h label apply to that sample. Intent/history scores are triage heuristics, not probabilities. Won/Lost requires staff and is stored in sc_deals.
- "Today / 24h" metrics use DB NOW() (UTC). The page shows daily figures; no custom date-range picker exists.
- Owner WhatsApp digest is OFF (no SC_OWNER_* configured) and was not tested live. If enabled, provider outcome remains acknowledged only (not proof of delivery). Duplicate sending is guarded by the sc_reports PK claim.
- Manual ads spend is owner/admin-entered; attribution covers latest source_id on the 1,000-chat sample. No spend, conversion rate or ROI is invented. Duplicate/missing facebook_ref entries show a check message. No ads are launched.
- Supplier price-change / sold-word review is a text list of latest matches from whatsapp_verified_messages; it does not auto-reprice. Competitor market references require an authorised HTTPS source and are reference-only.
- New video/inspection links accept only https URLs up to 500 characters and are shown only when the vehicle is available. No automatic fetch/validation of the destination page.
- Early model review inside the 60s window may still add provider latency beyond the 60s deadline; exact wall-clock 60.000s is not promised. Rules-only fallback is possible on AI-provider failure/exhausted budget/cooldown. Semantic correctness is not guaranteed.
- New review and dispatch ledger tables have no SQL foreign keys (application-level references only). Scoped to bigint/app integer conventions; retain them on rollback.
- New owner report & chart metrics were added after the ZIP; they cover available aggregates only. "Missing inventory"/demand-gap analytics and per-agent scoring are not newly built; use existing Inventory/AI Agent pages.
- No real customer message, Facebook post, ad, payment or reservation was used for testing. Model-reviewed live send accuracy remains to be observed by the owner; a staff-approved test number should be used for end-to-end confirmation.
- npm audit reports 1 high severity advisory on the existing lockfile; no upgrade was done in this scope.

## Outstanding actions for the owner

- Optionally restart the local WhatsApp Group Reader bridge (or move it to 24/7 server); until then Group Reader stays offline.
- Review the 4 failed and 1 uncertain Facebook publication from Health -> Publishing exceptions and the 7 failed agent events if they are unexpected.
- If automatic owner reporting is wanted, explicitly approve the destination number and approved template, then set SC_OWNER_NUMBER / SC_OWNER_TEMPLATE / SC_OWNER_LANGUAGE / SC_OWNER_UTC_HOUR and SC_OWNER_REPORT=enabled. This was intentionally not done.
- Optional: set NEXT_PUBLIC_SITE_URL and SC_BACKUP_AT in Hostinger env; align Hostinger Node to 24 if desired.
- Optional: run a live authorised-staff-number test after deployment to confirm the 60-second double-message merge and model review path end to end.


## Live observation after first deploy (now fixed in 021208d)

- A verified-contact conversation (#4, the owner's own number record Dr Mohamud Bashir) got re-queued by reply-watchdog after the webhook had deliberately cleared its Sales queue. The new review rules also passed a reply that quoted a 2014 Suzuki Hayabusa at $6,531 in answer to a message that said 2013 Suzuki Hayabusa 1340cc at $5,424; the post-send quality reviewer then flagged vehicle_year_mismatch (requested_years [2013], mentioned_years [2014]). Message 19075 was delivered to that verified contact at 12:31:05 UTC; no ordinary customer was affected in this observation.
- Fixes deployed in 021208d: pre-send inspectTurn blocks this 4-digit-year mismatch (with guards for currency/budget wording); reply-watchdog excludes whatsapp_verified_contacts records. Offline regression test added; 703/703 tests passed at that point. Later traffic exposed a second false-block (below); final test count after all fixes is 704/704.
- Lesson: the new review gate is heuristic and not a guarantee of semantic correctness. The existing post-send quality review is still needed and its failures must be reviewed.


## Live observation 2 (conversation 951; fixed in d9d96e2)

- A French customer replied to a two-vehicle Facebook ad at 12:33:39 UTC ("Bonjour ! Puis-je en savoir plus à ce sujet ?"). The correct draft named the 2021 Kawasaki Ninja 400 at 3 594 USD and 2018 BMW X1 xDrive20Li at 11 606 USD and asked which one.
- New reviewedReply got model_pass from both Work and Supervisor but local inspectTurn flagged ambiguous_vehicle and price_mismatch because amountsIn did not parse French space-thousand amounts (it saw 594 and 606) and a legitimate multi-vehicle answer was treated as ambiguous. The customer was put on supervisor_wait for about 15 minutes.
- Fixed in d9d96e2: amountsIn accepts (narrow) space thousands; inspectTurn accepts a multi-offer only when each clause/named year/model matches its own catalog price. Regression test added. After the fix: false hold cleared via POST /api/admin/conversations/951/mode {mode:"ai"}; then explicit POST /api/admin/conversations/951/ai-reply; 12:49:04 draft_checked issues []; message 19087 delivered; sales_dispatch accepted; reply_quality_review ok. This proves the corrected review allowed a real reply but the path required manual re-trigger.
- Lesson: the review gate is a second check, not a replacement for post-send monitoring. It has produced both a miss (wrong year, fixed) and a false block (fixed). Continue watching draft_blocked and reply_quality_review.
- No other false hold: conversation 952 is a genuine SUPERVISOR_WAIT for an unreadable/unsupported media message (workflow job 893, 12:47:02; supervisor 12:47:07). Staff must read the media before any Sales reply.
