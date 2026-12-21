# Round 20 — Group reader restored, new group photos auto-published, historical chats corrected

## Root causes fixed for the new group photo not publishing
1. **Detached Puppeteer Frame**. The WhatsApp bridge stayed “online” but catch-up failed every cycle since 16:35 UTC with “Attempted to use detached Frame …”. The group reader was not seeing new messages at all. Added `recoverDetachedFrame()` in `tools/whatsapp-group-bridge/server.js`: on detached error it reloads the WhatsApp Web page, waits for WWebJS, reconnects and retries sync. Timer registration is now idempotent (no duplicate intervals on repeated ready).
2. **Windows EPERM on checkpoint rename**. After the frame recovery, catch-up processed 41 messages but failed with `EPERM: rename checkpoint.json.tmp -> checkpoint.json`. `atomicJson` now serializes writes per file, retries rename (EPERM/EBUSY/EACCES), and falls back to a direct write. The two processes/callbacks can no longer overwrite the checkpoint concurrently.
3. **MySQL collation 503 on import touch**. `touchGroup` used `NULLIF(group_external_id,'')` and hit “Illegal mix of collations (utf8mb4_general_ci,COERCIBLE) and (utf8mb4_unicode_ci,COERCIBLE)”. Replaced with a simple COALESCE; imports now persist without 503.
4. Bridge was restarted with the patched code (log bridge-manual-11). Health: online, lastError null, pendingPosts 0, lastSuccessfulSync **2026-12-21T06:48:19Z**, periodic run succeeded.

## Group imports now automatic — website + Facebook confirmed
- A522 Kawasaki Z1000 2015 — $5,156 — public page 116737, six photos, available/AI enabled, Facebook log id25 sent.
- A523 Honda CB400 2013 — $3,594 — public page 116738, Facebook log id26 sent.
- A524 BMW X3 2019 — public page 116739, Facebook sent.
- A525 Changan CX70 2017 — public page 116740, Facebook sent.
- importedToday 2 at the first catch-up, total 38 then grew to 41 as live messages arrived. autoPublishWhatsAppImport handled both website and Facebook.

## Historical chat corrections sent
- 858 (French ad lead): holding line sent before ad fix → sent proper French reply listing all five ad options and Togo shipping confirmation note.
- 846: “Honda Motorcycles Yamaha Suzuki / Toyota options” error → corrected to 26 matching Yamaha/Honda/Suzuki motorcycles with real examples.
- 845: “Kawasaki Motorcycle Choose Oke One Only” error → corrected: 2012 ZX-6R A333 $3,258 plus 2012 GTR1400 A486 $2,981. Both exist.
- 812: unrelated Toyota cars for a Toyota Tacoma 2016 → clarified no 2016 Tacoma in stock and asked for budget/other pickup/year.
- 800: “Let me confirm” + holding_already_sent loop → direct reply explaining A486 $2,981; A471 $2,188 pending brand/model verification; both fit budget; asked which to proceed.
- 848: “Let me confirm” after “Check” → acknowledged Zambia, said team confirms shipping options/cost (no promise), offered A425 $1,544, A372 $1,942, A320 $2,034.
- 802 (via AI): clarified 2014 Land Cruiser A518 $5,469 and that the 2017 Range Rover Vogue is not verified yet; offered exact photos.

## New live quality checks
- Ad referral with current source id now works: ai-test with real source/headline/body produced the five-car helpful reply in French/English, no “ad details didn’t come through”.
- Inventory: multi-brand Yamaha/Honda/Suzuki → 26 motorcycles; after2022 → 5; BMW motorcycles → 4 real BMWs; Honda XR150 → Honda motorcycle alternatives. **All 266 available vehicles enabled** (previously 227).
- Sales playbook enforces: greet → narrow by category/budget/brand/year → show real options → send photos; no holding line when information is available; 3 dedicated playbooks loaded in live prompts (Sales/Work/Supervisor).

## Verification
- 643 tests pass, 0 fail; build passes; main synced.
- Bridge last successful periodic run 06:48:19Z; 0 pending outbox; sentPosts 3 at check; new group photos delivered automatically.
- Latest commits: 28f1d99 (bridge/collation recovery) + this report.
