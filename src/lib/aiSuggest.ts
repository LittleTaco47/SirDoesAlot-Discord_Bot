import { openai } from './openai.js';

export async function draftImplementation(suggestion: string) {
  const sys = `You help Discord server admins turn suggestions into actionable plans. Output clear markdown with sections: Summary, Impact, Steps, Estimated Effort (S/M/L), Risks & Mitigations, Resources. Include code only if necessary.`;
  const r = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.3,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: suggestion }
    ]
  });
  return r.choices[0]?.message?.content ?? 'No draft available.';
}

/** Remove fenced code blocks for public channel posts */
export function stripCodeBlocks(markdown: string) {
  return markdown.replace(/```[\s\S]*?```/g, '[code omitted: DM→owner]');
}