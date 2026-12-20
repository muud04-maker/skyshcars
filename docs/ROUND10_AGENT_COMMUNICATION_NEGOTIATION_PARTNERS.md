# Round 10 — three-agent communication audit, shared owner learning, shipping partner and $100 negotiation policy

## Live configuration verified
- All three agents are enabled: sales=1, supervisor=1, work=1. Policy: auto_coaching=true, auto_dispatch=true, auto_approve_high=true, supervisor_hold=false. Guidance: 32 total (27 active, 3 completed); knowledge: 6 total (5 active); partners: 2 active.
- Each agent has its own system prompt, module and API: Sales (presentation), Work (operations review/approve/escalate), Supervisor (independent governance audit). They are not one merged assistant; they share the same LLM provider but use distinct prompts, permissions and audit records.

## How they communicate (code-verified)
- Sales -> Work: runSalesAgent creates a shared workflow job (status work_review) with sales report, action and directive. runWorkAgent evaluates the SAME job, using shared workflowEvidence.
- Work -> Sales: an approved/modified directive becomes an agent_control_guidance row targeted to sales (global or customer-specific, with priority/expiry/completion conditions). The Sales prompt receives active guidance; expired/used guidance is tracked.
- Work -> Supervisor: Work escalates high-risk or unverifiable jobs to status supervisor_review. Supervisor inspects the job/reports/evidence independently, then approves (writes guidance to sales or work), rejects, or sends to human_required.
- Supervisor -> Work: a directive targeted at work is an executable task. executePendingWorkCommands claims and runs it, records the report, and verifies/completes. Supervisor can supersede previous guidance via supersede_command_id.
- Shared audit: agent_workflow_jobs, agent_workflow_events, agent_control_guidance and agent_command_history retain who said what, to whom, status and verification.
- Automation: cron/automation calls dailyWorkScan, dispatchScheduledWork, supervisorSafetyCheck and processAutomaticSupervision. The supervision queue was empty (4 processed), so the last runs being earlier than now was not a stall. Limits: work 12/day, supervisor 6/day, cooldowns 5/10 minutes.

## Fixes made so all three learn from owner handling + use all data
- Before: Sales had staffReply examples and approved knowledge, but Work/Supervisor evidence omitted them and omitted partner context. Now workflowEvidence includes: owner_sales_examples (similar staff Q->A pairs from last 180 days; fallback recent staff examples), owner_approved_knowledge (active knowledge), negotiation_policy, verified_partner_context. Their system prompts now explicitly tell them to use these for independent evaluation.
- New staff-playbook export `recentStaffReferences()` for fallback examples. Updated playbook safety wording to allow approved concession policy while forbidding copying another customer's price/vehicle.
- Added owner-approved knowledge #6 "Owner-approved negotiation & last-price policy — max $100 discount" (active, approved) with same code policy module used in Sales context notes.

## $100 negotiation / last-price policy (active)
- One discount of up to USD 100 off a specific available vehicle's listed price, only after a genuine discount/best-price/last-price request; never unprompted; once per vehicle per conversation; never discount shipping/clearance/documents/inspection; never change database/web price; after offering say it is final/last price; if pushed again hold and offer alternatives/value.
- Sales system prompt no longer says all discounts require team confirmation; it now follows this policy. Knowledge plus context note both supply it.
- Also fixed blocking bugs found by live tests: (1) a direct stock/model message never set `current` unless state existed → now sets named available vehicle; (2) SKY-… stock numbers were only parsed as old SC numeric codes in publicVehicleByStockOrUrl, extractTerms/buildFacts and matchVehicles; all three now recognize SKY- codes; (3) hardcoded English/so/ar/zh vehicle template and inventory-list branch skipped negotiation questions so the negotiation LLM path can answer.
- Verified live AI dry-run: "What is your last price for stock SKY-MXVOHB12-049G?" → listed $8,438, offered **$8,338 as final price**, mentions specs and asks next step. Exact stock 2016 Toyota RAV4 Elite Edition.

## Shipping partner data now usable by Sales AI
- Found **Enotina Xpress — 0202352479, Ghana (Tema)** in owner-sent messages in conversations 257 and 644. Added partner #2: partner_type shipping, country Ghana, service_countries [Ghana], ports [Tema], categories car+motorcycle, share_contact=true, summary, private source note.
- Verified live AI dry-run: "Do you have a shipping company in Ghana for a motorcycle to Tema?" → "Yes — for Ghana we work with Enotina Xpress, a shipping company based in Tema. They handle motorcycles too, and you can call them on 0202352479 to discuss shipping and any clearance fees." It also labels shipping estimates as approximate and team-confirmed.
- Only Enotina Xpress was found in the chat history; the existing supplier HongGuanMa has no customer summary. Additional shipping partners should be added via Admin Partners (share_contact controls whether AI may reveal contact details).

## Commits
- 7f088fa shared agent evidence + negotiation policy code + prompt changes
- 634c822 named-vehicle resolution; 47f4237 SKY stock public lookup; 5077a20 hardcoded-path bypass; a8df7b1 inventory-branch bypass; 717396f SKY stock in buildFacts/matcher
- Tests: **627 pass, 0 fail**; TypeScript + production build pass. Final report commit follows.
