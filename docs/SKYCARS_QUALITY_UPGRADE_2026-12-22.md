# Sky Cars — Conversation Quality Upgrade (2026-12-22 evening, final)

This record covers the targeted follow-up: unnecessary Supervisor holds, confidence-based Sales/Work/Supervisor cooperation, bounded automatic correction, the Conversation Quality Control Center, real mistake investigation and efficiency. Scope was limited to these; Facebook, Group Reader, reports, quotations, shipping, payments, ads, website design and infrastructure were not changed.

## Production release (final)

- Feature commit cb0e444cc78cd06a1ea2e6b46deccb0549660458; initial build 01a29e0e (log 2026-12-22_14-01-06_deploy.log, completed 14:03:36 UTC), after fresh backup.
- FINAL code commit/build: 5aef4c37ee3a1ee73203a23f74f95d607ba4ea65 / 01a29e32-4409-7e51-b4c9-bad1c662fe30, completed 14:43:08 UTC. current symlink verified. This docs update is deployed by a following docs-only build with unchanged code.
- Live hotfix chain after initial release (all deployed via Hostinger main build):
  - 8d6b674 — Conversation Inspector referenced nonexistent messages.delivery_status_updated_at; changed to real status_updated_at. Build 01a29e1c, 14:18:58 UTC.
  - 21fe9a2 — false price_mismatch when a prior final offer and a separate shipping estimate share a sentence. Build 01a29e21, 14:24:18 UTC.
  - 2bd98f3 — allow a clearly cued estimated all-in total (prior final + approved shipping range) in the price check. Build 01a29e2b, 14:35:24 UTC.
  - 5aef4c3 — false identity_conflict for a stock-coded line whose trim makes its title longer than a same-title unit; honor the named stock code. Build 01a29e32, 14:43:08 UTC.
- Previous live commit/build before this round: a2fde61 / 01a29ddc. Latest code before round: d9d96e2.
- Fresh pre-upgrade backup: skycars_recovery/pre-conversation-quality-20261222-135723 (remote and local db.sql.gz 418,008,259 bytes, SHA-256 fd3efdbb32a5d3fb57bedcaeafe75775ef91e036e0bffb5df10a6c287b266fef, verified; env.secure chmod 600; app-last-source.tar.gz).
- Additive tables created by ensureTurns on first quality page load: sales_consultations, sales_corrections, sales_quality_verdicts. No existing table was changed or dropped. Existing 60-second delay and unrelated systems are untouched.

## Hold investigation — final state

Read all 9 holds present at 14:00 UTC plus every new supervisor_waiting_for_staff event through 14:45 UTC (9 original + later 951/952/953/956/839 context). Actual classifications recorded in sales_quality_verdicts (actor quality-review-ops). Final counts: necessary 6, unnecessary 5.

- Necessary (6): 835 (financing/installment + unreadable staff edit: human financial decision), 876, 905, 918, 930, 956 (unreadable media [Unsupported message: unsupported] / missing information). 956 later got a readable message and was answered.
- Unnecessary (5): 650 and 832 (stale "Supervisor fallback: the AI provider or independent verification is unavailable" holds from Dec 21 when the question was already answered, answered_through == latest_inbound, pending NULL); 907 (only a reaction after an answered turn; no pending); 956 (a NEW false hold after upgrade); 839 (a NEW false identity_conflict hold after upgrade).
- Actions taken: 650/832/907 were released after verifying no unanswered message (cleared supervisor hold, needs_staff, ai_paused_until and pending, no message sent). 956 false hold was cleared after the relevant fix and again after the second fix; the normal watchdog requeued its latest unanswered message. 839 false hold was cleared after its fix and the normal watchdog requeued it. No manual customer message was sent and no historical reply was sent.
- FINAL current supervisor_wait holds at 14:45 UTC: 5 (835, 876, 905, 918, 930), all necessary. Pending queue: 0. No new supervisor_waiting event after 14:24 except the now-resolved 956 (14:27) and 839 (14:28); neither is a hold now.
- Since Sales Suite deployment before this round: 951 (twice; false French amount/two-vehicle block, fixed d9d96e2, answered 19087), 952 (unreadable media, cleared by staff), 953 (repeated intro after staff voice note; staff took over to human; new correction loop now covers), 956 (unreadable media, staff handled).
- Holds reached by the new flow are deterministic issue -> Work -> Supervisor only when needed. Reviewer pass no longer means auto-send when a deterministic issue remains: we honoured the deterministic guard; that choice exposed three real false-positive rules during live field activity, now fixed (below).

## Live field activity and actual mistakes fixed this round

