import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiNote, applyProposals, batches, merge, readReply, SCHEMA, SYSTEM, taskOf, topicsOf } from '../src/ai/ask';
import { fromPages, fromText, hide, type Doc } from '../src/ai/docs';
import { clauses, finder } from '../src/ai/places';
import { fromWord } from '../src/ai/word';
import { kindFor, label, modelFor, suggest, type AiTask } from '../src/ai/models';
import { loadAi, saveAi } from '../src/ai/settings';
import { AiError, ask, explain, models, serviceOf, type ServiceId } from '../src/ai/services';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/engine/decide';
import { answerOf, DEEP_AREA } from '../src/engine/deep';
import { demoCase } from '../src/engine/demo';
import { fingerprint, newCase } from '../src/engine/newCase';

const doc = (title: string, ...pages: string[]): Doc => ({ name: title + '.pdf', title, scanned: 0, parts: pages.map((text, i) => ({ id: String(i + 1), page: i + 1, text })) });
const manual = doc('Finance manual', 'All payments above RWF 500,000 must be approved by\nthe Executive Director before they are made.', 'Bank reconciliations are prepared monthly by the accountant and', 'reviewed by the finance manager within ten days.');
const fresh = () => { const c = newCase({ type: 'full', partner: 'Example' }); return c; };

