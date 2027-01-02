// The project documents: what the AI may fill in, which quotes and amounts count, and that old cases keep their fingerprint.
import { describe, expect, it } from 'vitest';
import { aiNote, taskOf, type Item } from '../src/ai/ask';
import { docKind, amountIn, applyProject, costSum, mergeProject, projectTopics, readProject, toAmount } from '../src/ai/project';
import { fromSheets, fromText, hide } from '../src/ai/docs';
import { finder } from '../src/ai/places';
import { CONTROL } from '../src/engine/library';
import { evaluate } from '../src/engine/decide';
import { demoCase } from '../src/engine/demo';
import { followOn } from '../src/engine/followOn';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import { DUTY_KINDS, dutiesFor, hasProject, passed, stateText } from '../src/engine/project';
import type { Case } from '../src/engine/types';

const fresh = () => newCase({ type: 'full', partner: 'Hope Centre', controller: 'C' });
const AGREE = { name: 'agreement.pdf', title: 'Grant agreement', parts: fromText('Article 2 Amount\nThe Donor shall contribute up to SEK 12,500,000 to the Project.\n\nArticle 5 Reports\n5.1 The Partner shall submit an annual financial report no later than 31 March each year.\n5.2 The Donor shall reply to the report within 60 days of receiving it.') };
const BUDGET = { name: 'budget.xlsx', title: 'Budget', parts: fromSheets([{ name: 'Total', rows: [['Line', 'SEK'], ['Project manager', 1200000], [], ['Accountant', 800000.5], ['Vehicles', 450000], [null, null]] }]) };
const find = finder([AGREE, BUDGET] as never);
const idsOf = (c: Case, all = true) => { const by: Record<string, Item> = {}; for (const t of projectTopics(c, null, all)) for (const i of t.items) by[i.id] = i; return by; };
const row = (x: object) => ({ id: '', text: '', note: '', when: '', date: '', amount: '', kind: '', quotes: [], ...x });
const read = (c: Case, answers: object[]) => readProject(c, JSON.stringify({ answers }), idsOf(c), find);
const q = (text: string, page = '1') => [{ page, text }];
const REPORT = { id: 'L-them', text: 'Submit an annual financial report', when: 'no later than 31 March each year', date: '2027-03-31', kind: 'report', quotes: q('The Partner shall submit an annual financial report no later than 31 March each year') };

