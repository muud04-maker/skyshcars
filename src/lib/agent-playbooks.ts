import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type PlaybookAgent = 'sales' | 'work' | 'supervisor';
const FILES: Record<PlaybookAgent, string> = { sales: 'SALES_PLAYBOOK.md', work: 'WORK_PLAYBOOK.md', supervisor: 'SUPERVISOR_PLAYBOOK.md' };
const cache = new Map<PlaybookAgent, { at: number; text: string }>();

/** Load the dedicated markdown playbook into the live system prompt (5-minute local cache). */
export async function agentPlaybook(agent: PlaybookAgent): Promise<string> {
  const hit = cache.get(agent);
  if (hit && Date.now() - hit.at < 300000) return hit.text;
  let text = '';
  for (const dir of [path.join(process.cwd(), 'docs', 'agents'), path.join(process.cwd(), '..', 'docs', 'agents')]) {
    try {
      const parts=await Promise.all([FILES[agent],'COMPANY_CONSTITUTION.md','AGENT_COMMUNICATION.md','CUSTOMER_MEMORY.md','QUALITY_STANDARDS.md','SALES_EXAMPLES.md'].map(file=>readFile(path.join(dir,file),'utf8')));
      if(parts.every(part=>part.trim())) {text=parts.join('\n\n');break;}
    } catch {}
  }
  if(!text) throw new Error("Incomplete playbook for "+agent);
  cache.set(agent, { at: Date.now(), text });
  return text;
}
