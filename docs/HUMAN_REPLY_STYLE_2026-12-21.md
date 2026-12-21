# Human team reply style — evidence review (21 Dec 2026)

Source: all 7,930 human-sent messages read from the production all-history stream (cursor-exported). After removing automatic vehicle templates, link blocks and staff system notes, 2,055 genuine conversational human replies were analysed.

## Measured

| measure | human conversational | latest AI replies |
| --- | --- | --- |
| median length | 28 characters | 201 characters |
| 90th percentile | 72 characters | 386 characters |
| contains a question mark | 6% | 55% |

- Warm address: "brother" appears 121 times; "Yes you can", "Good brother", "You can still grab it".
- Answer first: "We have this car", "The motorcycle you asked is available now", "This is the price".
- One next-step question: "Which city are you?", "Which port do you want us to ship?", "Do you want this motorcycle".
- Shipping in one line: "Shipping will be around $350", "Around $450", "Including customs".
- Honest limits: "Sorry we only have LHD cars", "The customs you should ask we can't confirm it but someone told me he paid $120".
- They often ask the buyer to confirm a shipping company they trust, or hand over the Ghana partner contact (Enotina Xpress 0202352479).

## Lessons now in docs/agents/SALES_PLAYBOOK.md §9–10

1. Write 1–3 short lines (usually under ~250 characters); longer only for an explicit options request.
2. Put the answer in the first sentence; no preamble.
3. At most ONE question — the next practical step.
4. Plain team voice: short sentences, no corporate wording, sparing "brother/sister".
5. Say the price simply; no markdown/headings/tables.
6. Say what we have; never bury the answer with caveats.
7. Be honest about uncertainty in one short line.
8. Never re-ask facts the customer already gave.
9. Verify shipping partner coverage by country: Ghana = Enotina Xpress (0202352479, public); Sierra Leone = Jay Cargo (Freetown, no phone recorded, team introduces). No other country has a verified named partner — do not claim one.

## Partner / agent counts confirmed on 21 Dec

- AI agents: 3 — **Sales AI, Work Agent AI, Supervisor AI** (agent_control_settings: sales=1, supervisor=1, work=1).
- Human admins: 2 — owner muud04@gmail.com; admin abdikafibaraf@gmail.com.
- Partner registry (skycars_partners): 2 records — Enotina Xpress (shipping, Ghana, Tema, phone 0202352479, phone shareable) and HongGuanMa (internal supplier, country not recorded — NOT a shipping partner, never name it to a customer).
- Additional shipping partner named by the owner in old human replies: **Jay Cargo — Sierra Leone (Freetown)** (conversation 168, 24 Oct 2026). Record added with share_contact=false because no phone number exists in the history.
- Unnamed old mentions (not verified partner records, hence not offered): partners in Nigeria (Lagos), Kenya, Ethiopia, Djibouti / Berbera port.