describe('the project documents', () => {
  it('link every kind of commitment to controls that exist', () => { for (const k of DUTY_KINDS) for (const id of k.controls) expect(CONTROL[id], id).toBeTruthy(); });
  it('ask for what is missing, and for everything when told to', () => {
    const c = fresh(); c.contribution.title = 'X'; const open = projectTopics(c, null, false), all = projectTopics(c, null, true), n = (l: typeof all) => l.flatMap(t => t.items);
    expect(n(open).some(i => i.field === 'title')).toBe(false); expect(n(all).some(i => i.field === 'title')).toBe(true); expect(new Set(n(all).map(i => i.id)).size).toBe(n(all).length); expect(n(open).filter(i => i.kind === 'l')).toHaveLength(6);
    expect(taskOf(all[1]).text).toContain('L1. Every legal obligation');
  });
  it('guess the kind of document from its name', () => { expect(['Budget 2027.xlsx', 'Grant agreement signed.pdf', 'Appraisal memo.docx', 'Project proposal.pdf', 'scan001.pdf'].map(docKind)).toEqual(['Budget', 'Agreement', 'Appraisal', 'Project document', 'Other']); });
  it('read a spreadsheet so that a quote leads to its row, and long amounts are not hidden as account numbers', () => {
    expect(find('2', 'Project manager | 1,200,000')).toMatchObject({ doc: 'Budget', label: 'row 2, sheet “Total”' }); expect(find('2', 'Vehicles | 450,000')?.label).toBe('row 5, sheet “Total”');
    expect(hide(fromSheets([{ name: 'A', rows: [[1234567890]] }])[0].text, [], true)).toBe('1,234,567,890');
  });
  it('understand amounts only when they are plain', () => {
    expect(['1,800,000', '1 800 000.50', 'SEK 5', '12,5', '', '2e6', '12500000'].map(toAmount)).toEqual([1800000, 1800000.5, null, null, null, null, 12500000]);
    const s = (text: string) => [{ doc: '', label: '', text }];
    expect([s('up to SEK 12,500,000 in all'), s('12 500 000 kronor'), s('12.500.000'), s('SEK 12.5 million'), s('12500000')].map(x => amountIn(12500000, x))).toEqual([true, true, true, true, true]);
    expect([s('SEK 112,500,000'), s('12,500,000,000'), s('12,500')].map(x => amountIn(12500000, x))).toEqual([false, false, false]);
  });
  it('keep an entry only with a true quote, and mark an amount that is not in it', () => {
    const c = fresh(), r = read(c, [row(REPORT), row(REPORT), row({ id: 'L-them', text: 'Keep records for ten years', kind: 'records', quotes: q('The Partner shall keep all records for ten years after the end') }),
      row({ id: 'F-ceiling', amount: '12500000', quotes: q('The Donor shall contribute up to SEK 12,500,000 to the Project') }), row({ id: 'F-donorAnnual', amount: '4000000', quotes: q('The Donor shall contribute up to SEK 12,500,000 to the Project') }),
      row({ id: 'F-supportForm', text: 'The code is C01.', quotes: q('The Donor shall contribute up to SEK 12,500,000 to the Project') }), row({ id: 'F-forwarding', text: 'perhaps', quotes: q('The Donor shall contribute up to SEK 12,500,000 to the Project') }), row({ id: 'nothing', text: 'x' })]);
    expect(r.lost).toBe(1); expect(r.found.map(p => p.answer)).toEqual(['Submit an annual financial report', '12500000', '4000000', 'C01']); expect(r.found.map(p => !!p.odd)).toEqual([false, false, true, false]);
    expect(r.found[0].sources[0].label).toMatch(/5\.1/); expect(() => readProject(c, 'sorry', idsOf(c), find)).toThrow();
  });
  it('put what is accepted in its place, rate nothing, and add the cost lines up', async () => {
    const c = fresh(), rated = JSON.stringify([c.ratings, c.deep, c.gate, c.context]), r = read(c, [row({ ...REPORT, note: 'Draft' }), row({ id: 'L-us', text: 'Answer the report', when: 'within 60 days', kind: 'nonsense', quotes: q('The Donor shall reply to the report within 60 days of receiving it') }),
      row({ id: 'F-ceiling', amount: '12,500,000', quotes: q('The Donor shall contribute up to SEK 12,500,000 to the Project') }), row({ id: 'F-about', text: 'Reports.', quotes: q('The Donor shall reply to the report within 60 days of receiving it') }),
      row({ id: 'L-cost', text: 'Project manager', amount: '1200000', kind: 'Salaries', quotes: q('Project manager | 1,200,000', '2') }), row({ id: 'L-cost', text: 'Accountant', amount: '800000.50', kind: 'Salaries', quotes: q('Accountant | 800,000.5', '2') }),
      row({ id: 'F-buildings', text: 'Vehicles', amount: '450000', quotes: q('Vehicles | 450,000', '2') }), row({ id: 'L-sub', text: 'Umoja', when: 'Rwanda', amount: '', quotes: q('The Donor shall reply to the report within 60 days of receiving it') }),
      row({ id: 'L-pay', text: 'First payment', date: '2027-02-30', quotes: q('The Donor shall reply to the report within 60 days of receiving it') }), row({ id: 'L-risk', text: 'Reports are late', quotes: q('The Donor shall reply to the report within 60 days of receiving it') })]);
    expect(r.lost).toBe(0); expect(r.found).toHaveLength(10); expect(costSum(r.found)).toBe(2000000.5);
    applyProject(c, r.found, { service: 'Mistral', model: 'm' }, { 'Grant agreement': 'Agreement', Budget: 'Budget' });
    expect(c.project!.duties).toMatchObject([{ id: 'K01', side: 'them', kind: 'report', state: '', date: '2027-03-31', note: 'Draft' }, { id: 'K02', side: 'us', kind: 'other', state: '' }]);
    expect(c.contribution.ceiling).toBe(12500000); expect(c.budget.costs.Salaries).toBe(2000000.5); expect(c.budget.items.buildings).toMatchObject({ found: 'yes', amount: 450000, ref: 'Vehicles' });
    expect(c.forwarding[0]).toMatchObject({ name: 'Umoja', country: 'Rwanda', planned: null }); expect(c.engagement.modules.forwarding).toBe('yes'); expect(c.tranches[0]).toMatchObject({ label: 'First payment', date: '' }); expect(c.risks[0]).toMatchObject({ likelihood: null, source: expect.stringContaining('Grant agreement') });
    expect(c.evidence.map(d => [d.title, d.type, d.source])).toEqual([['Grant agreement', 'Agreement', 'Donor'], ['Budget', 'Budget', 'Donor']]); expect(JSON.stringify([c.ratings, c.deep, c.gate, c.context])).toBe(rated);
    expect(aiNote(c)).toMatch(/10 facts and commitments were first taken out.*Grant agreement; Budget/); expect(aiNote(c)).not.toMatch(/answers were/);
    // The same documents again give nothing twice.
    expect(read(c, [row(REPORT), row({ id: 'L-sub', text: 'UMOJA', quotes: q('The Donor shall reply to the report within 60 days of receiving it') })]).found).toHaveLength(0);
    expect(() => evaluate(c)).not.toThrow();
  });
  it('mention a difference between two parts instead of choosing in silence', () => {
    const c = fresh(), a = read(c, [row({ id: 'F-period', text: '2027–2029', quotes: q('The Partner shall submit an annual financial report') })]).found, b = read(c, [row({ id: 'F-period', text: '2027–2030', quotes: q('The Donor shall reply to the report within 60 days') }), row(REPORT)]).found, m = mergeProject(a, b);
    expect(m).toHaveLength(2); expect(m[0]).toMatchObject({ answer: '2027–2029', note: expect.stringContaining('2027–2030') });
  });
  it('show commitments with their controls, and say when a date has passed', () => {
    const c = demoCase(), d = c.project!.duties; expect(hasProject(c)).toBe(true); expect(dutiesFor(c, 'F.08').every(x => x.side === 'them')).toBe(true); expect(dutiesFor(c, 'F.08').length).toBeGreaterThan(0);
    const x = { ...d[0], state: '' as const, date: '2026-01-01' }; expect(passed(x, '2026-01-02')).toBe(true); expect(passed(x, '2026-01-01')).toBe(false); expect(stateText(x, '2026-01-02')).toBe('The date has passed'); expect(passed({ ...x, state: 'met' }, '2027-01-01')).toBe(false);
  });
  it('follow into the next assessment, without last time’s answers', () => {
    const c = demoCase(); c.project!.duties[0].state = 'met'; const n = followOn(c, evaluate(c)); expect(n.project!.duties).toHaveLength(c.project!.duties.length); expect(n.project!.duties.every(d => !d.state && !d.note)).toBe(true); expect(c.project!.duties[0].state).toBe('met');
  });
  it('leave the fingerprint of an older case alone', async () => { const c = fresh(), f = await fingerprint(c); expect(hasProject(c)).toBe(false); expect(await fingerprint(normalise(JSON.parse(JSON.stringify(c))))).toBe(f); });
});
it('an article is called an article and not a paragraph', () => { expect(find('1.1', 'The Donor shall contribute up to SEK 12,500,000')?.label).toMatch(/^Article 2/); });
