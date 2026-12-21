# Round 23 — Complete server automation, shipping directory and Sales intelligence

Date: 21 Dec 2026 (Asia/Shanghai) · production: https://skyshcars.com · repo: muud04-maker/skyshcars (main)

## Status at a glance

| Requirement | Status |
| --- | --- |
| 8 owner-provided shipping contacts in registry (name, city, country, phone, capability, sharing) | **WORKING AND VERIFIED** — DB rows + 11 production ai-test scenarios |
| City → country → capability → ONE shipping partner selection | **WORKING AND VERIFIED** — ai-test all 8 examples + Cameroon/Congo/Kenya checks |
| Enotina Xpress intl number + Jay Cargo phone update | **WORKING AND VERIFIED** — `+233202352479` matches old local 0202352479; `+23230346555` saved |
| Advanced filters: transmission, fuel, steering (LHD/RHD), cc, max mileage, colour | **WORKING AND VERIFIED** — pure tests + production ai-test |
| Natural-language vehicle recognition (Prado, Fit, Z1000, budget formats) | **WORKING AND VERIFIED** (see §5) |
| Human-reply voice lessons in Sales prompt | **WORKING** — Round 22, still deployed (§6) |
| 24/7 WhatsApp on an independent server | **BLOCKED** — see §7.1. Still runs on this Windows PC. |
| Admin WhatsApp control center: QR in dashboard, start/stop/restart, failure review UI | **PARTIALLY WORKING** — existing page has status/heartbeat/runs/Refresh/Synchronize now only; new controls not built this round (§7.2) |
| Browser SSH terminal + server management | **NOT IMPLEMENTED / BLOCKED** — §7.3 |
| Automatic posting pipeline end-to-end changes | **EXISTING, NOT RE-VERIFIED THIS ROUND** — no pipeline code changed (§4.4) |
| Inventory audit (read-only) | **DONE** — §4; no bulk data changes, no invented specs |
| Costs | **0 new cost** — no VPS or paid service purchased |

## 1. Production architecture (as inspected)

- **Website / admin**: Next.js 16.4.6 Web App on Hostinger Business Web Hosting, Node 22.24.0 runtime (`nodejs/server.js`), GitHub main auto-deployed (hPanel → Deployments; each push becomes a new version ~2–5 min later).
- **Database**: MySQL `u110431207_skycars_full` on Hostinger; tables `vehicles`, `vehicle_media`, `messages`, `conversations`, `customers`, `skycars_partners`, `ai_knowledge`, `agent_control_*`, etc.
- **Cron**: Hostinger cron job **SM4RbxuuH2** runs every minute: `/opt/alt/alt-nodejs22/root/bin/node --env-file=…/hbuilds/config/.env …/current/nodejs/public/tools/skycars-cron.mjs` → GET `/api/cron/ai-replies` + `/api/cron/automation` with `AUTOMATION_CRON_SECRET`. A second phone-group reader job is NOT present.
- **Sales AI**: DeepSeek `chat/completions` (deepseek-flash) in `src/lib/ai.ts`; deterministic inventory rules in `src/lib/ai-rules/*`; answers via WhatsApp Cloud API. Human takeover / reply watchdog / auto-supervision remain in place.
- **Agents**: three enabled in `agent_control_settings` — **Sales AI**, **Work Agent AI**, **Supervisor AI**; 2 admins (`muud04@gmail.com` owner, `abdikafibaraf@gmail.com` admin).
- **WhatsApp Group Reader**: Node 22 + whatsapp-web.js + Chrome (whatsapp-web.js LocalAuth session) running on the owner's **Windows PC**; heartbeat/ingest to `https://skyshcars.com/api/bridge/whatsapp-group` with `x-sky-secret: WHATSAPP_SERVICE_SECRET`. State in `C:\Users\muud_\skycars_recovery\group-reader-state`; source `tools/whatsapp-group-bridge/`. It reads only authorized group "Sky cars motorcycles" and the authorized supplier contact Dr Mohamud. It never sends WhatsApp messages.
- **Other connected systems** (unchanged): WhatsApp Business Cloud API, Facebook organic publisher, Facebook Messenger, Telegram integration, customer memory, ad campaign awareness, human takeover, all-history export, FX rates.
- **SSH**: Hostinger SSH 185.232.14.56:65002 user u110431207; a dedicated ed25519 key was added in hPanel as `skycars-agent-2026-12-21` (local private key `C:\Users\muud_\.ssh\skycars_hostinger`, never in Git). Used only for admin/DB work.

## 2. Files changed in Round 23

