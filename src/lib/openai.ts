import OpenAI from 'openai';
import { env } from '../config.js';

export const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });

export async function moderateText(content: string) {
  const mod = await openai.moderations.create({
    model: 'omni-moderation-latest',
    input: content,
  });
  const first: any = mod.results[0];

  const gpt = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: 'Classify if the message violates typical Discord server rules: harassment, hate, threats, sexual content, spam. Reply JSON {violation:boolean, category:string, severity:"low|medium|high", reason:string}.' },
      { role: 'user', content }
    ],
    temperature: 0,
  });

  const raw = gpt.choices[0]?.message?.content ?? '{}';
  let ai: any;
  try { ai = JSON.parse(raw); } catch { ai = { violation: false, category: 'unknown', severity: 'low', reason: 'parse_error' }; }

  const flagged = first.flagged || ai.violation;
  const severity = ai.severity ?? (first.flagged ? 'medium' : 'low');
  const category = ai.category ?? 'unknown';
  const reason = ai.reason ?? 'OpenAI moderation';

  return { flagged, severity, category, reason, mod: first, ai } as const;
}