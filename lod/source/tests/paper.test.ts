import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { emptyRating, controlState } from '../src/engine/assess';
import { evaluate } from '../src/engine/decide';
import { demoCase } from '../src/engine/demo';
import { CONTROL, CONTROLS } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';
import { applyForm, current, parseNumber, problem } from '../src/form/apply';
import { BOX, caseTag, CODE, decode, encode, formPages, hash, layout, MARK, MARKS, PAGE, signature, type Desc, type Part } from '../src/form/layout';
import { fieldName } from '../src/form/names';
import { makeCaseForm } from '../src/form/pdf';
import { homography, readPage } from '../src/form/read';

const ALL: Part[] = ['basics', 'gate', 'context', 'controls', 'budget', 'finance'];
const SIGN = 237144345;
const page = (id: string): Desc => formPages(ALL).find(p => p.ids.includes(id))!;

/** Draws a page as a scanner or a crooked photo would see it. `q` is where the four paper corners land. */
function scan(d: Desc, marks: Record<string, 'x' | 'full'>, q?: [number, number][], tag = 0) {
  const w = 1300, h = 1800, data = new Uint8Array(w * h).fill(90), S = 4, P = new Uint8Array(PAGE.w * S * PAGE.h * S).fill(235), l = layout(d);
  const fill = (x: number, y: number, a: number, b: number) => { for (let i = Math.round(y * S); i < (y + b) * S; i++) for (let k = Math.round(x * S); k < (x + a) * S; k++) P[i * PAGE.w * S + k] = 30; };
  for (const [x, y] of MARKS) fill(x - MARK / 2, y - MARK / 2, MARK, MARK);
  encode(d, tag).forEach((b, i) => { if (b) fill(CODE.x + i * CODE.cell, CODE.y, CODE.cell, CODE.h); });
  for (const g of l.groups) for (const o of g.options) {
    fill(o.x, o.y, BOX, 0.8); fill(o.x, o.y + BOX - 0.4, BOX, 0.8); fill(o.x, o.y, 0.8, BOX); fill(o.x + BOX - 0.4, o.y, 0.8, BOX);
    const m = marks[`${g.id}=${o.value}`]; if (m === 'full') fill(o.x, o.y, BOX, BOX); if (m === 'x') for (let t = 0; t < 11; t += 0.2) { fill(o.x + t, o.y + t, 1, 1); fill(o.x + 10 - t, o.y + t, 1, 1); }
  }
  const back = homography(q ?? [[30, 20], [1260, 20], [1260, 1761], [30, 1761]], [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = back(x, y), i = Math.floor(u * S), k = Math.floor(v * S); if (i >= 0 && k >= 0 && i < PAGE.w * S && k < PAGE.h * S) data[y * w + x] = P[k * PAGE.w * S + i] * (0.6 + 0.4 * x / w); }
  return { data, w, h };
}
const got = (r: ReturnType<typeof readPage>) => { if (!r.ok) throw new Error(r.why); return Object.fromEntries(r.page.groups.map(g => [g.group.id, g])); };

describe('the pages', () => {
  const pages = formPages(ALL);
  it('ask about every control once, and nothing falls off the page', () => {
    expect(pages.flatMap(p => p.ids)).toEqual(CONTROLS.map(c => c.id));
    for (const p of pages) { const l = layout(p); for (const w of l.writes) expect(w.rect.y + w.rect.h).toBeLessThan(806); for (const g of l.groups) for (const o of g.options) { expect(o.y + BOX).toBeLessThan(806); expect(o.x + BOX).toBeLessThan(550); } }
  });
  it('carry a code that comes back unchanged, and notice every single damaged cell', () => {
    for (const p of pages) { const b = encode(p, 77); expect(decode(b)).toEqual({ desc: p, tag: 77 }); for (let i = 0; i < b.length; i++) { const x = [...b]; x[i] ^= 1; expect(decode(x)).toBeNull(); } }
  });
  it('keep their place: forms already printed stay readable', () => {
    // If this fails, printed forms can no longer be read. Update the number only when that is intended.
    expect(hash(pages.map(p => signature(layout(p))).join())).toBe(SIGN);
  });
  it('for one assessment hold only its own questions, and can leave out what is answered', () => {
    const c = newCase({ type: 'followup' }), scope = CONTROLS.filter(x => controlState(x, c).inScope).map(x => x.id);
    expect(formPages(['controls'], c).flatMap(p => p.ids)).toEqual(scope); expect(formPages(['gate'], c).some(p => p.kind === 'gate')).toBe(false);
    c.ratings[scope[0]] = { ...emptyRating(), evidence: 'notprovided' }; expect(formPages(['controls'], c, true).flatMap(p => p.ids)).toEqual(scope.slice(1));
  });
});

describe('reading a page', () => {
  const d = page('S.05'), marks = { 'c:S.05:ev=verified': 'x', 'c:S.05:d=4': 'x', 'c:S.05:o=2': 'x', 'c:S.05:o=3': 'full', 'c:S.05:doc=1': 'x', 'c:S.05:doc=12': 'x' } as const;
  it.each([['straight', undefined], ['a crooked photo', [[120, 60], [1200, 130], [1150, 1700], [60, 1640]]], ['upside down', [[1260, 1761], [30, 1761], [30, 20], [1260, 20]]]] as [string, [number, number][] | undefined][])('%s', (_, q) => {
    const r = readPage(scan(d, marks, q, 9)), g = got(r);
    expect(r.ok && r.page.tag).toBe(9); expect(g['c:S.05:ev'].values).toEqual(['verified']); expect(g['c:S.05:d'].values).toEqual(['4']); expect(g['c:S.05:doc'].values).toEqual(['1', '12']);
    expect(g['c:S.05:o']).toMatchObject({ values: ['2'], unsure: '' }); expect(Object.values(g).filter(x => x.unsure)).toEqual([]);
  });
  it('asks when two boxes are crossed or the only mark is a filled box', () => {
    const g = got(readPage(scan(d, { 'c:S.05:d=4': 'x', 'c:S.05:d=5': 'x', 'c:S.05:o=1': 'full' })));
    expect(g['c:S.05:d'].values).toEqual([]); expect(g['c:S.05:d'].unsure).not.toBe(''); expect(g['c:S.05:o'].unsure).not.toBe('');
  });
  it('refuses a page with a corner cut off, and a picture of something else', () => {
    expect(readPage(scan(d, {}, [[-150, -150], [1260, 20], [1260, 1761], [30, 1761]]))).toEqual({ ok: false, why: 'corners' });
    expect(readPage({ data: new Uint8Array(400 * 600).fill(200), w: 400, h: 600 }).ok).toBe(false);
  });
});

describe('putting answers into the assessment', () => {
  it('gives the same rating as entering it in the app', () => {
    const c = newCase({ type: 'full' }); c.engagement.modules.forwarding = 'yes';
    applyForm(c, { checks: { 'c:S.05:ev': ['verified'], 'c:S.05:d': ['4'], 'c:S.05:o': ['3'], 'c:S.05:doc': ['2'] }, texts: { 'doc:2': 'Sub-grant manual', 'c:S.05:page': 'p. 14', 'c:S.05:obs': 'Three files checked' } });
    expect(c.evidence).toHaveLength(1); expect(c.ratings['S.05'].refs).toEqual([{ doc: c.evidence[0].id, location: 'p. 14' }]);
    expect(controlState(CONTROL['S.05'], c)).toMatchObject({ status: 'rated', effective: 3, issues: [] });
  });
  it('never erases, never lists a document twice, and can be applied again', () => {
    const c = demoCase(), before = structuredClone(c); applyForm(c, { checks: {}, texts: {} }); expect(c).toEqual(before);
    const a = { checks: { 'c:S.05:doc': ['1'] }, texts: { 'doc:1': c.evidence[0].title } }, n = c.evidence.length; applyForm(c, a); applyForm(c, a); expect(c.evidence).toHaveLength(n);
  });
  it('sends the written line to the right place', () => {
    const c = newCase({ type: 'full' }); applyForm(c, { checks: { 'c:O.01:ev': ['na'], 'c:O.02:ev': ['scope'], 'x:cash': ['unknown'], 'g:funds': ['yes'], 'b:sitting': ['yes'], fwd: ['no'], type: ['followup'] }, texts: { 'c:O.01:obs': 'New body', 'c:O.02:obs': 'No access', 'x:cash:note': 'Not told', 'b:sitting:amount': '14 500', 'f:totalIncome': '1,450,000', date: '2026-02-31' } });
    expect(c.ratings['O.01'].naReason).toBe('New body'); expect(c.ratings['O.02'].scopeReason).toBe('No access'); expect(c.context.scores.cash).toEqual({ score: null, unknown: true, note: 'Not told' });
    expect(c.budget.items.sitting.amount).toBe(14500); expect(c.finHealth.totalIncome).toBe(1450000); expect(c.engagement.type).toBe('followup'); expect(c.engagement.date).not.toBe('2026-02-31');
    for (const id of ['type', 'fwd', 'g:funds', 'x:cash', 'b:sitting', 'c:O.01:ev']) expect(current(c, id)).not.toBe('');
  });
  it('every group and field on every page has somewhere to go', () => {
    const c = newCase(), checks: Record<string, string[]> = {}, texts: Record<string, string> = {};
    for (const p of formPages(ALL)) { for (const g of layout(p).groups) checks[g.id] = [g.options[0].value]; for (const w of layout(p).writes) texts[w.id] = w.kind === 'number' ? '7' : w.kind === 'date' ? '2026-05-04' : `T ${w.id}`; }
    const json = (x: object) => JSON.stringify(x); applyForm(c, { checks, texts });
    for (const [k, v] of Object.entries(texts)) if (v.startsWith('T ')) expect(json(c).toLowerCase(), k).toContain(v.toLowerCase());
    expect(Object.keys(c.ratings)).toHaveLength(CONTROLS.length); expect(evaluate(c).verdict).toBeTruthy();
  });
  it('reads numbers as people write them', () => { for (const [s, n] of [['1 800 000', 1800000], ['1,800,000', 1800000], ['1.800.000', 1800000], ['1.800,50', 1800.5], ['12.5', 12.5], ['EUR 400', 400], ['-3000', -3000], ['abc', null]] as const) expect(parseNumber(s), s).toBe(n); expect(problem('date', '31/12/2026')).not.toBe(''); });
});

it('the PDF opens, and has one named field for every box and frame', async () => {
  const c = demoCase(), b = await makeCaseForm(ALL, c), doc = await PDFDocument.load(b), names = doc.getForm().getFields().map(f => f.getName()), pages = formPages(ALL, c).map(layout);
  expect(doc.getPageCount()).toBe(pages.length); expect(new Set(names).size).toBe(names.length);
  expect(names.sort()).toEqual(pages.flatMap(l => [...l.groups.flatMap(g => g.options.map(o => fieldName(g.id, o.value))), ...l.writes.map(w => fieldName(w.id))]).sort());
  expect(caseTag(c.id)).toBeGreaterThan(0); expect(caseTag()).toBe(0);
});
