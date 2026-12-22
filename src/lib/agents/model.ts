import axios from 'axios';

export async function callAgentJson<T = any>(input: {
  system: string; context: unknown; temperature?: number; maxTokens?: number; timeout?:number;
}): Promise<T> {
  if (!process.env.DEEPSEEK_API_KEY) throw new Error('AI provider is not configured');
  const response = await axios.post('https://api.deepseek.com/chat/completions', {
    model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
    thinking: { type: 'disabled' },
    temperature: input.temperature ?? 0.1,
    max_tokens: Math.max(250, Math.min(1200, Number(input.maxTokens) || 750)),
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: input.system },
      { role: 'user', content: JSON.stringify(input.context) },
    ],
  }, {
    headers: { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, 'Content-Type': 'application/json' },
    timeout: input.timeout ?? 30_000,
  });
  const raw = String(response.data?.choices?.[0]?.message?.content || '').trim()
    .replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  if (!raw) throw new Error('AI returned an empty response');
  return JSON.parse(raw) as T;
}
