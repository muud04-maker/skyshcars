/*
  Schema health (release check): prove each critical table exists WITH the columns the code needs.

  Why: every feature self-creates its tables at runtime, and a failed CREATE/ALTER used to be logged and
  then ignored - the app stayed "up" while the affected page failed or, worse, looked empty. This module
  runs the same ensure functions the features use and then asks INFORMATION_SCHEMA what is really there,
  so a broken migration is a visible error instead of a silently partial application.

  Read-only. Admin-only endpoint: /api/admin/schema-health.
*/
import { rows } from './db';

export type SchemaCheck = { table: string; ok: boolean; missing_columns: string[]; error: string | null };

const REQUIRED: { table: string; columns: string[]; ensure: () => Promise<any> }[] = [
  { table: 'staff_tasks', columns: ['request_type', 'dedupe_key', 'conversation_id', 'customer_id', 'stock_no', 'status', 'priority', 'handled_by', 'completed_at'], ensure: async () => (await import('./staff-tasks')).ensureStaffTasksSchema() },
  { table: 'ai_learning_events', columns: ['conversation_id', 'customer_id', 'message_id', 'question', 'ai_reply', 'correction', 'event_type', 'lesson', 'applies_to', 'status', 'confidence', 'category', 'evidence_ref', 'expires_at', 'undone_at'], ensure: async () => (await import('./ai-learning')).ensureAiLearningSchema() },
  { table: 'customer_facts', columns: ['customer_id', 'fact_key', 'fact_value', 'source', 'confidence', 'active'], ensure: async () => (await import('./customer-facts')).ensureCustomerFactsSchema() },
  { table: 'customer_fact_events', columns: ['customer_id', 'fact_key', 'old_value', 'new_value', 'action', 'source'], ensure: async () => (await import('./customer-facts')).ensureCustomerFactsSchema() },
  { table: 'staff_notes', columns: ['customer_id', 'note', 'author', 'active'], ensure: async () => (await import('./staff-notes')).ensureStaffNotesSchema() },
  { table: 'conversation_vehicle_events', columns: ['conversation_id', 'customer_id', 'vehicle_id', 'previous_vehicle_id', 'source'], ensure: async () => (await import('./vehicle-events')).ensureVehicleEventsSchema() },
  { table: 'daily_ai_sales_patterns', columns: ['pattern_date', 'pattern_type', 'pattern_key', 'pattern_value', 'sample_count', 'confidence'], ensure: async () => (await import('./sales-patterns')).ensureSalesPatternsSchema() },
  { table: 'chat_referrals', columns: ['conversation_id', 'channel', 'source_id', 'headline', 'matched_vehicle_id', 'match_method'], ensure: async () => (await import('./referrals')).ensureReferralSchema() },
  { table: 'conversation_state', columns: ['conversation_id', 'current_vehicle_id', 'pending_ai_reply_at', 'answered_through_id'], ensure: async () => (await import('./conversation-state')).ensureConversationState() },
  { table: 'ai_knowledge', columns: ['title', 'content', 'active', 'source', 'scope', 'version', 'status', 'priority', 'created_by', 'updated_by', 'approved_by', 'approved_at'], ensure: async () => (await import('./knowledge')).ensureAiKnowledgeSchema() },
  { table: 'ai_instruction_history', columns: ['instruction_id', 'version', 'action', 'snapshot', 'actor', 'created_at'], ensure: async () => (await import('./knowledge')).ensureAiKnowledgeSchema() },
  { table: 'website_visitor_sessions', columns: ['visitor_hash', 'session_hash', 'country_code', 'intent', 'page_views', 'last_seen'], ensure: async () => (await import('./visitor-analytics')).ensureVisitorAnalyticsSchema() },
  { table: 'website_visitor_events', columns: ['visitor_session_id', 'path', 'intent', 'event_type', 'created_at'], ensure: async () => (await import('./visitor-analytics')).ensureVisitorAnalyticsSchema() },
  { table: 'customers', columns: ['assigned_staff', 'sales_status', 'follow_up_status', 'follow_up_at'], ensure: async () => (await import('./customer-context')).ensureCustomerContextSchema() },
  { table: 'customers', columns: ['country_source', 'country_confidence'], ensure: async () => (await import('./customer-location')).ensureCustomerLocationSchema() },
  { table: 'customer_qualifications', columns: ['customer_id','score','band','wants_to_buy','summary','history_count','country'], ensure: async () => (await import('./customer-qualification')).ensureCustomerQualificationSchema() },
  { table: 'website_chat_sessions', columns: ['visitor_hash','customer_id','conversation_id','country'], ensure: async () => (await import('./website-chat')).ensureWebsiteChatSchema() },
  { table: 'agent_workflow_jobs', columns: ['customer_id','conversation_id','source_agent','status','priority','sales_report','work_decision','supervisor_decision','human_decision'], ensure: async () => (await import('./agent-workflow')).ensureAgentWorkflowSchema() },
  { table: 'agent_supervision_queue', columns: ['source_event_id','conversation_id','customer_id','issue_type','severity','handling','status'], ensure: async () => (await import('./automatic-supervision')).ensureAutomaticSupervisionSchema() },
  { table: 'agent_supervision_state', columns: ['locked_until','last_work_ai_at','last_supervisor_ai_at','work_ai_count','supervisor_ai_count'], ensure: async () => (await import('./automatic-supervision')).ensureAutomaticSupervisionSchema() },
  { table: 'skycars_partners', columns: ['name','partner_type','phone','whatsapp','country','service_countries','categories','share_contact','active'], ensure: async () => (await import('./partners')).ensurePartnerSchema() },
  { table: 'agent_control_settings', columns: ['agent','enabled','updated_by'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'agent_control_guidance', columns: ['source','target','body','status','kind','summary','command_key','authority_level','scope_type','priority','execution_mode','persistent','applied_at','verified_at'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'agent_command_history', columns: ['command_id','action','status','notes','actor','created_at'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'agent_control_followups', columns: ['conversation_id','customer_id','recipient','anchor_id','kind','status','template_hash'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'agent_work_customer_controls', columns: ['customer_id','contact_state','staff_plan','ai_plan'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'agent_work_policy', columns: ['auto_coaching','auto_dispatch','auto_approve_high','supervisor_hold'], ensure: async () => (await import('./agent-control')).ensureAgentControl() },
  { table: 'homepage_daily_highlights', columns: ['vehicle_id','selected_by','created_at'], ensure: async () => (await import('./homepage-highlights')).ensureHomepageHighlightsSchema() },
];

/** Run every schema promise and verify the real columns. Never throws: returns a per-table verdict. */
export async function verifyCriticalSchemas(): Promise<{ ok: boolean; checked_at: string; checks: SchemaCheck[] }> {
  const checks: SchemaCheck[] = [];
  for (const req of REQUIRED) {
    let error: string | null = null;
    try { await req.ensure(); } catch (e: any) { error = String(e?.message || e); }
    let missing: string[] = [];
    try {
      const found = await rows<any>(`SELECT COLUMN_NAME n FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?`, [req.table]);
      const have = new Set(found.map((r: any) => String(r.n)));
      missing = req.columns.filter((c) => !have.has(c));
      if (!found.length && !error) error = 'table does not exist';
    } catch (e: any) { error = error || String(e?.message || e); }
    checks.push({ table: req.table, ok: !error && missing.length === 0, missing_columns: missing, error });
  }
  return { ok: checks.every((c) => c.ok), checked_at: new Date().toISOString(), checks };
}