1. 14:11:34–14:12:38 UTC, conversation 956 "Last price": confidence 95, work=not_required, supervisor=not_required, 0 reviewer model calls, draft reused, reply 19167 delivered in about 64 s, reply_quality_review ok. Price $3,494 after genuine last-price question (list $3,594; approved $100 negotiation). This is the first live proof of the confidence gate and the untouched 60 s queue.
2. 14:14:58, 956 "With shipping is all much": confidence 25, Work pass + Supervisor pass, but inspectTurn flagged price_mismatch. Root cause: the draft sentence contained prior final $3,494 AND a separate shipping estimate $300–$500; the old line-level rule disallowed a prior-final price if the word shipping appeared. Fixed in 21fe9a2 (hasFreightEstimate + prior final above freight range). It blocked at 14:16; later attempts also blocked.
3. After that fix the same case was blocked again because the draft added an estimated all-in total ($3,794–$3,994 / rounded $3,800–$4,000) on top of $3,494 + $300–$500. inspectTurn had no concept of an arithmetic total estimate. Fixed in 2bd98f3: when the line has a total/all-in/roughly cue and a freight estimate, accept a total within the prior-final/list price + approved shipping range with ±100 rounding tolerance. This blocked at 14:27.
4. After that fix conversation 839 "Yamaha or Kawasaki" exposed identity_conflict on a correct 4-option list. Root cause: stock A553 2015 Yamaha MT-09 has trim_name 847cc, so carTitle included 847cc and did not match the line that named "2015 Yamaha MT-09"; another same-title unit A323 was placed in named instead, so the named set excluded the stock code. Fixed in 5aef4c3: if a stock-coded line names that unit's year/brand/model, include the codeUnit in the candidate named set. Full-inventory reproduction before: ['identity_conflict']; after: [] ids [116774,116748,116768,116771]. Blocked at 14:28.
5. Both 956 and 839 were released only after the relevant fix was deployed and the standard watchdog (not AI Reply Now) created a fresh generation; the replies were accepted by the same deterministic checks and delivered. 956 reply 19188 at 14:37:05 (draft_decision confidence 95 not_required/not_required, reply_quality_review ok); 839 reply 19200 at 14:45:08 (confidence 95 not_required/not_required, quality review ok).
6. Impact, stated plainly: because these false positives were in our upgrade and took several deploy cycles to fix, 956's latest unanswered message waited about 16 minutes and 839 about 17 minutes (from latest inbound to delivered reply); some 956 messages also had staff voice replies at 14:19 in between. We did not hide or ignore the blocks. Recovery used the normal watchdog, not a manual test message.
7. Still open, not changed by this scope: conversation 955 (English chat, customer pasted a Chinese warehouse address) detected language zh and appended Chinese welcome links to an otherwise English reply. Documented as a language-context limitation, not a proven content error.

## Confidence-based agent behavior (deployed and tested)

- assessConsultation starts 95; subtracts for deterministic issues, needsStaff flags, missing draft, complaint/dispute wording; below 70 triggers structured Work consultation. It is a triage heuristic, not a probability; inspectTurn always runs and is authoritative.
- Direct Sales answers (clean verified draft, confidence >=70) call neither Work nor Supervisor. 60-second delay is untouched: NORMAL_REPLY_DEBOUNCE_SECONDS=60; no ai-queue.ts change. Early preparation remains inside the wait.
- Below 70, Sales sends a structured request to Work: conversation/customer/inbound/generation, exact question, prior messages, language/country, destination/budget, current vehicle, relevant inventory evidence, ad context, sales draft + original draft, uncertainty, business policy, information already checked and required decision. Request and structured result are stored in sales_consultations (no hidden chain-of-thought). Reply options are only seen by internal reviewers, never sent directly.
- Work returns pass/revise/hold + reason, facts, evidence, remaining_uncertainty, needs_supervisor. A valid Work revision is revalidated by inspectTurn and accepted without Supervisor. Supervisor is called when Work is unresolved/holds/asks, or Work is unavailable/failed/limit-skipped. Supervisor revision is revalidated and accepted if clean.
- Maximum two automatic correction attempts per inbound/generation (count loaded from sales_corrections, enforced while Work/Supervisor revise). No recursion. Each review reserves the existing atomic shared budget. Unavailable/skipped-limit/failed reviewer results are recorded; unresolved turns get a clear reviewBlock and hold; no fabricated pass.
- Live consultation evidence after the upgrade: 11 Work + 8 Supervisor completed calls across 18 draft decisions (several triggered by the false-positive hotfix path); 4 accepted corrections recorded. After all fixes, both recovered replies (14:37, 14:45) were confidence 95 with not_required/not_required, so zero reviewer calls.

## Conversation Quality Control Center

/admin/conversation-quality, linked in AdminShell under AI Agents and from the Sales Suite header. Owner/admin only; staff redirect to /admin. All eight tabs loaded in PTC Chrome. Rebuild 8d6b674 fixed the inspector's messages timestamp field; after that the 956 inspector rendered its full timeline and turn evidence with no query failure.

