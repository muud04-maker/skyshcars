# Sky Cars recovery guide (Sales Suite deployment, 2026-12-22)

All paths below were verified during the 2026-12-22 deployment. Do not put credentials in this file or in Git. To use DB commands load the production env on the server:

~~~bash
cd ~/domains/skyshcars.com/hbuilds
set -a; . config/.env; set +a
~~~

## 1. Backups taken before any production change

Remote: /home/u110431207/skycars_recovery/pre-sales-suite-20261222-115018
Local copy: C:\Users\muud_\skycars_recovery\pre-sales-suite-20261222-115018

| File | Bytes | SHA-256 (lowercase) |
|---|---:|---|
| db.sql.gz | 415084278 | d4d3dc47bde155c1558c57bb348d12f21cef82aacd54a08f1c6b14a5d8f2cde0 |
| app-last-source.tar.gz | 4839480 | c55e33d9284536c6c54460b7e721548715569cc6c5547cc3087e3ad1d5a7f921 |
| app-current-build.tar.gz | 30134172 | 85f3ac41ae8d33f81173db69efeaa170913c510b766c0466435eb97c9ed8774b |
| env.secure | 1891 | 19083f8a03b4bdda7f6d54c10b8fc82236e889d7cbd7e1b1d9c9b4a0c0ff05d6 |

+ app-meta-sha256.txt, current-version.txt, created-at.txt. The env.secure is a chmod-600 copy of the private production env for emergency use; treat as secret and delete copies when no longer needed.

Backup was taken at 2026-12-22 11:50:18 UTC. Checks performed: gzip -t passed; dump tail = "-- Dump completed on 2026-12-22 11:50:31"; local SHA-256 equals remote hash. We also imported the dump into a disposable local MariaDB 11.4 staging instance (38s) and got 109 tables with 548 vehicles, 18932 messages, 947 conversations, 957 customers, 2104 vehicle_media and 9 quote_requests — a successful restore rehearsal. The source archive matched GitHub main 5628b44 byte-for-byte after CRLF normalisation (705 files).

These are logical data backups, outside the public website tree; no backup/secret is in Git. The previous session also has older backups in the same recovery folder (2026-12-20 etc.) — do not confuse the dates.

## 2. Rollback of the application (quick, no data loss)

1. Pause automation (admin UI control if available, or in SQL set business_settings setting_key ai_automation_paused to true). In-flight send uncertain? Check /admin/ai-agents/oversight and sales_dispatch status; NEVER resend uncertain delivery.
2. If needed, revoke active quote links before switching versions: UPDATE sc_offers SET revoked=NOW() WHERE revoked IS NULL; (old app does not serve /offer).
3. Hostinger hPanel -> Websites -> skyshcars.com -> Deployments -> select the previous completed deployment 01a29d34-d1d4-7618-9357-e92fc63c0573 (source 5628b44) -> Roll back. This is the documented Hostinger method from the prior session.
   OR pure Git: create a revert commit of the Sales Suite commit(s) on main (git revert <deploy-sha>), push main; Hostinger auto-rebuilds main. Never force-push. If a rebuild is needed under the previous version it will complete in ~2 min.
4. Keep the new additive tables (sc_*, sales_turn_reviews, sales_dispatch). The old app ignores them. Do not drop data.
5. Verify https://skyshcars.com (public), /admin (login/dashboard), the existing WhatsApp queue still works; check the deploy log build completed and the process is running.
6. Re-enable automation only after the rollback is verified. Review pending messages before enabling.

Previous completed version: 01a29d34-d1d4-7618-9357-e92fc63c0573; previous commit 5628b44. The old build folder and source archive are in the backup above and Hostinger retains the previous version directory.

## 3. Database restore (only after a destructive incident; will lose newer records)

Do NOT restore the old dump over live data just for a code rollback. Doing so discards everything created after 11:50 UTC: new customers, messages, quotes, etc. Ask the owner before a destructive restore. Prefer creating a new database and restoring there via Hostinger support (current DB user cannot CREATE DATABASE).

If a full restore is explicitly approved:

~~~bash
# on the Hostinger shell; DB_* from the existing env (do not echo them)
cd ~/domains/skyshcars.com/hbuilds; set -a; . config/.env; set +a
gunzip < ~/skycars_recovery/pre-sales-suite-20261222-115018/db.sql.gz | mysql --default-character-set=utf8mb4 -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME"
~~~

Before overwriting take a fresh dump/backup. After restore re-run normal verify queries (counts, vehicle images URLs, dashboard). The dump is a single-database logical dump. It does not include media files stored under public/uploads. The application source archives cover only app code (node_modules is reinstalled by Hostinger); uploaded media remains in the live app tree and is not part of this DB dump.

## 4. What the new release changed (for rollback reasoning)

- Additive tables: 8 sc_ tables + 2 review tables; no existing table data was modified by deployment.
- New app routes: /admin/sales-suite, /admin/ai-agents/oversight, /offer/[token]; new links in AdminShell and agent tabs.
- Code changes to queue worker, webhooks, review pipeline; no cron schedule or env change. No dependency package version changed (lockfile same).
- Do not change 60s delay under recovery.

## 5. Emergency contact / access

- SSH key + host details are in SKYCARS_MASTER_HANDOVER.md. Hostinger hPanel login is the owner's; there is no API token stored in this workspace.
- Hostinger technical support can roll back deployments and restore from their automatic backups if SSH is unavailable.

## 6. Verification after any recovery action

1. Hostinger build log shows completed and commit = intended SHA; current symlink points at the new version dir.
2. curl -I https://skyshcars.com returns 200; /admin redirects to login when signed out (307); owner login works.
3. DB: SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() -> expected 119 after this release (109 + 10). Confirm existing core counts. sc_ticks both workers have recent seen after a couple of cron cycles.
4. Sales Suite Health shows check-ins; Overview loads 200; a known available vehicle page loads with photos; do not perform production write tests except authorised admin records.
5. Monitor for >=15 minutes: worker heartbeats, pending/overdue, error logs (hbuilds current nodejs console.log/err), new duplicate/no-send issues.
