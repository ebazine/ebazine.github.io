import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { itemsOf } from '../src/audit/pdftext';
import { evaluate } from '../src/engine/decide';
import { ENG_TYPES } from '../src/engine/defaults';
import { demoCase } from '../src/engine/demo';
import { CONTROL } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';
import { OWN, ownGaps, ownQuestions, ownText } from '../src/engine/own';
import { steps } from '../src/engine/steps';
import type { Case } from '../src/engine/types';
import { fromRows } from '../src/respond/form';
import { responsePdf, selfPdf as makePdf } from '../src/respond/pdf';
import { fromPdf, wordRows } from '../src/respond/read';
import { amountOf, ANSWER, applySelf, FACTS, factRows, given, ownAnswer, preset, selfPdf, selfRows, SHOWS, untouched, WORKS, type SelfReply } from '../src/respond/self';
import { reportDocx, responseDocx, selfDocx } from '../src/word/make';

const xml = async (b: Uint8Array) => (await JSZip.loadAsync(b)).file('word/document.xml')!.async('string');
const fresh = () => { const c = newCase({ type: 'full', partner: 'Kivu Growers', controller: 'X' }); c.contribution.currency = 'USD'; return c; };
const TYPE = 'Developing country-based NGO (23000)';
const FILL: Record<string, string> = { by: 'Jane Doe, director', on: '14 January 2027', 'f/name': 'Kivu Growers', 'f/type': TYPE, 'f/form': 'Association', 'f/owner': 'The members.\nNo “parent” body & no owner.', 'f/income': '1,450,000 USD', 'f/passes': 'Yes', 'f/mobile': 'No', 'f/stopped': 'None', 'f/improve': 'Procurement – we need training.', 'q/F-03/v': 'Yes', 'q/F-03/text': 'Three people:\none approves, one pays, one records.', 'q/F-03/doc': 'Finance manual, 2024', 'q/F-10/v': 'Partly', 'q/C-03/v': 'No', 'q/S-05/v': 'Does not apply', 'q/V-02/v': 'Yes' };
const write = (x: string) => x.replace(/<w:sdt><w:sdtPr>.*?<w:tag w:val="([^"]+)"\/>.*?<\/w:sdt>/gs, (s, tag: string) => FILL[tag] ? s.replace('<w:showingPlcHdr/>', '').replace(/<w:sdtContent>.*<\/w:sdtContent>/s, `<w:sdtContent>${FILL[tag].split('\n').map(t => `<w:r><w:t xml:space="preserve">${t.replace(/&/g, '&amp;')}</w:t></w:r>`).join('<w:r><w:br/></w:r>')}</w:sdtContent>`) : s);
const plain = (x: string) => x.replace(/<w:sdtPr>.*?<\/w:sdtPr>|<\/?w:sdt(Content)?>/gs, '');
async function openPdf(b: Uint8Array) { const pdf = await pdfjs.getDocument({ data: b.slice(), verbosity: 0 }).promise, pages = [], fields: Record<string, string> = {}; for (let n = 1; n <= pdf.numPages; n++) { const p = await pdf.getPage(n); pages.push({ ...await itemsOf(p as never, n), h: p.getViewport({ scale: 1 }).height }); for (const a of await p.getAnnotations()) if (a.fieldName) { const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue; fields[a.fieldName] = typeof v === 'string' ? v : ''; } } return { pages, fields }; }
const one = (s?: string) => (s ?? '').replace(/\s+/g, ' ');
const check = (r: SelfReply | null, c: Case) => {
  expect(r).not.toBeNull(); const x = r!, a = (id: string) => x.answers.find(y => y.id === id)!;
  expect(x.ref).toBe(c.id); expect(x.by).toBe(FILL.by); expect(x.on).toBe(FILL.on); expect(x.answers.map(y => y.id).sort()).toEqual(ownQuestions(c).map(q => q.id).sort());
  for (const k of ['name', 'type', 'form', 'owner', 'income', 'passes', 'mobile', 'stopped', 'improve'] as const) expect(one(x.facts[k])).toBe(one(FILL[`f/${k}`])); expect(x.facts.country).toBe(c.partner.country); for (const k of ['reg', 'lead', 'before'] as const) expect(x.facts[k] ?? '').toBe('');
  expect({ ...a('F.03'), text: one(a('F.03').text) }).toEqual({ id: 'F.03', v: 'yes', text: one(FILL['q/F-03/text']), doc: 'Finance manual, 2024' }); expect([a('F.10').v, a('C.03').v, a('S.05').v, a('V.02').v]).toEqual(['part', 'no', 'na', 'yes']); expect(given(x)).toHaveLength(5); expect(untouched(x)).toBe(false);
};

