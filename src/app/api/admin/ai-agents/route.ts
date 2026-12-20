// Owner/admin-only control plane for Supervisor, Work and Sales agent workspaces.
import { getAdminSession } from '../../../../lib/admin';
import { ensureAgentControl, controlDashboard, setEnabled, runAgent, createGuidance, reviewGuidance, updateGuidance, escalateGuidance, supersedeGuidance, verifyGuidance, commandTimeline, scanFollowups, approveFollowup, cancelFollowup, sendApprovedFollowup,workCustomerQueue,workCustomerDetail,setCustomerContact,saveCustomerPlan,analyzeWorkCustomer,setWorkPolicy,revokeCoaching,reconcileWorkDelivery,prepareCustomerFollowup,syncCoaching,snapshot,supervisorSafetyCheck,workCustomerMessages,revokeWorkKnowledge,updateWorkKnowledge,setAutomationLimits } from '../../../../lib/agent-control';
import { homepageHighlightCandidates,setHomepageHighlight } from '../../../../lib/homepage-highlights';
import { isAgent } from '../../../../lib/agent-control-rules';
import { one } from '../../../../lib/db';

export const dynamic='force-dynamic';
export const runtime='nodejs';
async function authorized() {
  const session = await getAdminSession();
  return session?.role === 'owner' || session?.role === 'admin' ? session : null;
}
function json(body: any, status=200) { return Response.json(body,{status,headers:{'Cache-Control':'no-store'}}); }
export async function GET(req:Request) {
  if (!await authorized()) return json({error:'Owner or administrator access required'},403);
  try {
    const q=new URL(req.url).searchParams;
    if(q.get('view')==='queue')return json(await workCustomerQueue(q.get('q')||'',Number(q.get('page')),q.get('filter')||'candidates',q.get('country')||''));
    if(q.get('view')==='highlights')return json(await homepageHighlightCandidates(q.get('q')||'',Number(q.get('page')),Number(q.get('limit')||20),q.get('category')||''));
    if(q.get('view')==='command'){
      const id=Number(q.get('id'));if(!Number.isSafeInteger(id)||id<1)return json({error:'Invalid command'},400);
      const command=await one('SELECT * FROM agent_control_guidance WHERE id=? LIMIT 1',[id]);
      if(!command)return json({error:'Command not found'},404);
      return json({command,history:await commandTimeline(id)});
    }
    if(q.get('view')==='customer_messages'){const id=Number(q.get('id'));if(!Number.isSafeInteger(id)||id<1)return json({error:'Invalid customer'},400);return json(await workCustomerMessages(id,Number(q.get('before'))));}
    if(q.get('view')==='customer'){
      const id=Number(q.get('id'));if(!Number.isSafeInteger(id)||id<1)return json({error:'Invalid customer'},400);
      return json(await workCustomerDetail(id));
    }
    return json(await controlDashboard());
  }
  catch { return json({error:'Agent Control Center needs a connected database and additive schema permissions.'},503); }
}
export async function POST(req: Request) {
  const user = await authorized();
  if (!user) return json({error:'Owner or administrator access required'},403);
  const origin=req.headers.get('origin');
  if (req.headers.get('sec-fetch-site')==='cross-site' || (origin && (()=>{try{return new URL(origin).host!==new URL(req.url).host && new URL(origin).host!==req.headers.get('host')}catch{return true}})())) return json({error:'Cross-origin request refused'},403);
  const b=await req.json().catch(()=>null);
  if (!b || typeof b!=='object') return json({error:'Invalid request'},400);
  const actor=user.email;
  const id=Number(b.id);
  try {
    await ensureAgentControl();
    switch (b.action) {
      case 'toggle':
        if (!isAgent(b.agent) || typeof b.enabled!=='boolean') throw new Error('Invalid agent switch');
        await setEnabled(b.agent,b.enabled,actor); break;
      case 'analyze':
        if (!isAgent(b.agent)) throw new Error('Invalid agent');
        return json({ok:true,id:await runAgent(b.agent,String(b.question||''),actor)});
      case 'command':
        if (!isAgent(b.target)) throw new Error('Invalid target');
        {
          const source=b.source==='supervisor'?'supervisor':'owner';
          const scopeType=b.scope_type==='customer'||b.scope_type==='conversation'?b.scope_type:'global';
          const executionMode=b.execution_mode==='task'||(source==='supervisor'&&b.target==='work')?'task':'guidance';
          return json({ok:true,id:await createGuidance(
            source,b.target,String(b.body||''),source==='supervisor'?'Supervisor AI command issued by administrator':'Human administrator command',
            actor,true,{scopeType,customerId:Number(b.customer_id||0)||null,conversationId:Number(b.conversation_id||0)||null,
              messageId:Number(b.message_id||0)||null,reason:String(b.reason||'Human administrator command'),priority:Number(b.priority||80),
              expiresAt:b.expires_at||null,completionCondition:String(b.completion_condition||''),executionMode,
              persistent:scopeType==='global'&&executionMode!=='task',kind:executionMode==='task'?'supervisor_task':undefined}
          )});
        }
      case 'review':
        if (!Number.isSafeInteger(id) || id<1 || !['active','rejected','revoked'].includes(b.status)) throw new Error('Invalid decision');
        await reviewGuidance(id,b.status,actor); break;
      case 'update_guidance':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid guidance');
        await updateGuidance(id,String(b.body||''),actor);break;
      case 'report_guidance':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid guidance');
        return json({ok:true,id:await escalateGuidance(id,String(b.body||''),actor)});
      case 'supersede_guidance':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid guidance');
        await supersedeGuidance(id,String(b.body||b.reason||'Superseded by higher authority'),actor);break;
      case 'verify_guidance':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid guidance');
        await verifyGuidance(id,String(b.body||b.result||'Verified by administrator'),actor);break;
      case 'contact_state':
        if (!Number.isSafeInteger(id)||id<1||!['active','paused','excluded'].includes(b.state))throw new Error('Invalid customer control');
        await setCustomerContact(id,b.state,actor);break;
      case 'staff_plan':
      case 'customer_analysis':
      case 'prepare_customer':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid customer');
        if(b.action==='staff_plan')await saveCustomerPlan(id,String(b.body||''),actor);
        else if(b.action==='customer_analysis')await analyzeWorkCustomer(id,actor);
        else await prepareCustomerFollowup(id,actor);
        break;
      case 'work_policy':
        if(!['auto_coaching','auto_dispatch','auto_approve_high','supervisor_hold'].includes(b.key)||typeof b.value!=='boolean')throw new Error('Invalid policy');
        await setWorkPolicy(b.key,b.value,actor);break;
      case 'automation_limits':
        return json({ok:true,limits:await setAutomationLimits(b,actor)});
      case 'sync_coaching':
        return json({ok:true,...await syncCoaching((await snapshot()).metrics,actor)});
      case 'supervisor_check':
        return json({ok:true,...await supervisorSafetyCheck(actor)});
      case 'revoke_knowledge_link':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid knowledge link');
        await revokeWorkKnowledge(id,actor);break;
      case 'update_knowledge_link':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid knowledge link');
        return json({ok:true,...await updateWorkKnowledge(id,actor)});
      case 'highlight_add':
      case 'highlight_remove':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid vehicle');
        return json(await setHomepageHighlight(id,b.action==='highlight_add',actor));
      case 'revoke_coaching':
        await revokeCoaching(String(b.code||''),actor);break;
      case 'reconcile_delivery':
        if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid delivery');
        await reconcileWorkDelivery(id,actor);break;
      case 'scan':
      case 'prepare_candidates': return json({ok:true,...await scanFollowups(actor)});
      case 'approve_followup':
      case 'schedule_followup':
      case 'cancel_followup':
      case 'send_followup':
        if (!Number.isSafeInteger(id) || id<1) throw new Error('Invalid follow-up');
        if (b.action==='approve_followup'||b.action==='schedule_followup') await approveFollowup(id,actor,b.action==='schedule_followup');
        else if (b.action==='cancel_followup') await cancelFollowup(id,actor);
        else return json({ok:true,...await sendApprovedFollowup(id,actor)});
        break;
      default: return json({error:'Unknown action'},400);
    }
    return json({ok:true});
  } catch(e:any) {
    return json({error:e?.code ? 'Database or integration operation failed; check readiness.' : String(e?.message || 'Operation failed').slice(0,200)},400);
  }
}
