# Round 22 — 21 Dec 2026: agent/partner counts, human-reply lessons, group reader always-on work

## 1. Confirmed counts (production DB, 09:33 UTC)

- **3 AI agents**, all enabled: **Sales AI**, **Work Agent AI**, **Supervisor AI** (`agent_control_settings`: sales=1, work=1, supervisor=1).
- **2 human administrators**: owner `muud04@gmail.com` (role owner, active) and `abdikafibaraf@gmail.com` (role admin, active).
- **Partner registry has 3 rows**:
  - **Enotina Xpress** — shipping — **Ghana** (Tema) — phone **0202352479** — categories car + motorcycle — share_contact = true. This is the only shipping partner phone approved to give to customers.
  - **Jay Cargo** — shipping — **Sierra Leone** (Freetown) — no phone recorded — share_contact = false (team makes the introduction). Recovered from the owner's own human replies (conv 168, 24 Oct 2026: “The partners name is jay cargo ... they help us deliver and ship cargo to sierra leone”).
  - **HongGuanMa** — supplier (internal only, country not recorded) — never a shipping partner, never mention to customers.
- Old human chats also mention unnamed partners in Nigeria (Lagos), Kenya, Ethiopia and Djibouti/Berbera — no names or verified records, so the agent must say the team will confirm, not claim them.
- Production metrics at check: 274 available vehicles, 895 customers, 811 Sales AI replies in 7d. All three agents remain enabled.

### What the agent now says

- Ghana: “for Ghana we work with Enotina Xpress in Tema. You can call them on 0202352479 to discuss shipping and possible clearance fees…” (ai-test verified).
- Sierra Leone: “Yes, we work with Jay Cargo for shipping to Sierra Leone (Freetown) — our team makes the introduction for you.” (ai-test verified).
- Nigeria: “we don't have a verified shipping partner on file yet… the team will confirm…” (ai-test verified).

## 2. Human reply style — learned and wired into the live Sales prompt

Read all **7,930 human-sent messages** via the production all-history stream. After removing automatic vehicle templates and link blocks: **2,055 genuine conversational human replies**.

| measure | human conversational | latest AI replies |
| --- | --- | --- |
| median length | 28 chars | 201 chars |
| 90th percentile | 72 chars | 386 chars |
| contains a question mark | 6% | 55% |

Lessons: answer first in one short sentence; warm plain language (“brother” 121×); one practical next question; give one-line shipping estimates; be honest when unsure (“Sorry we only have LHD cars”).

- Added **SALES_PLAYBOOK.md §9 Human team voice** — 1–3 short lines (usually ≤250 chars), answer in the first sentence, at most one question, no markdown, plain team voice, state what we have, never re-ask known facts.
- Added **§10 Verified shipping partner directory** — Ghana = Enotina Xpress 0202352479 (shareable); Sierra Leone = Jay Cargo (team introduces, no phone); no claim of partners for other countries; HongGuanMa internal only.
- Evidence document: `docs/HUMAN_REPLY_STYLE_2026-12-21.md`.
- Partner `Jay Cargo` added via /api/admin/partners (id 3); Enotina unchanged.

## 3. Duplicate partner knowledge storm — fixed

- The automatic-supervisor had been writing **“Verified partner coverage”** every minute. 392 copies existed, because the lookup filtered `source='work_verified_partner_sync'` while `createInstruction` always stores `source='ai_training_center'`. Affected both speed and prompt quality.
- `src/lib/agents/work-agent.ts`: lookup is now by `title='Verified partner coverage' AND scope='shipping' AND active=1` → no duplicates ever again (same content = no-op).
- Cleaned DB: 391 duplicate rows deactivated (status='inactive'), **one active row remains (id 399)** and was updated to include both Enotina Xpress (Ghana) and Jay Cargo (Sierra Leone). Duplicate count stable after deploy (392 total, 1 active).

## 4. WhatsApp group automation — what was attempted on Hostinger and the actual result

I tried moving the WhatsApp Web bridge to the Hostinger Business account via real SSH (host 185.232.14.56:65002, user u110431207; added a dedicated ed25519 key to hPanel). Result after full setup:

1. Uploaded the bridge + installed its npm deps on Hostinger (Node 22.24.0), downloaded Chrome 156 (679 MB), installed 2 missing libs (libatk-bridge-2.0.so.0, libatspi.so.0 extracted from AlmaLinux 8 RPMs), enabled Chromium sandbox-disable + DevTools pipe (localhost WebSocket is blocked there) + chrome-headless-shell → **Chrome runs, example.com loads**.
2. Migrated the WhatsApp session (123 MB compressed) → bridge started with checkpoint, authorized group and supplier contact, but stayed in **starting**. Direct probe: **navigation to web.whatsapp.com times out >120 s even with a fresh profile**, both with host-resolver override to the IPv4 CDN and full Chrome. So WhatsApp Web cannot be driven from this shared Hostinger account (likely network/CPU restriction).
3. **Rolled back cleanly**: removed all Hostinger test files (session copy included). No Hostinger production change from this attempt. The bridge `server.js` keeps the optional `PUPPETEER_PIPE`, `PUPPETEER_HEADLESS=shell`, `--no-zygote` switches (defaults unchanged for Windows).
4. **Local bridge restored**: started 17:24 CST; **ONLINE** — account 8615778025441@c.us, 4 visible groups, 1 authorized group (Sky cars motorcycles), heartbeat every minute (09:34:28Z latest), no lastError.
5. **Website refresh works**: Admin → Group Reader → “Synchronize now” created request id 043d6a93…; the local bridge claimed it at 09:34:28Z and logged “Manual synchronization requested through Admin; catching up recent group messages.” The page also has its own Refresh button (10-second auto reload).
6. **Always-on protection added locally** (no admin rights so Task Scheduler was denied): `tools/whatsapp-group-bridge/watchdog.ps1` runs every 60 s and restarts the bridge if the node process dies; `SkyCarsGroupReaderWatchdog.vbs` placed in the user Startup folder so it starts at every Windows logon. Two watchdog PowerShell processes verified alive.

**Remaining blocker for true 24/7:** the automation still runs on this Windows PC because Hostinger Business shared hosting cannot run WhatsApp Web. For PC-independent 24h operation a VPS is needed — Hostinger's VPS page is only a purchase page (no VPS owned). No purchase was made; acquiring one needs owner approval. Until then: keep this PC on and logged in (watchdog + startup shortcut now cover crashes/logons).

## 5. Verification & deployment

- `npx tsc --noEmit` → exit 0. `npm run build` → exit 0 (normal danger-full-access build).
- **651 tests, 651 pass, 0 fail** (added 74-partner-knowledge-and-human-voice.test.cjs; updated 31-history-integration cursor assertion).
- Commit **d0bdaf5** — “Fix partner knowledge duplicate storm; add human-voice and shipping partner guidance; bridge pipe mode” — pushed to main and **deployed successfully at 17:28:45** (hPanel Deployments: Completed, Current).
- Round 21 work (193bfdf, 414bbe3, 8298a51, 3a83d4c) already live; all-history cursor now paginates correctly.
