# Sky Cars — Conversation Quality Upgrade (2026-12-22 evening)

This is the persistent record for the targeted follow-up assignment. It continues the Sales Suite work
recorded in SKYCARS_MASTER_HANDOVER.md and SKYCARS_PRODUCTION_STATUS.md. Scope was limited to AI
conversation quality, Supervisor holds, Sales/Work/Supervisor cooperation, the Conversation Quality
Control Center, and internal processing efficiency. Facebook, Group Reader, reports, quotations,
shipping, payments, ads, website design and infrastructure were not changed.

## Deployment

- Code commit: cb0e444cc78cd06a1ea2e6b46deccb0549660458
- Build: 01a29e0e-4631-794f-8add-5abe66fe7b67; log 2026-12-22_14-01-06_deploy.log; completed 14:03:36 UTC (22:03:36 +08), 2m21s, Node 22.
- Previous live commit/build: a2fde61 / 01a29ddc. The latest code before this round was d9d96e2.
- Fresh pre-upgrade backup: skycars_recovery/pre-conversation-quality-20261222-135723 (remote + local). db.sql.gz 418,008,259 bytes; SHA-256 fd3efdbb32a5d3fb57bedcaeafe75775ef91e036e0bffb5df10a6c287b266fef; dump tail complete; env.secure chmod600; app-last-source.tar.gz. Verified local SHA.
- New additive tables created by ensureTurns on first quality page load: sales_consultations, sales_corrections, sales_quality_verdicts. No existing table was changed or dropped.
- Production verification: 70/70 authenticated route crawl HTTP 200 after deploy; 0 console errors / failed requests; the same 3 pre-existing React hydration page errors remain. PTC Chrome visited all 8 Conversation Quality tabs; Owner report and Sales Suite still load. Worker ticks continued.

## Holds investigated

### Since the Sales Suite deployment (all supervisor_waiting_for_staff events since 12:23 UTC)

| Conversation | When | Classification | Outcome |
|---|---|---|---|
| 951 (twice) | 12:34, 12:40 | Incorrect safety detection: French space-thousand amounts and legitimate two-vehicle ad reply falsely blocked | Fixed in d9d96e2; hold cleared; delivered reply 19087 after correction |
| 952 | 12:47 | Unreadable media (unsupported inbound) | Necessary; cleared by staff, staff photos sent, later normal handling |
| 953 | 13:03 | Correctable conversation mistake: repeated introduction after a staff voice note; both reviewers said revise | Staff took over at 13:29 (human mode), so not current; new bounded auto-correction now handles this class in future |
| 956 | 13:36 | Unreadable media (unsupported inbound, unanswered) | Necessary; staff later handled the message. After a new readable message at 14:11:34 the confidence-gated answer below was produced |

### Current holds at investigation time (9) and verdicts recorded

We read every hold reason, state, and latest message context. Recorded in sales_quality_verdicts (actor quality-review-ops):

- Necessary (6): 835 (financing/installment + unreadable staff edit = human financial/policy decision), 876, 905, 918, 930, 956 (unreadable media / missing information). 956 was later cleared by staff.
- Unnecessary (3): 650 and 832 (stale “Supervisor fallback: provider/independent verification unavailable” holds from Dec 21 after the customer had already been answered; answered_through == latest_inbound, no pending); 907 (only a reaction after an answered turn; answered_through == latest_inbound, no pending).
- The three unnecessary holds were released after verifying no unanswered message: cleared paused_by/needs_staff/ai_paused_until and pending reply, without sending any historical message. Post-release: pending 0; current supervisor_wait holds = 5 — all in the necessary set (835, 876, 905, 918, 930). We did not clear the necessary holds.
- Holds reached by the new flow are deterministic issue -> Work -> Supervisor only when needed; Supervisor revise now becomes a bounded correction attempt instead of immediate hold.

## Mistakes found and corrected / avoided

