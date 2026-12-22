import {tick} from '../../../../lib/suite-monitor';
/*
  Dedicated cron endpoint for the 60-second AI reply queue (Hostinger: run every 1 minute).
  Protected by AUTOMATION_CRON_SECRET: Authorization: Bearer <secret> or ?secret=<secret>.
*/
import { after } from 'next/server';
import { processDueAiReplies, recoverDrafts } from '../../../../lib/ai-queue-worker';
import { processAutomaticSupervision } from '../../../../lib/automatic-supervision';
import { processReplyWatchdog } from '../../../../lib/reply-watchdog';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  // WHATSAPP_SERVICE_SECRET is an established server-only secret already used by the bridge.
  // It is a fallback only until the dedicated AUTOMATION_CRON_SECRET is added in Hostinger.
  const secret = process.env.AUTOMATION_CRON_SECRET || process.env.WHATSAPP_SERVICE_SECRET || '';
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || new URL(req.url).searchParams.get('secret') || '';
  if (!secret || given !== secret) return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  after(async()=>{await recoverDrafts().catch(()=>console.error("DRAFT_RECOVERY_FAILED"))});
  const watchdogTask = processReplyWatchdog().catch(e => ({error:String(e?.message||e)}));
  const [results,automaticSupervision] = await Promise.all([
    processDueAiReplies().catch((e) => { console.error('AI_QUEUE_CRON', e); return []; }),
    processAutomaticSupervision({workLimit:3,supervisorLimit:2}).catch(e=>({error:String(e?.message||'Automatic supervision unavailable')})),
  ]);
  const watchdog=await watchdogTask;
  after(async()=>{await tick('ai-replies').catch(()=>console.error('SUITE_MONITOR_FAILED'))});
  return Response.json({ ok: true, processed: results.length, results, automaticSupervision, watchdog });
}
