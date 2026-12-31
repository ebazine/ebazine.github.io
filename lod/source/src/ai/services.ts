// The four AI services Lod can ask, each with the person's own key. Requests go straight from the browser to the service.
// Only ai.html may connect to these addresses (see its Content Security Policy).
export type ServiceId = 'claude' | 'openai' | 'gemini' | 'mistral';
export interface Service { id: ServiceId; name: string; company: string; host: string; keys: string; note: string }
export const SERVICES: Service[] = [
  { id: 'claude', name: 'Claude', company: 'Anthropic', host: 'api.anthropic.com', keys: 'platform.claude.com', note: '' },
  { id: 'openai', name: 'ChatGPT', company: 'OpenAI', host: 'api.openai.com', keys: 'platform.openai.com', note: '' },
  { id: 'gemini', name: 'Gemini', company: 'Google', host: 'generativelanguage.googleapis.com', keys: 'aistudio.google.com', note: "Google's terms let it use what you send through the free quota to improve its products, and people may read it. Use a paid account for a partner's documents." },
  { id: 'mistral', name: 'Mistral', company: 'Mistral AI', host: 'api.mistral.ai', keys: 'console.mistral.ai', note: 'On the free plan, what you send may be used for training unless you switch that off in the Mistral settings.' },
];
export const serviceOf = (id: ServiceId) => SERVICES.find(s => s.id === id) ?? SERVICES[0];

export interface Ask { system: string; documents: string; task: string; schema: object }
export interface Reply { text: string; sent: number; received: number }
/** A problem in words the person can act on. "stop" means that the next request would fail in the same way. */
export class AiError extends Error { constructor(message: string, readonly stop = false) { super(message); } }