- `src/lib/partners.ts`
  - **Fixed an existing bug**: the UPDATE in `savePartner` passed 21 bound values for 20 placeholders, so edits to an existing partner were silently not saved while the API still replied `{ok:true}`. Now `[...values.slice(0,-1),actor,id]` → existing partner edits persist (verified: Enotina + Jay Cargo).
  - New `shippingPartnerContextForSales(query,{category})`: city-first, then country selection; returns at most ONE partner; asks the city when a country has several (Cameroon), asks which Congo for bare “Congo”; handles country aliases (DRC, DR Congo, Brazzaville, etc.).
- `src/lib/ai.ts`: Sales prompt now uses `shippingPartnerContextForSales` and includes known slots + customer country in the query.
- `src/lib/agent-workflow.ts`: Work/Supervisor evidence uses the same partner selection (no default “Ghana Tema” query).
- `docs/agents/SALES_PLAYBOOK.md` §10: replaced with all 8 contacts table and selection rules.
- `src/lib/ai-rules/inventory-intent.ts`: added `minCc/maxCc` (±15% window from “300cc”), `steering` (LHD/RHD incl. “not left-hand-drive” → RHD), `transmission`, `fuel` (gasoline→petrol, ev→electric), `maxMileage`, `color`; applied them on all intents; `hasFilter` now includes them; zero-match wording says “matching those requirements”. `transmissionMatches` accepts automatic/auto/CVT/DCT/AMT/dual-clutch, `engineCc` reads cc or litre from engine/trim/model.
- `src/lib/ai-rules/match.ts`: added price/comparison stopwords (under, over, below, above, less, more, than, around, between, max, min, maximum, minimum) so they never become a missing model name (before: “Honda Fit Under”).
- Tests: new `scripts/check-ai/75-advanced-vehicle-filters.test.cjs`; extended `74-partner-knowledge-and-human-voice.test.cjs`; updated source assertions in `56` and `66`; previous `31` cursor assertion.

### Database changes (Round 23)

- `skycars_partners`: 6 new shipping contacts added (ids 4–9); ids 2 (Enotina Xpress) and 3 (Jay Cargo) updated via the fixed API. All share_contact=1, active=1, categories ["car","motorcycle"], service_countries=[country], private_notes state **owner-provided 21 Dec 2026 · independent verification pending · WhatsApp availability not confirmed**. verified_at is set by savePartner to the owner-provided date.
- Round 22 clean-up (still in force): 391 duplicate “Verified partner coverage” rows inactive, 1 active row updated with Enotina + Jay Cargo.
- **Backup before/after**: `/home/u110431207/skycars_recovery/round23_partners_knowledge_backup.sql` (294 564 bytes, mysqldump of `skycars_partners` + `ai_knowledge`). Restore: mysql -h $DB_HOST -u $DB_USER -p $DB_NAME < round23_partners_knowledge_backup.sql.
- No vehicle inventory row was modified in this round — see inventory audit.

## 3. Verified shipping partner directory (owner-provided, approved for customer sharing)

| City | Country | Contact | Phone (international) |
| --- | --- | --- | --- |
| Buea | Cameroon | Mr. Dudu | +237670045958 |
| Douala | Cameroon | shipping contact (name not provided) | +237678155856 |
| Pointe-Noire | Republic of the Congo | shipping contact (name not provided) | +242069008251 |
| Kinshasa | Democratic Republic of the Congo | shipping contact (name not provided) | +243993072778 |
| Libreville | Gabon | shipping contact (name not provided) | +24174062252 |
| (not provided) | Nigeria | Gibrima | +234906965844 |
| Freetown | Sierra Leone | Jay Cargo | +23230346555 |
| Tema | Ghana | Enotina Xpress | +233202352479 |

- Enotina Xpress: old local number **0202352479** → **+233202352479** matches exactly (0 20 235 2479 → +233 20 235 2479). Tema, Ghana. Existing record preserved, id 2.
- Jay Cargo: existing id 3 updated (phone + Freetown = Sierra Leone, share_contact now true; no duplicate).
- All 8 cover cars and motorcycles. Telephone numbers; WhatsApp availability NOT confirmed. Independent verification pending — agents are told not to guarantee prices/services/legitimacy/delivery dates and to tell the customer to confirm directly.
- Unnamed contacts use descriptive record names (`Pointe-Noire shipping contact` etc.) — **no company name was invented**.

### Selection priority implemented

city → country → coverage → capability → availability/verification. **One partner at a time.**

Production ai-test verification (all passed):

