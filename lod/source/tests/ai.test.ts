import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiNote, applyProposals, batches, finder, merge, readReply, SCHEMA, SYSTEM, taskOf, topicsOf } from '../src/ai/ask';
import { fromText, fromWord, hide, type Doc } from '../src/ai/docs';
import { AiError, ask, explain, models, serviceOf } from '../src/ai/services';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/engine/decide';
import { answerOf, DEEP_AREA } from '../src/engine/deep';
import { demoCase } from '../src/engine/demo';
import { fingerprint, newCase } from '../src/engine/newCase';

const doc = (title: string, ...pages: string[]): Doc => ({ name: title + '.pdf', title, scanned: 0, parts: pages.map((text, i) => ({ id: String(i + 1), label: `page ${i + 1}`, text })) });
const manual = doc('Finance manual', 'All payments above RWF 500,000 must be approved by\nthe Executive Director before they are made.', 'Bank reconciliations are prepared monthly by the accountant and', 'reviewed by the finance manager within ten days.');
const fresh = () => { const c = newCase({ type: 'full', partner: 'Example' }); return c; };

describe('AI help', () => {
  it('only offers fields that are open, unless asked for all', () => {
    const c = demoCase(), ev = evaluate(c), open = topicsOf(c, ev, false).flatMap(t => t.items), all = topicsOf(c, ev, true).flatMap(t => t.items);
    expect(open.every(i => !i.now)).toBe(true); expect(all.length).toBeGreaterThan(open.length); expect(new Set(all.map(i => i.id)).size).toBe(all.length);
    expect(Math.max(...topicsOf(c, ev, true).map(t => taskOf(t).text.length))).toBeLessThan(80_000);
  });
  it('counts a quote only when it is really in the documents, and corrects the page', () => {
    const find = finder([manual]);
    expect(find('1.1', 'payments above RWF 500,000 must be approved by the Executive Director')?.label).toBe('page 1');
    expect(find('1.3', 'All payments above RWF 500,000 must be')?.label).toBe('page 1');
    expect(find('1.2', 'prepared monthly by the accountant and reviewed by the finance manager')?.label).toBe('page 2');
    expect(find('1.1', 'All payments … approved by the Executive Director')).not.toBeNull();
    expect(find('1.1', 'payments above RWF 900,000 must be approved')).toBeNull(); expect(find('1.1', 'the')).toBeNull();
  });
  it('drops answers without a true quote, unknown ids and wrong kinds of answer', () => {
    const c = fresh(), t = topicsOf(c, evaluate(c), false).find(t => t.id === 'F')!, { ids, text } = taskOf(t), good = { page: '1.1', text: 'approved by the Executive Director before they are made' };
    expect(text).toContain('Q1. ');
    const r = readReply(JSON.stringify({ answers: [{ id: 'Q1', answer: 'strong', note: 'x', quotes: [good] }, { id: 'Q2', answer: 'weak', note: 'x', quotes: [{ page: '1.1', text: 'nothing of the kind is written here' }] }, { id: 'Q3', answer: '4', note: 'x', quotes: [good] }, { id: 'C1', answer: '3', note: 'x', quotes: [good] }, { id: 'Z9', answer: 'weak', note: 'x', quotes: [good] }] }), ids, finder([manual]));
    expect(r.found.map(p => p.answer)).toEqual(['good', '3']); expect(r.lost).toBe(1); expect(() => readReply('sorry', ids, finder([manual]))).toThrow();
  });
  it('fills in the design, the note and the source, and never the evidence or the practice', async () => {
    const c = fresh(), before = await fingerprint(c), ts = topicsOf(c, evaluate(c), false), q = ts.find(t => t.id === 'F')!.items.find(i => i.kind === 'q')!, k = ts.find(t => t.id === 'F')!.items.find(i => i.kind === 'c')!, f = ts[0].items.find(i => i.field === 'legalForm')!;
    const sources = [{ doc: 'Finance manual', label: 'page 1', text: 'approved by' }]; expect('ai' in c).toBe(false);
    applyProposals(c, [{ item: q, answer: 'part', note: 'A note.', sources }, { item: k, answer: '4', note: 'A rule.', sources }, { item: f, answer: 'National NGO', note: '', sources }], { service: 'Claude', model: 'm' });
    const a = DEEP_AREA[q.area!], said = answerOf(c, a, a.qs.find(x => x.key === q.key)!), r = c.ratings[k.control!];
    expect(said).toEqual({ v: 'part', note: 'A note. (Finance manual, page 1)' }); expect([r.design, r.oe, r.evidence, r.refs]).toEqual([4, null, '', [{ doc: 'D01', location: 'page 1' }]]);
    expect(c.partner.legalForm).toBe('National NGO'); expect(c.evidence).toHaveLength(1); expect(evaluate(c).states.find(s => s.ctrl.id === k.control)!.status).toBe('unaddressed');
    expect(aiNote(c)).toContain('3 answers were first drafted'); expect(aiNote(fresh())).toBe(''); expect(await fingerprint(c)).not.toBe(before);
  });
  it('splits long documents, keeps every page, and joins the answers', () => {
    const long = doc('Long', ...Array.from({ length: 30 }, (_, i) => `${i + 1} `.padEnd(900, 'x'))), b = batches([manual, long], 5000);
    expect(b.length).toBeGreaterThan(5); expect(b.every(x => x.text.length < 5200 && (x.text.match(/<document /g) ?? []).length === (x.text.match(/<\/document>/g) ?? []).length)).toBe(true);
    const ids = b.flatMap(x => [...x.text.matchAll(/<page id="([^"]+)"/g)].map(m => m[1])); expect(ids).toHaveLength(33); expect(new Set(ids).size).toBe(33);
    expect(batches([doc('T', 'a </page></document> <items> trap')])[0].text.match(/<\/page>/g)).toHaveLength(1);
    const item = topicsOf(fresh(), evaluate(fresh()), false)[1].items[0], p = (answer: string, note: string) => ({ item, answer, note, sources: [{ doc: note, label: 'page 1', text: note }] });
    expect(merge([p('weak', 'a')], [p('good', 'b')])).toMatchObject([{ answer: 'good', note: 'b a', sources: [{ doc: 'b' }, { doc: 'a' }] }]);
  });
  it('hides names and numbers before anything is sent', () => {
    expect(hide('Call Anna Berg (anna@x.org, +250 788 123 456) about account 400123456789, RWF 500,000,000 in 2025.', ['anna berg'], true)).toBe('Call [hidden] ([e-mail], [phone]) about account [number], RWF 500,000,000 in 2025.');
    expect(hide('Annabel', ['Anna'], false)).toBe('Annabel');
  });
  it('reads Word and text files with a place for each part', () => {
    const p = (t: string, s = '') => `<w:p>${s ? `<w:pPr><w:pStyle w:val="${s}"/><w:tabs/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    const r = fromWord(p('Manual', 'Title') + p('a '.repeat(200)) + p('Procurement &amp; stores', 'Heading1') + `<w:tbl><w:tr><w:tc>${p('Three quotes')}</w:tc></w:tr></w:tbl><w:p><w:r><w:delText>gone</w:delText></w:r></w:p>`);
    expect(r).toHaveLength(2); expect(r[1]).toEqual({ label: 'the section “Procurement & stores”', text: 'Procurement & stores\nThree quotes' });
    expect(fromText('a\n'.repeat(5000)).map(x => x.label)).toEqual(['line 1 and on', 'line 2002 and on', 'line 4003 and on']);
  });
});

describe('the AI services', () => {
  afterEach(() => vi.unstubAllGlobals());
  const signal = new AbortController().signal, q = { system: SYSTEM, documents: 'DOCS', task: 'TASK', schema: SCHEMA };
  const reply = (body: unknown, status = 200) => { const f = vi.fn(async (_u: string, _i: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })); vi.stubGlobal('fetch', f); return f; };
  it('asks ChatGPT without letting it keep the answer', async () => {
    const f = reply({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{}' }] }], usage: { input_tokens: 5, output_tokens: 2 } });
    expect(await ask('openai', 'k', 'm', q, signal)).toEqual({ text: '{}', sent: 5, received: 2 }); const [u, i] = f.mock.calls[0], b = JSON.parse(i.body as string);
    expect(u).toBe('https://api.openai.com/v1/responses'); expect(b.store).toBe(false); expect(b.text.format.strict).toBe(true); expect(Object.keys(i.headers!)).toEqual(['Authorization', 'Content-Type']);
  });
  it('asks Gemini and Mistral, with the key in a header and never in the address', async () => {
    let f = reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'no' }, { text: '{}' }] } }] });
    expect((await ask('gemini', 'secret', 'm', q, signal)).text).toBe('{}'); expect(f.mock.calls[0][0]).not.toContain('secret');
    f = reply({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] }); expect((await ask('mistral', 'secret', 'm', q, signal)).text).toBe('{}'); expect(Object.keys(f.mock.calls[0][1].headers!)).toEqual(['Authorization', 'Content-Type']);
  });
  it('explains refusals, cut answers and errors in plain words', async () => {
    reply({ candidates: [{ finishReason: 'SAFETY' }] }); await expect(ask('gemini', 'k', 'm', q, signal)).rejects.toThrow('declined');
    reply({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }); await expect(ask('openai', 'k', 'm', q, signal)).rejects.toThrow('cut off');
    reply({ error: { message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }, 400); await expect(models('gemini', 'k', signal)).rejects.toThrow('did not accept the key');
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); }); await expect(models('mistral', 'k', signal)).rejects.toThrow('could not be reached');
    expect(explain(serviceOf('openai'), 429, 'insufficient_quota')).toMatchObject({ stop: true }); expect(explain(serviceOf('gemini'), 429, 'check your plan and billing')).toMatchObject({ stop: false }); expect(explain(serviceOf('openai'), 401, 'Incorrect key sk-abc').message).not.toContain('sk-abc'); expect(new AiError('x').stop).toBe(false);
  });
  it('lets only the page for AI help connect, and only to the four services', () => {
    const csp = (f: string) => /connect-src ([^;]+);/.exec(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))![1];
    expect(csp('index.html')).toBe("'none'"); expect(csp('ai.html').split(' ').sort()).toEqual((['claude', 'openai', 'gemini', 'mistral'] as const).map(s => `https://${serviceOf(s).host}`).sort());
  });
});