describe('self-assessment form', () => {
  it('asks one plain question for a control that exists', () => { expect(new Set(OWN.map(q => q.id)).size).toBe(OWN.length); for (const q of OWN) { expect(CONTROL[q.id], q.id).toBeTruthy(); expect(q.q.endsWith('?')).toBe(true); } expect(OWN.length).toBeLessThan(40); expect(new Set(FACTS.map(f => f.ask)).size).toBe(FACTS.length); });
  it('leaves out what cannot matter', () => {
    const c = fresh(), ids = () => ownQuestions(c).map(q => q.id); expect(ids()).toContain('S.05'); c.engagement.modules.forwarding = 'no'; expect(ids()).not.toContain('S.05'); expect(ids()).toContain('F.19'); c.engagement.overlay = 'None'; expect(ids()).not.toContain('R.03');
    c.engagement.type = 'auditreview'; for (const id of ids()) expect(CONTROL[id].stages).toContain('R'); expect(ownQuestions()).toHaveLength(OWN.length);
  });
  it('comes back from Word, also when the fields have become ordinary text', async () => { const c = fresh(), x = await xml(await selfDocx(c)); expect(x).not.toContain('⟦'); check(selfRows(wordRows(write(x))), c); check(selfRows(wordRows(plain(write(x)))), c); });
  it('comes back from the PDF, with its fields or without', async () => {
    const c = fresh(), doc = await PDFDocument.load(await makePdf(c)), f = doc.getForm(); for (const [k, v] of Object.entries(FILL)) if (/\/v$|^f\/(type|passes|mobile)$/.test(k)) f.getDropdown(k).select(v); else f.getTextField(k).setText(v);
    const a = await openPdf(await doc.save()); check(selfPdf(a.pages, a.fields), c); f.flatten(); const b = await openPdf(await doc.save()); expect(b.fields).toEqual({}); check(selfPdf(b.pages, b.fields), c);
  }, 20000);
  it('finds nothing in an empty form, and has every question in the blank one', async () => {
    const w = selfRows(wordRows(plain(await xml(await selfDocx()))))!, q = await openPdf(await makePdf()), p = selfPdf(q.pages, q.fields)!; for (const r of [w, p]) { expect(r.answers).toHaveLength(OWN.length); expect(given(r)).toEqual([]); expect(untouched(r)).toBe(true); expect(Object.values(r.facts).filter(Boolean)).toEqual([]); expect(r.ref).toBe(''); }
  });
  it('is not confused with the management response', async () => {
    const c = demoCase(), rx = wordRows(await xml(await responseDocx(c))), rp = await openPdf(await responsePdf(c)); expect(selfRows(rx)).toBeNull(); expect(selfPdf(rp.pages, rp.fields)).toBeNull();
    const sx = wordRows(await xml(await selfDocx(c))), sp = await openPdf(await makePdf(c)); expect(fromRows(sx).answers).toEqual([]); expect(fromPdf(sp.pages, sp.fields).answers).toEqual([]);
  });
  it('shows the partner nothing of the review', async () => {
    const c = demoCase(); c.partner.history = c.partner.ownership = c.partner.leaders = 'SECRETNOTE'; c.findings[0].title = c.ratings['F.03'].observation = c.own!.improve = c.own!.answers['F.10'].text = 'SECRETNOTE';
    const p = await openPdf(await makePdf(c)); expect(await xml(await selfDocx(c)) + p.pages.flatMap(q => q.items.map(i => i.s)).join(' ') + JSON.stringify(p.fields)).not.toContain('SECRET');
  });
});