1. Quality overview — customer conversations/questions, AI responses, direct answers, Work/Supervisor consultations, accepted corrections, success rate, holds necessary/unnecessary, human assistance, unavailable/skipped reviewer count, average wait, median/P95 extra beyond 60 s, duplicates, failed/uncertain delivery, customer replies after answer, repeated customer questions. Definitions shown; range presets today/yesterday/7d/30d/custom.
2. Conversation inspector — filters customer/conversation id, country, vehicle, agent, status, mistake keyword; timeline; per-turn evidence: inferred vehicle/price, ad context, confidence, not_required/model result, issues, reviewed draft, corrections, delivery, post-delivery QA, next customer message, human intervention, escalation reason. Historical missing evidence is labelled unavailable.
3. Agent consultations — structured request context, uncertainty, decision, facts/evidence/reply.
4. Mistakes & corrections — attempts, outcomes, before/after compare; staff verdict counts; correction goes to existing AI Training approval.
5. Supervisor holds — current holds with rule classification, evidence and per-hold verdict form; release only when no unanswered message; it never sends.
6. Human assistance — staff echo counts, human-mode conversations, takeover details.
7. Response performance — accepted wait, extra beyond 60 s, decision mix, reviewer unavailable counts.
8. Customer engagement — accepted replies, customer replies after, stopped >24h observation, repeated questions with examples.

Administrator controls: mark correct/incorrect/resolved; submit correction to AI Training; request Work or Supervisor review (recorded as quality_review_requested; it does NOT immediately call a model or send anything); escalate to human; hold verdict required. All actions check owner/admin session. "Request review" is an administrator flag, not automated model execution — no claim otherwise.

## Measured model work before/after

- 13:02–14:03 UTC before: 12 draft_decision events -> Work called 12, Supervisor 11 => 23 reviewer calls /12 decisions = 1.92.
- 14:03–14:45 UTC after: 18 draft_decision events, 11 Work + 8 Supervisor completed calls => 19 calls /18 decisions = 1.06. Decision mix: 7 both model_pass, 1 Work pass + Supervisor revise, 3 Work revise accepted with no Supervisor, 7 not_required/not_required (zero reviewer calls). Seven of the Work+Supervisor pass cases were the false-positive hotfix path (blocked until deterministic rules fixed), so this is not a clean efficiency benchmark.
- After final fixes: 14:37 (956) and 14:45 (839) both confidence 95 -> not_required/not_required -> zero reviewer calls; deterministic check clean.
- Quality overview at 14:10 UTC (7d): 342 customer conversations, 1,925 questions, 1,299 AI responses, average accepted wait 298 s, median extra 4 s, P95 extra 866 s. Includes manual AI Reply Now overrides and pre-upgrade traffic; additional latency is now defined and displayed, not asserted as a historical guarantee.
- Reviewed drafts retained up to 30 days for inspection; acceptance no longer deletes them. No budget values changed.

## Tests and verification

- 713/713 offline tests pass. scripts/check-ai/79-consultation-quality.test.cjs now has 9 tests: confidence gate, direct answer with no model call, structured Work request resolves without Supervisor, Supervisor escalation + revalidation, unavailable capacity block, two-attempt cap, prior final + shipping sentence (21fe9a2), estimated total (2bd98f3), stock-code shared-title identity (5aef4c3).
- tsc --noEmit and npm run build pass for every hotfix. Initial post-deploy 70-route authenticated crawl: 70/70 HTTP 200, 0 console errors / failed requests, same 3 pre-existing React page errors. PTC Chrome visited all 8 quality tabs.
- Data actions: 11 sales_quality_verdicts rows (6 necessary, 5 unnecessary); 650/832/907 released without send; 956/839 released after fixes and recovered by watchdog, replies delivered and quality review ok. At 14:45 current supervisor_wait=5, pending=0.
- Work/consultation path was exercised live by the false-positive investigations (sales_consultations 11 work + 8 supervisor, completed). No synthetic customer message was sent.

## Post-hotfix live follow-up (14:45–14:52 UTC)

- 14:39:17–14:40:07, conversation 956 payment wording: three draft_decision records with work=model_revise, supervisor=not_required. Work supplied safer payment wording, the candidate passed inspectTurn, and reply 19197 was delivered 14:41:01 with reply_quality_review ok. This is live evidence of the Work-only correction path working without a Supervisor call. A preceding 14:38:24 candidate was blocked by the payment-risk regex matching the negated phrase "not pay us directly"; Work then rewrote the wording and the flow continued.
- At 14:42:12 the customer said "Alright". The reply attempt was correctly classified ack_only and no extra message was sent; answered_through_id=19199.
- 14:50:28–14:51:31, conversation 959 French "Bonjour ! Puis-je en savoir plus à ce sujet ?": draft_decision confidence 95 work=not_required supervisor=not_required (zero review calls), reused draft, reply 19204 delivered after 63 s, reply_quality_review ok (French reply and welcome links). This confirms the direct path on a new, ordinary conversation after all hotfixes.
- State at 14:52:01 UTC: pending_ai_reply_at none, supervisor_wait holds 5 (835,876,905,918,930), no new supervisor_waiting_for_staff event since 14:45. 

## Remaining / follow-up

- Five old holds remain necessary: 835 finance + unreadable edit; 876/905/918/930 unreadable media. Human staff must read / decide.
- Language-context issue at 955 remains documented (not fixed in this scope).
- The live false-positive bugs show why the deterministic checker must be regression-guarded on real combinations; the three exact cases now have tests. Continue to watch blocked drafts.
- Request Work/Supervisor review records only the request. No automatic background review job was added.
- No persistent monitoring after session; Hostinger cron has both workers alive and quality visibility is on demand.