| Customer message | Answer |
| --- | --- |
| Buea, Cameroon | Mr. Dudu +237670045958 |
| Douala, Cameroon | +237678155856 |
| Pointe-Noire, Republic of the Congo | +242069008251 |
| Kinshasa, Democratic Republic of the Congo | +243993072778 |
| Libreville, Gabon | +24174062252 |
| Nigeria | Gibrima +234906965844 |
| Freetown, Sierra Leone | Jay Cargo +23230346555 |
| Tema, Ghana | Enotina Xpress +233202352479 |
| Cameroon (city unknown) | asks “which city are you in — Douala or Buea?” |
| “Congo” only | asks Republic of the Congo (Brazzaville/Pointe-Noire) or DRC (Kinshasa) |
| Kenya | no partner named; team will confirm shipping |

## 4. Inventory audit and advanced filtering

### 4.1 Live inventory totals (21 Dec, ~10:10 UTC)

- **535 total vehicles**: available 274, sold 233, hidden 21, pending_verification 7.
- **274 AI-enabled available**: cars 215, motorcycles 54, trucks 4, machinery 1.
- ~895 customers; 274 available with price; 16 available without approved photo

### 4.2 Data-quality coverage among the 274 available

| field | missing / unknown |
| --- | --- |
| transmission | 59 null |
| fuel_type | 20 null |
| steering | 40 unknown |
| color | 146 null |
| mileage_km | 126 null |
| engine | 23 null |
| model_year | 4 null |
| drivetrain | 256 null (only 4WD 12, 2WD 4, XWD 1, 1 descriptive) |
| vehicle_condition | 274 null (no values) |
| body type / seating / drive-type columns | do not exist in `vehicles` (no body_type/seats/drive_type) |

No value was guessed. Unverified fields never satisfy a filter (e.g. steering='unknown' fails an LHD/RHD filter). No bulk inventory edit was made because the evidence is incomplete; originals untouched. Existing `matchesBodyType` text heuristics still exists only for words that really appear in model/trim text.

### 4.3 Filters now implemented (inventory-intent + filterInventory)

- existing: brand (multi-brand), model narrowing, category (car/motorcycle/machinery), bodyType, min/max price, min/max year, transmission, fuel.
- new: **engine cc window** (±15% around “300cc”), **steering LHD/RHD** (incl. “not left-hand-drive” → RHD), **transmission** for all intents with CVT/DCT/AMT/auto accepted as automatic, **fuel** (petrol/gasoline, diesel, hybrid, electric/EV), **max mileage** (“under 90 000 km”, “50k km max”), **colour**.
- Existing budget parser: $2000, 1800us, 2k, 10 000, ranges.
- Not implemented: seating capacity, drive type, body style semantics for motorcycles (scooter/sport/touring/cruiser/adventure/off-road), `status` search (available/reserved/sold) in Sales; `vehicles` has no data for these.

### 4.4 Verified ai-test (after deploy 13671a8)

| Message | Result |
| --- | --- |
| Do you have a Toyota Prado? | 3 real Toyota Prado |
| I want a Honda Fit under $3,000 | no Honda Fit in stock now; offers real Honda alternatives in budget |
| Show me a Kawasaki Z1000 | 3 Z1000 |
| I need a 300cc automatic motorcycle | no motorcycles matching those requirements (honest zero) |
| My budget is 2k | 7 matches |
| I have 10 000 dollars | 223 matches |
| I need a left-hand-drive Toyota | 21 Toyota (LHD only) |
| Show me automatic cars between $4,000 and $6,000 | 48 automatic cars |
| I want an electric car | 12 electric cars |
| I want a black automatic car under 10000 | 16 cars |
| Do you have a Toyota Wish? | honest not-in-stock + alternatives |

Known gap: “Honda Fit under $3,000” cannot infer car-only category from that wording, so the alternatives shown can be Honda motorcycles. No zero-match behaviour claims a match.

### 4.5 Automatic posting pipeline

Existing pipeline (WhatsApp group/Dr Mohamud → bridge import → group-import → vehicle → AI enabled → website / Facebook organic) is unchanged since Round 20/21. It was not re-tested end to end this round because the Group Reader remains on the Windows PC (see §7). Paid Facebook ad campaigns were not touched.

## 5. Natural-language recognition

Above Round 23 tests prove: model names without stock numbers (Prado, Z1000, Honda Fit), budget phrases, vehicle/powertrain words, multi-word brand labels. Round 21 fixed false “not in stock” contradictions, cross-word photo match (Honda Fit inside “picture of it”), dirty brand labels and budget variants. Conversation context / “that one” / advertised vehicles logic unchanged from previous rounds. Unknown spec never matches.

## 6. Human-reply lessons (Round 22, still live)

