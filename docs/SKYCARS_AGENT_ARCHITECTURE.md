# Sky Cars Agent Architecture (after Sales Suite integration)

Updated: 2026-12-22 (Asia/Shanghai). This describes the code paths that exist; live behaviour still needs normal human oversight.

## Hierarchy (policy, not independent bots)

~~~
HUMAN ADMINISTRATOR  (final authority, owner/admin; human_administrator commands)
        |
        v
SUPERVISOR AI      - review/oversight, may hold a conversation for staff, corrective instruction
        |
        v
WORK AGENT AI      - customer-specific plan, checks price/vehicle/photos, may revise Sales draft
        |
        v
SALES AI           - composes the customer-facing reply; may only send via the single reply engine
        |
        v
CUSTOMER
~~~

All three AI roles read the same shared conversation evidence: the last messages and roles, slots (destination, budget, category, transaxle etc.), current vehicle, referral context, customer history/memory, AI catalog, active ads and business policy. They do not have separate customer databases.

## Key files

- src/lib/ai-rules/engine-core.ts - the ONE reply engine; deterministic gates, lock, send-once boundary. No direct network/DB.
- src/lib/sales-engine.ts - production dependency wiring for the engine (DB reads, WhatsApp/Messenger sends, photo sending, memory, guidance verification).
- src/lib/turn-oversight.ts - NEW: prepare/review/compose gate; ensureTurns(); validTurn(); reserveSend(); finishSend(); afterAccepted(); reviewedReply().
- src/lib/ai-rules/turn-review.ts - NEW deterministic turn inspection (price/vehicle/photo/freight/payment authority checks, shortPrice()).
- src/lib/ai-queue-worker.ts - processDueAiReplies(), preparePendingReply(), recoverDrafts(); 60s queue and bounded retries.
- src/lib/sales-compose.ts / src/lib/ai.ts - Sales compose and model prompt path.
- src/lib/automatic-supervision.ts - existing supervision queue; reserveReview() is the shared atomic daily cap/cooldown quota.
- src/lib/agent-control.ts - persistent guidance/commands, authority ordering, evidence callbacks.
- src/lib/conversation-state.ts - per-chat state: current vehicle, slots, answered_through_id, pending_ai_reply_at, pending_generation, pending_attempts, paused_by, needs_staff.
- src/lib/agent-workflow.ts - workflow jobs/events; used by Agent room and oversight.
- src/app/api/cron/ai-replies/route.ts - owns processDueAiReplies, processReplyWatchdog, recoverDrafts, processAutomaticSupervision; ticks sc_ticks after response.
- src/app/api/cron/automation/route.ts - campaigns, publications reconciliation, daily work scan, automatic supervision, verified-contact batches, supervisor safety/dispatch; ticks sc_ticks after response. It no longer calls processDueAiReplies (duplicate removed).
- src/lib/suite-monitor.ts - tick(worker): upsert sc_ticks; optional owner digest only when SC_OWNER_REPORT=enabled (off in production).
- src/app/admin/ai-agents/oversight/page.tsx - read-only oversight dashboard (owner/admin only).

## Reply flow with the fixed 60-second delay

1. Inbound WhatsApp/Messenger webhook persists the message and calls scheduleAiReply(conversation, REPLY_DEBOUNCE_SECONDS, ...). src/lib/ai-rules/ai-queue.ts still sets NORMAL_REPLY_DELAY_SECONDS = 60. New message -> pending_ai_reply_at = NOW()+60s and a fresh pending_generation (random UUID; reply-watchdog prefix is preserved for forced watchdog queues). This resets the deadline.
2. after() in the webhook sleeps ~6s then calls preparePendingReply(conversation). It runs runReplyEngine(..., {prepareOnly:true, generation}) which composes and can run early review but returns before any reserve/send. It never sends.
3. The per-minute /api/cron/ai-replies endpoint calls recoverDrafts() (ensureTurns, prune one-day-old reviews, pick pending turns that missed early prep); its processDueAiReplies drains only due rows. Watchdog also runs. An early review is persisted in sales_turn_reviews only while the same generation is valid.
4. At deadline runEngine locks the chat (tryLock), gathers the burst, revalidates turn state (fresh customer message invalidates the earlier draft), composes or reuses a matching fingerprint draft. reviewedReply() uses local inspectTurn checks and (when allowed) Work and Supervisor model reviews; a Work revision needs Supervisor pass and must still pass local checks. Rules-only review is allowed.
5. reserveSend(conversation_id,inbound_id,token,generation) performs validTurn again (mode ai/both, not archived, not supervisor_wait, latest inbound = last, no outbound after it, pending due) and inserts sales_dispatch (sending) BEFORE send. A second runner cannot get the reservation.
6. sendText -> on acknowledgement finishSend(accepted) -> markAnswered (after acceptance now) -> storeOutbound -> guidance verification -> optional photos. Photos re-check mode/hold before each image and failures flag staff without replaying the text.
7. Any newer customer message or a staff takeover during compose causes a skip and release of the welcome claim. After sending, the worker settles pending with the validated generation (no stale generation can clear a newer queue entry).
8. Definite rejected sends: status rejected and retry up to 3 attempts (60s later, attempts counted). Timeout/5xx/missing-ack/exception after acceptance = uncertain: sales_dispatch stays uncertain, staff is flagged, pending cleared, no automatic retry. A failed delivery status (Meta status failed) sets delivery_failed + staff flag.
9. Supervisor holds: reviewedReply can call markSupervisorWaitingForStaff (paused_by supervisor_wait); runEngine refuses on state.blocked and validTurn fails -> no send until staff resolves using the existing return-to-AI control. New messages do not bypass a supervisor hold.