describe('what the partner says about itself', () => {
  it('is understood as people write it', () => {
    expect(['Yes', 'yes, mostly', 'Partly', 'No', 'None', 'Not relevant', 'N/A', 'Does not apply', 'Nobody knows', ''].map(ownAnswer)).toEqual(['yes', 'yes', 'part', 'no', '', 'na', 'na', 'na', '', '']);
    expect(['1,450,000 USD', 'RWF 1.450.000', '1.45 million USD', '1 450 000 euros', '€ 12.500,50', '900000', 'USD 1,5 million', 'unknown'].map(s => { const a = amountOf(s); return a && `${a.n} ${a.ccy}`; })).toEqual(['1450000 USD', '1450000 RWF', '1450000 USD', '1450000 EUR', '12501 EUR', '900000 ', '1500000 USD', null]);
  });
  const reply = (p: Partial<SelfReply> = {}): SelfReply => ({ ref: '', by: '', on: '', facts: {}, answers: [], ...p });
  it('fills in empty facts, and replaces others only when asked', () => {
    const c = fresh(); c.partner.country = 'Rwanda'; const r = reply({ facts: { name: 'Kivu growers', type: TYPE, country: 'Uganda', income: '900 USD', passes: 'Yes', mobile: 'Yes', buys: 'No' } }), rows = factRows(c, r), take = rows.filter(preset).map(x => x.key);
    expect(rows.find(x => x.key === 'name')!.same).toBe(true); expect(rows.find(x => x.key === 'buys')!.same).toBe(true); expect(take).toEqual(['type', 'income', 'passes', 'mobile']); applySelf(c, r, take, { by: '', on: '' }, '');
    expect(c.partner).toMatchObject({ type: '23000', country: 'Rwanda' }); expect(c.contribution.partnerIncome).toBe(900); expect(c.engagement.modules).toMatchObject({ forwarding: 'yes', mobile: true }); applySelf(c, r, ['country'], { by: '', on: '' }, ''); expect(c.partner.country).toBe('Uganda');
    const far = factRows(c, reply({ facts: { income: '5,000,000 RWF' } }))[0]; expect(far.put).toBeUndefined(); expect(far.note).toContain('Convert'); expect(preset(factRows(fresh(), reply({ facts: { income: '5000' } }))[0])).toBe(false);
  });
  it('never changes a rating or the recommendation', () => {
    const c = demoCase(); delete c.own; const before = evaluate(c), was = JSON.stringify(c.ratings), n = c.evidence.length; applySelf(c, reply({ answers: OWN.map(q => ({ id: q.id, v: 'no' as const, text: 'x', doc: 'y' })) }), [], { by: 'Jane', on: '2027-01-14' }, 'Self-assessment'); const after = evaluate(c);
    expect(JSON.stringify(c.ratings)).toBe(was); expect(after.verdict).toBe(before.verdict); expect(after.overall).toBe(before.overall); expect(after.checks).toEqual(before.checks); expect(c.evidence).toHaveLength(n + 1);
    applySelf(c, reply({ answers: [{ id: 'F.03', v: 'yes', text: '', doc: '' }, { id: 'F.05', v: '', text: '', doc: '' }] }), [], { by: '', on: '' }, 'Self-assessment'); expect(c.own!.answers['F.03'].v).toBe('yes'); expect(c.own!.answers['F.05'].v).toBe('no'); expect(c.own!.by).toBe('Jane'); expect(c.evidence).toHaveLength(n + 1);
  });
  it('is compared with the ratings', async () => {
    const c = demoCase(), g = ownGaps(c, evaluate(c)), high = g.find(x => x.text.includes('2 or lower'))!; expect(high.ids).toContain('F.10'); expect(high.ids).toContain('P.02'); expect(high.ids).not.toContain('S.06'); expect(ownText(c, evaluate(c))).toContain('not proof'); expect(await xml(await reportDocx(c))).toContain('filled in a self-assessment');
    delete c.ratings['S.06']; expect(ownGaps(c, evaluate(c))[0].ids).toEqual(['S.06']); delete c.own; expect(ownGaps(c, evaluate(c))).toEqual([]); expect(ownText(c, evaluate(c))).toBe('');
  });
  it('is only for full appraisals and amendments', () => {
    for (const { id } of ENG_TYPES) { const c = demoCase(); c.engagement.type = id; const ev = evaluate(c), on = id === 'full' || id === 'amendment';
      expect(steps(c, ev).flatMap(s => s.sections).filter(s => s.view === 'own').map(s => s.optional), id).toEqual(on ? [true] : []); expect(!!ownText(c, ev), id).toBe(on); if (!on) expect(ownGaps(c, ev)).toEqual([]); expect(c.own).toBeTruthy(); }
  });
  it('keeps every label on one line', () => { for (const l of [...FACTS.map(f => f.label), ANSWER.label, WORKS.label, SHOWS.label]) expect(l.length).toBeLessThan(23); expect(readFileSync('src/engine/newCase.ts', 'utf8')).not.toMatch(/\bown:/); });
});
