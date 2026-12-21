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
    try { text = await readFile(path.join(dir, FILES[agent]), 'utf8'); if (text.trim()) break; } catch {}
  }
  cache.set(agent, { at: Date.now(), text });
  return text;
}