### Delay guarantee and what is NOT guaranteed

- The code sends nothing before the latest inbound deadline (validTurn requires pending_ai_reply_at<=NOW for final send; prepareOnly has no send branch). It cannot promise wall-clock exactly 60.000s: cron timing, lock, model latency can add time after the 60s window. Early prep is deliberately inside the 60s and consumes provider calls but does not shorten the wait.
- Website chat and explicit staff manual replies keep existing timing. Only WhatsApp/Messenger go through this queue.
- Follow-up: existing one-week follow-up policy and consent/opt-out checks are unchanged. No new follow-up schedule was added by the Sales Suite.

## Review and budgets (new)

- inspectTurn() flags stock_request, payment_or_reservation, unit_unavailable, photo_mismatch, unexpected_vehicle, identity_conflict, unknown_stock, ambiguous_vehicle, unbound_price, price_mismatch, listing_changed.
- reviewedReply() computes a fingerprint over compose inputs + commands + plan + prior messages + ads + policy + state + cars + playbooks. A saved draft is reused only within 5 minutes and while the fingerprint matches (price/catalog/state changes force a new composition).
- Early pass may call Work then Supervisor (callAgentJson timeout 9s); it will hold on Supervisor hold, on Work hold without supervisor, or Supervisor revise. A Work revision only replaces text after Supervisor pass AND local re-inspection passes.
- Budgets are atomic through reserveReview(role,minutes,cap) -> one conditional UPDATE on agent_supervision_state (count+cooldown). Counts/caps come from agent_work_policy (work 500/day, supervisor 300/day observed on 2026-12-22) with env fallback. The default 12/6 env values are lower but the DB policy takes precedence as before. No budget/policy value was changed in this deployment.
- Model decisions are labelled separately in oversight (model_*, rules). Rules-only means local checks ran, not semantic correctness.

## Command lifecycle and evidence

- Existing authoritative records remain in agent_control_guidance (+ history); statuses include active, applied, completed, rejected, revoked, superseded, expired (legacy); history entries include validated. Newer higher-authority commands can supersede; priority ordering is human_administrator < supervisor < work < sales.
- Scope is global, customer, or conversation. activeAgentGuidance(sales,{conversationId}) only returns applicable scoped commands, authority ordered. Customer text is evidence, never authority.
- Sales guidance consumed only after a successful accepted reply: reviewedReply sets d.guidanceIds only when a model actually used the guidance; afterAccepted marks guidance applied with the returned message id; storeOutbound then calls verifyAppliedGuidance for evidence. There is no proof of semantic application - it records the relationship for human review.
- Work commands execute through executePendingWorkCommands with commandRecord (validated/applied/completed/failed), and completion requires the recorded result. Failed Work commands create supervisor-review jobs. On interruption, applied task commands older than 10 minutes are retried safely.
- The new dispatch ledger is per (conversation_id, inbound_id); reserve is conditional INSERT IGNORE, existing non-rejected row blocks resend. That prevents repeated processing from duplicating sends.

## Oversight UI

- /admin/ai-agents/oversight: 24h dispatch stats (accepted/uncertain/avg accepted latency), queue/overdue/supervisor holds, model decisions and rules events from ai_agent_events (draft_prepared/draft_checked/draft_blocked/draft_decision/draft_rules_only/delivery_uncertain/draft_error), roles/policy, playbooks loaded, configured credential booleans, qualification bands, unresolved dispatch list with chat links.
- /admin/sales-suite?tab=health: sc_ticks check-ins for ai-replies and automation, overdue replies, publishing exceptions, config presence, DB size, digest state.
- Agent room: workflow jobs and ai_agent_events only; no fixture/demo rows are written to production.

## Hierarchy-specific boundaries preserved

- Supervisor and Work never send directly to customers; only the Sales reply path can send after checks and dispatch reservation.
- Human administrator decisions outrank Supervisor; no agent may authorise payments, deposits, reservations, refunds or guarantees.
- Owner-visible warnings: rules-only reviews on sensitive turns are labelled; staff review remains required for unresolved cases, holds, uncertain deliveries.
- No autonomous ad creation/spend: ai_ad_campaigns is read for context; sc_spend is manually typed by owner/admin only.
