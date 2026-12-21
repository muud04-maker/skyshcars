import {dailyWorkScan,dispatchScheduledWork,supervisorSafetyCheck} from '../../../../lib/agent-control';
import {runDueCampaigns} from '../../../../lib/automation';
import {processDueAiReplies} from '../../../../lib/ai-queue-worker';
import {reconcilePendingFacebookPublications} from '../../../../lib/social';
import {processAutomaticSupervision} from '../../../../lib/automatic-supervision';
import {processReplyWatchdog} from '../../../../lib/reply-watchdog';
import {processDueVerifiedContactBatches} from '../../../../lib/verified-contacts';
export const dynamic='force-dynamic';
// Campaigns + Part 6: return the AI to chats whose staff pause has just expired.
export async function GET(req:Request){
  const secret=process.env.AUTOMATION_CRON_SECRET||process.env.WHATSAPP_SERVICE_SECRET||'';
  const given=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'')||new URL(req.url).searchParams.get('secret')||'';
  if(!secret||given!==secret)return Response.json({error:'Unauthorized'},{status:401});
  // No timer-based AI auto-resume any more: the AI only answers after a NEW customer message.
  const watchdog=await processReplyWatchdog().catch(e=>({error:String(e?.message||e)}));
  const [results,queued,publicationReconciliation,workScan,automaticSupervision,verifiedContacts]=await Promise.all([
    runDueCampaigns(),processDueAiReplies().catch(()=>[]),reconcilePendingFacebookPublications().catch(()=>[]),
    dailyWorkScan().catch(()=>({error:'Work Agent scan unavailable'})),
    processAutomaticSupervision({workLimit:3,supervisorLimit:2}).catch(e=>({error:String(e?.message||'Automatic supervision unavailable')})),
    processDueVerifiedContactBatches(5).catch(e=>({error:String(e?.message||'Verified Contacts worker unavailable')})),
  ]);
  const supervision=await supervisorSafetyCheck('scheduled-supervisor').catch(()=>({error:'Supervisor review unavailable'}));
  const workDispatch='error' in supervision?{skipped:'Supervisor unavailable'}:await dispatchScheduledWork().catch(()=>({error:'Work Agent dispatch unavailable'}));
  return Response.json({ok:true,results,queued,publicationReconciliation,verifiedContacts,workScan,automaticSupervision,supervision,workDispatch,watchdog});
}