7,930 human messages (2,055 conversational) analysed: median 28 chars vs AI 201; question marks 6% vs 55%. §9 SALES_PLAYBOOK: 1–3 short lines, answer first, one question, plain team tone, no markdown. Evidence: `docs/HUMAN_REPLY_STYLE_2026-12-21.md`.

## 7. WhatsApp automation, control centre and SSH — honest status

### 7.1 24/7 independent server — **BLOCKED**

Hostinger Business shared hosting cannot run WhatsApp Web. Round 22 attempt already proved: Node 22 + Chrome 156 installed; 2 missing libs installed; DevTools pipe works; example.com loads — but web.whatsapp.com navigation times out (>120 s) with both migrated (Windows) session and a fresh profile; IPv4 host-resolver override also failed. This was cleaned up. No VPS exists on the Hostinger account (its VPS page is a purchase page).

**No purchase was made.** To finish this requirement the owner must approve/buy an independent VPS (Ubuntu 22.04/24.04, ≥2GB RAM): deploy `tools/whatsapp-group-bridge/vps/` systemd unit there, set WHATSAPP_SERVICE_SECRET + STATE_DIR, scan QR once (via SSH tunnel or after adding a QR relay), stop Windows bridge. Until then the bridge stays on Windows: **online** (account 8615778025441@c.us, heartbeat every minute, 4 visible groups, 1 authorized), with local 60s watchdog + Startup shortcut from Round 22. I did **not** claim PC-independence.

### 7.2 WhatsApp control centre — **PARTIALLY WORKING (existing)**

Existing `/admin/group-reader` shows: ONLINE/OFFLINE, account, visible groups, bridge version, last heartbeat, last successful sync, next scheduled sync, authorized groups enable/disable, pending change approvals stats, recent sync runs, and has working **Synchronize now** (request id confirmed claimed by bridge), **Refresh** (10-s auto reload), Backfill. This round added no UI. Still missing: QR display inside admin, start/stop/restart service, reconnect, failed-jobs list/retry button, logs viewer, source management extended, disconnect WhatsApp, uptime, last message, total messages processed, vehicles imported, posts, pending ads, latest errors.

### 7.3 SSH terminal / server management — **NOT IMPLEMENTED**

Not built this round. No server-side credential store/gateway, no owner-only interactive terminal, no CPU/memory page. Existing SSH access is via the dedicated local key (not exposed in frontend). Do not treat this as delivered.

### 7.4 Tests to still run by owner on a real server

QR login, crash recovery, reboot recovery, session continuity — all untested because no independent server exists.

## 8. Tests, build, deployment

- `npx tsc --noEmit` → exit 0.
- `npm run build` → exit 0 after both code commits.
- `npm run check:ai` → **657 tests, 657 pass, 0 fail** (after this report is present).
- Commits pushed to main: **cccb952** (owner-provided directory + city-first selection) · **13671a8** (advanced filters) · this report (following commit). hPanel showed cccb952 Completed/Current; 13671a8 production verified by ai-test (300cc → honest zero at 10:12:15Z; all filter probes after that).
- DB backup: ~/skycars_recovery/round23_partners_knowledge_backup.sql.

## 9. Remaining limitations

- No independent persistent server → 24/7 automation still depends on this PC; VPS purchase requires approval (cost unknown; Hostinger VPS starts from its listed KVM product page).
- Admin control centre expansion and SSH terminal not built (see §7.2–7.3).
- Vehicle DB lacks body_type, seating, drive_type columns and most conditions → those filters cannot be implemented truthfully without data collection; don't claim otherwise.
- Motorcycle style categories (scooter/sport/touring/cruiser/adventure/off-road) not derived; would need verified data.
- “Honda Fit under $3,000” alternatives can be motorcycles; category inference for a car model name is imperfect.
- Human “owner-provided” contacts have independent verification pending (not called to confirm). WhatsApp availability not confirmed.
- No inventory bulk edits or normalization performed (only read-only audit) so no risk of invented specs; future normalization needs backup + evidence.

## 10. How to use / rollback

- Shipping Partners: https://skyshcars.com/admin/partners — 8 active shipping contacts; `share_contact` = 1; edit fields + private notes; all owner-provided pending verification. Row 1 HongGuanMa is internal supplier — never share.
- Group Reader: https://skyshcars.com/admin/group-reader (Synchronize now, Refresh, run history).
- Rollback DB: use the backup above (`mysql … < round23_partners_knowledge_backup.sql`). Code rollback: git revert 13671a8 cccb952 or hPanel → Deployments → Roll back.
- Keep the Windows PC on for now; watchdog at tools/whatsapp-group-bridge/watchdog.ps1 + Startup shortcut SkyCarsGroupReaderWatchdog.vbs start/restart the bridge.