1. Previous post-deploy period: wrong model year (conversation 4) - now guarded pre-send by d9d96e2 (from the previous assignment), still active.
2. Previous period: false block of a correct French two-vehicle reply (951) - fixed by space-thousand parsing + multi-vehicle validation (d9d96e2), still active.
3. Conversation 953: repetitive introduction after staff voice note; both models answered model_revise, the old gate put a Supervisor hold instead of a controlled correction. Root cause: no automatic correction loop for reviewer “revise”. New code allows at most two reviewer correction attempts per inbound/generation, revalidates the candidate with inspectTurn, then accepts or holds; persistent corrections are logged in sales_corrections. Staff had already taken over 953; no historical resend by this change.
4. Historical hold reasons that were technical rather than business: provider-fallback holds 650/832 and reaction-only hold 907 were identified and resolved as above (no messages sent).
5. Observed but not called a proven customer-facing error: conversation 955 (English conversation, customer pasted a Chinese warehouse address) detected language zh and appended Chinese welcome links to an otherwise English reply. Recorded as a language-context limitation for later; not changed in this limited scope because the reply content was correct and further language policy is a business decision.

Confidence gate root cause: the previous early review called Work and Supervisor for every early turn even when all deterministic checks passed. New assessConsultation starts at 95 and moves below the consultation threshold (70) for deterministic issues, needsStaff flags, missing draft, or complaint/dispute wording. Confidence is a triage heuristic, not a probability; it never bypasses inspectTurn.

## New agent behavior (implemented and tested)

- Straightforward verified Sales answers: no extra model calls if deterministic check passes and confidence >=70. Live evidence: conversation 956 inbound “Last price” 14:11:34 -> draft_decision confidence 95 work=not_required supervisor=not_required at 14:11:41 -> draft_checked reused=true at 14:12:36 -> reply 19167 delivered 14:12:38 (about 64 s, latest-message delay preserved) -> reply_quality_review ok. The draft offered $3,494 (listed $3,594) only after a genuine “last price” request, within the approved $100 negotiation policy.
- When confidence is <70 (issues/needsStaff/missing draft/complaint wording): Sales sends a structured request to Work (conversation, customer, inbound, generation, exact question, prior messages, language/country, destination, budget, current vehicle, inventory evidence, ad context, draft, original draft, uncertainty, business policy, checks done, required decision). The request/result is stored in sales_consultations (no hidden chain-of-thought).
- Work decides pass/revise/hold with facts, evidence, remaining uncertainty, needs_supervisor. A valid revision is revalidated with inspectTurn and accepted without a Supervisor call; Work only escalates explicitly unresolved/conflict cases. Supervisor is consulted when Work is unresolved/holds/asks, or work is unavailable.
- Supervisor can pass/hold or give a replacement reply; candidate revalidated. Maximum two automatic correction attempts per inbound/generation (attempt count loaded from sales_corrections and enforced). No recursive loops; each reviewer call reserves the existing shared budget atomically. Reviewer unavailable/skipped-limit/failed results are recorded and cause a clear reviewBlock (no send, no fabricated pass).
- 60-second delay is untouched: NORMAL_REPLY_DEBOUNCE_SECONDS=60; no change to ai-queue.ts. Early preparation happens inside the wait.

## Conversation Quality Control Center

Route: /admin/conversation-quality (AdminShell navigation under AI Agents; also linked from Sales Suite header). Owner/admin only; staff redirect to /admin. Uses existing AdminShell, Sales Suite CSS plus small quality.css. All eight tabs rendered live in PTC Chrome:

1. Quality overview — real metrics: customer conversations/questions, AI responses, direct answers, Work/Supervisor consultations, correction success rate, holds necessary/unnecessary, human assistance, unavailable reviews, average wait, average/median/P95 extra latency, duplicate dispatch checks, failed/uncertain deliveries, replies after answer, repeated customer questions. Definitions shown. Date range presets today/yesterday/7d/30d/custom.
2. Conversation inspector — filters customer/conversation id, country, vehicle, agent, status, mistake keyword; chronological message timeline; per-turn evidence (inferred vehicle/price, ad context, confidence, Work/Supervisor decision, issues, reviewed draft, correction comparisons, dispatch/wait/delivery, post-delivery QA, next customer message, human intervention, escalation reason). Historical missing data is shown as unavailable, never fabricated.
3. Agent consultations — sales_consultations list with request context, uncertainty, decision, facts/evidence, reply.
4. Mistakes & corrections — sales_corrections attempts, outcomes and before/after compare; staff verdict counts; training corrections go through existing AI Training approval.
5. Supervisor holds — all current holds with rule-based class, evidence and per-hold verdict form (necessary/unnecessary + optional release). Release refuses if unanswered messages exist.
6. Human assistance — staff echo counts, human-mode conversations, takeover details.
7. Response performance — accepted dispatch waits, extra beyond 60s, draft decision mix, unavailable/skipped reviewer counts.
8. Customer engagement — accepted replies, customer replies after answer, stopped after 24h observation window, repeated question groups with examples.

Administrator controls in the inspector: mark correct/incorrect/resolved; submit correction to the existing AI Training flow (pending approval); request Work or Supervisor review (recorded as quality_review_requested); escalate to human / takeover; view evidence. Actions require owner/admin session.

## Measured before/after model work

- Window 13:02–14:03 UTC (before): 12 draft_decision events; all invoked Work (12); Supervisor was invoked in 11 (model_pass 9/9, pass/rules 1, revise/pass 1, revise/revise 1) = 23 reviewer model calls for 12 decisions.
- After 14:03 UTC: first eligible live turn (956 “Last price”): 1 draft_decision with work=not_required, supervisor=not_required -> 0 reviewer model calls. sales_consultations count 0 (no consultation needed), deterministic checks clean. The reply went via 60s queue (64s end-to-end) with delivery success.
- This is one after-deployment observation; not a general statistical claim. The restored/staged tests cover the low-confidence path (Work resolves; Supervisor escalation; unavailable capacity; two-attempt cap).
- True performance stats require more traffic. Quality overview at 14:10 UTC (7d): 342 customer conversations, 1925 questions, 1299 AI responses, average wait 298s, median extra 4s, P95 extra 866s across accepted dispatches — includes manual AI Reply Now overrides and pre-upgrade traffic; use per-turn inspector for exact facts. Additional latency beyond the intentional delay is now defined and shown, not claimed as a historical guarantee.
- Other efficiency: reviewed drafts are retained up to 30 days for inspection (saving stopped deleting after acceptance); no extra model calls for clean turns. No budget values changed.

## Test results

- 710/710 offline tests pass (new 79-consultation-quality has 6 tests: confidence gate, direct answer no model, Work structured request resolves without Supervisor, Supervisor escalation/revalidation, unavailable capacity block, two-attempt cap). Existing 704 tests unchanged except updating the ancient expectation that every early draft would call both models (it now tests deterministic repair/no extra model call). tsc --noEmit pass; npm run build pass.
- Post-deploy authenticated 70-route crawl: 70/70 HTTP 200; same 3 pre-existing React hydration page errors, no new console errors.
- PTC Chrome /admin/conversation-quality all 8 tabs loaded; screenshots in evidence/post/conversation-quality-*.webp.
- Not tested live: an actual low-confidence Work/Supervisor consultation after deploy. It is covered by mocks/tests; the first live gated turn was high-confidence direct. Need more real traffic for field confirmation.
- Data action verification: 9 sales_quality_verdicts rows inserted (6 necessary, 3 unnecessary); 3 holds cleared; no pending afterwards; no historical message sent. The 956 conversation later received new readable message and was answered successfully.

## Remaining unresolved issues

- Five current supervisor holds are kept as necessary (835 finance + unreadable edit; 876/905/918/930 unreadable media). Human staff must read media / decide payment.
- Conversation 955 language detection (zh) append is documented as a potential quality issue; not fixed in this scope.
- "Request Work/Supervisor review" records the request in ai_agent_events; it does not immediately call a model or send a customer reply. It is an administrator flag, not an automated review; no claim otherwise.
- No persistent monitoring after session; Hostinger cron still runs both workers and the Quality visibility is on-demand.