describe('models', () => {
  const claude = ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-opus-5-6', 'claude-opus-4-20250514', 'claude-sonnet-5-6', 'claude-sonnet-5-10', 'claude-fable-5-2'];
  it('suggests the newest of the right kind for each task, with a stronger and a cheaper one', () => {
    const ids = (s: ServiceId, t: AiTask, l: string[]) => suggest(s, t, l).map(o => `${o.role} ${o.id}`);
    expect(ids('claude', 'manuals', claude)).toEqual(['best claude-sonnet-5-10', 'up claude-opus-5-6', 'down claude-haiku-5-5']); expect(ids('claude', 'ledger', claude)).toEqual(['best claude-opus-5-6', 'up claude-fable-5-2', 'down claude-sonnet-5-10']);
    const g = ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna']; expect(ids('openai', 'ledger', g)).toEqual(['best gpt-6.2-sol', 'up gpt-6.3-astra', 'down gpt-6.1-terra']); expect(ids('openai', 'manuals', g)[2]).toBe('down gpt-6-luna');
    expect(ids('gemini', 'manuals', ['gemini-3.8-flash', 'gemini-3.10-flash', 'gemini-3.5-flash-lite', 'gemini-4-neon', 'gemini-4-carbon'])).toEqual(['best gemini-3.10-flash', 'up gemini-4-neon', 'down gemini-3.5-flash-lite']);
    for (const t of ['manuals', 'ledger'] as const) expect(ids('mistral', t, ['mistral-small-latest', 'mistral-large-latest', 'mistral-medium-latest'])).toEqual(['best mistral-large-latest', 'down mistral-small-latest']);
    expect(ids('claude', 'ledger', ['claude-haiku-5-5'])).toEqual(['best claude-haiku-5-5']); expect(suggest('openai', 'ledger', ['o9'])).toEqual([]); expect(kindFor('gemini', 'ledger')).toBe('Gemini Neon');
  });
  it('keeps a choice for each task, and reads settings from before', () => {
    const ai = { service: 'claude' as const, key: 'k', keep: false, list: claude, picked: { ledger: 'claude-haiku-5-5' } }; expect(modelFor(ai, 'ledger')).toBe('claude-haiku-5-5'); expect(modelFor(ai, 'manuals')).toBe('claude-sonnet-5-10'); expect(modelFor({ ...ai, list: [], picked: {} }, 'manuals')).toBe('');
    const store = new Map<string, string>(), fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }; vi.stubGlobal('sessionStorage', fake); vi.stubGlobal('localStorage', { ...fake, getItem: () => null });
    store.set('lod-ai', JSON.stringify({ service: 'claude', key: 'k', model: 'claude-opus-5-5', keep: false })); expect(loadAi()).toMatchObject({ list: [], picked: { manuals: 'claude-opus-5-5', ledger: 'claude-opus-5-5' } }); saveAi(ai); expect(loadAi()).toMatchObject({ list: claude, picked: { ledger: 'claude-haiku-5-5' } });
    store.set('lod-ai', '{"service":"other","key":"k"}'); expect(loadAi()).toBeNull();
  });
  it('writes names that people recognise', () => { for (const [a, b] of [['claude-opus-5-6', 'Claude Opus 5.6'], ['claude-haiku-4-5-20251001', 'Claude Haiku 4.5 (20251001)'], ['gpt-6.2-sol', 'GPT-6.2 Sol'], ['gpt-5.5-2026-04-23', 'GPT-5.5 (2026-04-23)'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'], ['mistral-large-latest', 'Mistral Large']]) expect(label(a)).toBe(b); });
});
describe('AI help', () => {
  it('only offers fields that are open, unless asked for all', () => {
    const c = demoCase(), ev = evaluate(c), open = topicsOf(c, ev, false).flatMap(t => t.items), all = topicsOf(c, ev, true).flatMap(t => t.items);
    expect(open.every(i => !i.now)).toBe(true); expect(all.length).toBeGreaterThan(open.length); expect(new Set(all.map(i => i.id)).size).toBe(all.length);
    expect(Math.max(...topicsOf(c, ev, true).map(t => taskOf(t).text.length))).toBeLessThan(80_000);
  });
  it('counts a quote only when it is really in the documents, and corrects the page', () => {
    const find = finder([manual]);
    expect(find('1.1', 'payments above RWF 500,000 must be approved by the Executive Director')?.label).toBe('paragraph 1 on page 1');
    expect(find('1.3', 'All payments above RWF 500,000 must be')?.label).toBe('paragraph 1 on page 1');
    expect(find('1.2', 'prepared monthly by the accountant and reviewed by the finance manager')).toEqual({ doc: 'Finance manual', label: 'paragraph 1 on page 2', text: 'prepared monthly by the accountant and reviewed by the finance manager' });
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
    const sources = [{ doc: 'Finance manual', label: 'paragraph 4.2, page 1', text: 'approved by' }]; expect('ai' in c).toBe(false);
    applyProposals(c, [{ item: q, answer: 'part', note: 'A note.', sources }, { item: k, answer: '4', note: 'A rule.', sources }, { item: f, answer: 'National NGO', note: '', sources }], { service: 'Claude', model: 'm' });
    const a = DEEP_AREA[q.area!], said = answerOf(c, a, a.qs.find(x => x.key === q.key)!), r = c.ratings[k.control!];
    expect(said).toEqual({ v: 'part', note: 'A note.\nSource: Finance manual, paragraph 4.2, page 1: “approved by”' }); expect([r.design, r.oe, r.evidence, r.refs]).toEqual([4, null, '', [{ doc: 'D01', location: 'paragraph 4.2, page 1' }]]);
    expect(r.observation).toBe('A rule.\nSource: Finance manual, paragraph 4.2, page 1: “approved by”'); expect(c.evidence[0].note).toBe('Legal form: paragraph 4.2, page 1: “approved by”');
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
  const p = (t: string, s = '', num = '') => `<w:p>${s || num ? `<w:pPr>${s ? `<w:pStyle w:val="${s}"/>` : ''}${num ? `<w:numPr><w:ilvl w:val="${num}"/><w:numId w:val="1"/></w:numPr>` : ''}<w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  it('reads Word files with sections, pages and the numbers Word works out', () => {
    const r = fromWord(p('Manual', 'Title') + p('a '.repeat(200)) + p('Procurement &amp; stores', 'Heading1') + `<w:tbl><w:tr><w:tc>${p('Three quotes')}</w:tc><w:tc>${p('Above 100')}</w:tc></w:tr></w:tbl><w:p w:rsidR="1"/><w:p><w:r><w:delText>gone</w:delText></w:r></w:p>`);
    expect(r.title).toBe('Manual'); expect(r.parts).toHaveLength(2); expect(r.parts[1]).toEqual({ section: 'Procurement & stores', text: 'Procurement & stores\n\nThree quotes | Above 100' });
    const lvl = (i: number, fmt: string, t: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${t}"/></w:lvl>`, numbers = `<w:abstractNum w:abstractNumId="7">${lvl(0, 'decimal', '%1.')}${lvl(1, 'decimal', '%1.%2')}${lvl(2, 'lowerLetter', '(%3)')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num>`;
    const w = fromWord([p('Finance', '', '0'), p('Budgets', '', '1'), p('Payments', '', '1'), p('Two people sign every payment.', '', '2'), '<w:p><w:r><w:lastRenderedPageBreak/><w:t>The director signs last.</w:t></w:r></w:p>', p('Purchasing', '', '0'), p('Three written quotes are needed.', '', '1')].join(''), numbers);
    expect(w.parts.map(x => [x.page, x.text])).toEqual([[1, '1. Finance\n\n1.1 Budgets\n\n1.2 Payments\n\n(a) Two people sign every payment.'], [2, 'The director signs last.\n\n2. Purchasing\n\n2.1 Three written quotes are needed.']]);
    const find = finder([{ name: 'm.docx', title: 'Manual', scanned: 0, parts: w.parts.map((x, i) => ({ id: String(i + 1), ...x })) }]);
    expect(find('1.1', 'two people sign every payment')).toEqual({ doc: 'Manual', label: 'paragraph 1.2, page 1', text: 'Two people sign every payment.' }); expect(find('1.2', 'Three written quotes')?.label).toBe('paragraph 2.1, page 2');
  });
  it('names the paragraph, also without numbers or pages', () => {
    const find = finder([doc('Policy', 'Staff policy\n\nEveryone has a contract\nin writing.\n\nLeave is 18 days a year.'), { name: 'n.txt', title: 'Notes', scanned: 0, parts: fromText('First thing here.\n\nSecond thing over here.').map((x, i) => ({ id: String(i + 1), ...x })) }]);
    expect(find('1.1', 'Leave is 18 days a year')?.label).toBe('paragraph 3 on page 1'); expect(find('1.1', 'contract in writing. Leave is')?.label).toBe('paragraph 2 on page 1');
    expect(find('2.1', 'Second thing over here')?.label).toBe('paragraph 2 (the file has no page numbers)');
    const lines = (...ys: number[]) => fromPages([{ n: 4, items: ys.map((y, i) => ({ s: `Line ${'abcdef'[i]}`, x: 0, y, w: 50, h: 10 })) }])[0]; expect(lines(10, 24, 38, 66, 80)).toEqual({ page: 4, text: 'Line a\nLine b\nLine c\n\nLine d\nLine e' });
  });
  it('gives the words of the document, not the AI’s version of them', () => {
    const find = finder([doc('M', 'The limit is 1.5% of the budget (see Annex B). “Always” ask.')]);
    expect(find('1.1', 'the LIMIT is 15% of the budget see Annex B')?.text).toBe('The limit is 1.5% of the budget (see Annex B).'); expect(find('1.1', 'limit is … “Always” ask')?.text).toBe('limit is … “Always” ask.');
  });
  it('follows paragraph numbers and is not misled by contents, lists, amounts and cross-references', () => {
    const at = (...l: string[]) => { const m = clauses(l); return l.map((_, i) => m.get(i)); };
    expect(at('4.1 Payments ........ 12', '1. General', '1.1 Purpose', 'more than', '2.5 million is', '2.5 USD a day', '1.2 Scope', '1. First', '2. Second', '2. Staff', '2.1 Hiring', 'Section 9 of the law', '3.10 Too far? No'))
      .toEqual([undefined, '1', '1.1', undefined, undefined, undefined, '1.2', '1.2, item 1', '1.2, item 2', '2', '2.1', undefined, '3.10']);
    expect(at('Article 5: Audit', '1. The board', 'Annex B Forms', '1.1 Request')).toEqual(['Article 5', 'Article 5, item 1', 'Annex B', 'Annex B, 1.1']);
    expect(at('1. Purpose', 'text', '2. Payments', '1. Check the invoice.', '2. Sign it.', '3. Travel')).toEqual(['1', undefined, '2', '2, item 1', '2, item 2', '3']);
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