const short = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
export function explain(service: Service, status: number, said: string): AiError {
  if (status === 401 || status === 403 || /api[ _]key not valid|invalid.{0,10}api.?key/i.test(said)) return new AiError(`${service.company} did not accept the key. Check that it is complete, is still active and may use this model.`, true);
  if (status === 429 && !/insufficient_quota/.test(said)) return new AiError(`${service.company} says there were too many requests, or too much text at once, for your account. Wait a few minutes and try again.`);
  if (status === 402 || /insufficient_quota|credit balance|billing/i.test(said)) return new AiError(`Your ${service.company} account has no credit left, or no payment method. Add it at ${service.keys}.`, true);
  if (status === 404) return new AiError(`${service.company} does not offer this model to your account. Choose another one.`, true);
  if (status === 413 || /too long|too large|context.{0,12}(length|window)|maximum.{0,20}tokens|exceeds.{0,30}token/i.test(said)) return new AiError('The documents are too long for this model. Choose a model that can read more, or use fewer documents.', true);
  if (status >= 500) return new AiError(`${service.company} has a problem at the moment. Try again later.`);
  return new AiError(`${service.company} refused the request${said ? `: ${short(said)}` : '.'}`);
}
const unreachable = (s: Service) => new AiError(`${s.company} could not be reached. Check your connection. An employer's network may block the service, and a service may refuse requests that come straight from a web page.`, true);
const cut = () => new AiError('The answer was cut off because it became too long. Try fewer topics or another model.');
const declined = (s: Service) => new AiError(`${s.name} declined to answer for this topic.`);

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true }); });
async function call(s: Service, path: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<any> {
  for (let n = 0; ; n++) {
    let r: Response;
    // Only the headers the service needs: a further one makes Mistral refuse the browser.
    try { r = await fetch(`https://${s.host}${path}`, { method: body ? 'POST' : 'GET', headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); }
    catch (e) { if (signal.aborted) throw e; throw unreachable(s); }
    if (r.ok) return r.json();
    const text = await r.text(); let said = text; try { const j = JSON.parse(text), e = Array.isArray(j) ? j[0]?.error : j.error; said = [e?.code, e?.type, e?.message ?? j.message ?? j.detail].filter(x => typeof x === 'string').join(' ') || text; } catch { /* not JSON */ }
    if ((r.status === 429 || r.status >= 500) && n < 3 && !/insufficient_quota/.test(said)) { const wait = Number(r.headers.get('retry-after')); await pause(wait > 0 && wait <= 120 ? wait * 1000 : [4000, 15000, 45000][n], signal); continue; }
    throw explain(s, r.status, said);
  }
}

async function claude(key: string) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return { Anthropic, client: new Anthropic({ apiKey: key, authToken: null, baseURL: 'https://api.anthropic.com', dangerouslyAllowBrowser: true, maxRetries: 3 }) };
}
function claudeError(s: Service, A: typeof import('@anthropic-ai/sdk').default, e: unknown, signal: AbortSignal): unknown {
  if (signal.aborted || e instanceof AiError) return e;
  if (e instanceof A.APIConnectionError) return unreachable(s);
  if (e instanceof A.APIError) return explain(s, e.status ?? 0, e.message);
  return new AiError('The answer could not be read. Try this topic again.');
}

/** Tests the key and lists the models it may use. */
export async function models(id: ServiceId, key: string, signal: AbortSignal): Promise<string[]> {
  const s = serviceOf(id);
  if (id === 'claude') {
    const { Anthropic, client } = await claude(key);
    try { const out: string[] = []; for await (const m of client.models.list({ limit: 100 }, { signal })) out.push(m.id); return out; } catch (e) { throw claudeError(s, Anthropic, e, signal); }
  }
  if (id === 'gemini') return ((await call(s, '/v1beta/models?pageSize=1000', { 'x-goog-api-key': key }, null, signal)).models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes('generateContent') && !/tts|image|audio|embed|live|robotics|computer/i.test(m.name)).map((m: any) => String(m.name).replace(/^models\//, ''));
  const list: any[] = (await call(s, '/v1/models', { Authorization: `Bearer ${key}` }, null, signal)).data ?? [];
  if (id === 'mistral') return [...new Set(list.filter(m => m.capabilities?.completion_chat !== false && !/code|devstral|codestral|voxtral|ocr|moderation|embed|vibe/i.test(m.id)).map(m => String(m.id)))].sort();
  return list.filter(m => /^(gpt-|o\d)/.test(m.id) && !/audio|image|realtime|tts|transcribe|search|embed|instruct|codex|cyber|deep-research|rosalind|healthcare|-law|-pro\b/.test(m.id)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map(m => String(m.id));
}

export async function ask(id: ServiceId, key: string, model: string, q: Ask, signal: AbortSignal): Promise<Reply> {
  const s = serviceOf(id);
  if (id === 'claude') {
    const { Anthropic, client } = await claude(key), modern = /^claude-(opus|sonnet|haiku|fable|mythos)-[5-9]/.test(model),
      // Another model may answer what this one declines. The service does not offer that for the small and older models.
      backup = /^claude-(opus-5|fable-|mythos-|sonnet-5-[5-9])/.test(model);
    try {
      const r = await client.beta.messages.stream({
        model, max_tokens: 64000, system: q.system, ...(backup ? { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const } : {}),
        ...(modern ? { thinking: { type: 'adaptive' as const } } : {}),
        output_config: { ...(modern ? { effort: 'medium' as const } : {}), format: { type: 'json_schema', schema: q.schema as Record<string, unknown> } },
        // The documents come first and are the same for every topic, so that the service can reuse them at a lower price.
        messages: [{ role: 'user', content: [{ type: 'text', text: q.documents, cache_control: { type: 'ephemeral' } }, { type: 'text', text: q.task }] }],
      }, { signal }).finalMessage();
      if (r.stop_reason === 'max_tokens') throw cut(); if (r.stop_reason === 'refusal') throw declined(s);
      if (r.stop_reason !== 'end_turn') throw new AiError('The answer did not have the right form. Try this topic again.');
      return { text: r.content.map(b => b.type === 'text' ? b.text : '').join(''), sent: r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0), received: r.usage.output_tokens };
    } catch (e) { throw claudeError(s, Anthropic, e, signal); }
  }
  if (id === 'openai') {
    const r = await call(s, '/v1/responses', { Authorization: `Bearer ${key}` }, { model, store: false, instructions: q.system, input: `${q.documents}\n\n${q.task}`, text: { format: { type: 'json_schema', name: 'answers', schema: q.schema, strict: true } } }, signal);
    const parts = (r.output ?? []).flatMap((o: any) => o.type === 'message' ? o.content ?? [] : []);
    if (parts.some((p: any) => p.type === 'refusal') || r.incomplete_details?.reason === 'content_filter') throw declined(s); if (r.status === 'incomplete') throw cut(); if (r.status === 'failed') throw new AiError(short(r.error?.message) || 'The request failed.');
    return { text: parts.map((p: any) => p.type === 'output_text' ? p.text : '').join(''), sent: r.usage?.input_tokens ?? 0, received: r.usage?.output_tokens ?? 0 };
  }
  if (id === 'gemini') {
    const r = await call(s, `/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, { systemInstruction: { parts: [{ text: q.system }] }, contents: [{ role: 'user', parts: [{ text: q.documents }, { text: q.task }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: q.schema } }, signal);
    const c = r.candidates?.[0]; if (!c || !['STOP', 'MAX_TOKENS', undefined].includes(c.finishReason)) throw declined(s); if (c.finishReason === 'MAX_TOKENS') throw cut();
    return { text: (c.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join(''), sent: r.usageMetadata?.promptTokenCount ?? 0, received: (r.usageMetadata?.candidatesTokenCount ?? 0) + (r.usageMetadata?.thoughtsTokenCount ?? 0) };
  }
  const r = await call(s, '/v1/chat/completions', { Authorization: `Bearer ${key}` }, { model, messages: [{ role: 'system', content: q.system }, { role: 'user', content: `${q.documents}\n\n${q.task}` }], response_format: { type: 'json_schema', json_schema: { name: 'answers', schema: q.schema, strict: true } } }, signal);
  const c = r.choices?.[0]; if (/length/.test(c?.finish_reason ?? '')) throw cut(); const m = c?.message?.content;
  return { text: Array.isArray(m) ? m.map((p: any) => p.type === 'text' ? p.text : '').join('') : m ?? '', sent: r.usage?.prompt_tokens ?? 0, received: r.usage?.completion_tokens ?? 0 };
}
