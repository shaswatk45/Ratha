// RATHA — optional LLM back-end for the "Ask the Manual" copilot.
// Retrieval (BM25 over the technical manual) runs in the browser; this endpoint only
// turns the retrieved passages into a grounded, cited answer with Claude.
// Enabled when credentials exist (ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN, or RATHA_LLM=1
// after `ant auth login`). Without them the client uses its local answer composer.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
let client = null;

export function copilotEnabled() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.RATHA_LLM === '1');
}

const SYSTEM = `You are RATHA, a maintenance copilot for a fictional training fleet of defence vehicles (ATLAS 8x8 APC, BASTION MBT, MULE 4x4 truck).
Answer the technician's question using ONLY the numbered manual passages provided. Cite passages inline as [1], [2].
If the passages do not contain the answer, say so plainly and suggest which procedure or test to consult.
Always surface any WARNING or CAUTION that applies. Be concise: short steps or 2–5 sentences, no preamble.`;

export async function copilotAnswer({ q, passages = [], context = null }) {
  if (!copilotEnabled()) throw new Error('LLM copilot not configured');
  if (!q || typeof q !== 'string') throw new Error('missing question');
  client ||= new Anthropic();
  const docs = passages.slice(0, 8).map((p, i) => `[${i + 1}] ${p.title} (${p.ref})\n${p.text}`).join('\n\n');
  const ctx = context ? `\nCurrent context: ${JSON.stringify(context).slice(0, 800)}` : '';
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: `Manual passages:\n\n${docs}${ctx}\n\nQuestion: ${q.slice(0, 1000)}` }],
  });
  if (response.stop_reason === 'refusal') return { answer: 'The model declined this request. Please rephrase.', model: response.model, refused: true };
  const answer = response.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  return { answer, model: response.model };
}
