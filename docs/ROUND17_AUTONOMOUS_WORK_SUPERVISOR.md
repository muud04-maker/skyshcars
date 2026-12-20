# Round 17 — Work + Supervisor now operate the continuous quality loop

## Owner request
“I want the work agent and supervisor to do the job same as you doing and they do everything and correct everything immediately.”

## What was changed
- Issued owner standing orders #65 (Work) and #66 (Supervisor), priority 100, global and persistent. Work must act as continuous quality manager: on every quality review, PASS a correct reply without new guidance; for a real defect, immediately create one customer-specific Sales correction using verified facts; escalate conflicts to Supervisor. Supervisor must independently verify Work/Sales, issue direct corrections, supersede wrong commands, and reverse a bad Work pass. Routine factual corrections no longer wait for owner approval.
- Set Work and Supervisor cooldowns to **0 minutes**, daily caps **100 each**. They can now run on every per-minute cron tick.
- New automatic per-reply gate: after each successful Sales AI reply, sales-engine emits `reply_quality_review` with the customer message and the sent reply. Work reviews it as a quality job. Passing reviews return `decision:"reject"` = **QA PASS** and create no guidance. A real defect creates a customer-specific Work directive; unverifiable facts escalate to Supervisor. Per-conversation hourly dedupe is skipped for this event so each reply is audited.
- Fixed two false-positive detectors exposed by the loop: (a) `2000-3000` was treated as model year 2000 (wrong guidance #63), now budget ranges are stripped before year checks; (b) the stock-price contradiction checker compared every $ amount in a multi-listing reply to A508, so correct alternative R6 prices triggered a false alarm (#67). It now compares only the amount nearest each stock number, with a regression test for the real multi-listing reply.
- Cleaned 43 stale/incorrect active Work/Supervisor global directives that were crowding Sales (old backlog counts, wrong-scope conversation instructions). Revoked #63, #64, #67, #69 and #70; #64 was already failed. Kept owner correction #60 and the valid Work photo-context correction #68.

## Live evidence
- First quality job #30 (conv766) = QA PASS, no guidance.
- #31 (conv775) = QA PASS; #32 (conv776) = QA PASS; #33 (conv777) = QA PASS.
- Work caught the real photo-context failure on conv770 (Mohamed sent Yamaha MT-07 photos, Sales replied with generic Kawasaki list): active Work command #68 now requires acknowledging the bike and asking whether he wants to buy a similar bike, sell/trade or source parts. We also sent him that correction.
- Manual verification: conv766’s location + ZMW reply triggered `reply_quality_review` and Work reviewed it. Everything above was produced by the live cron/queue, not by manual analysis.
- Tests 635 pass / 0 fail; build pass; commits 16aa098 and e09cd25.
