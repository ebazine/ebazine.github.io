import JSZip from 'jszip';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { itemsOf } from '../src/audit/pdftext';
import { demoCase } from '../src/engine/demo';
import { partnerPlan } from '../src/engine/plan';
import { already, applyAnswers, dateOf, formRows, fromRows, remarks, reworded, viewOf, type Answer } from '../src/respond/form';
import { responsePdf } from '../src/respond/pdf';
import { fromPdf, wordRows } from '../src/respond/read';
import { planDocx, responseDocx } from '../src/word/make';

const xml = async (b: Uint8Array) => (await JSZip.loadAsync(b)).file('word/document.xml')!.async('string');
const act = (c: ReturnType<typeof demoCase>, id: string) => c.actions.find(a => a.id === id)!;
/** A case where nobody has answered yet. */
const fresh = () => { const c = demoCase(); for (const a of c.actions) { delete a.response; delete a.plan; delete a.proof; delete a.person; } return c; };
const FILL: Record<string, string> = { by: 'Jane Doe, director', on: '14 January 2027', 'A-01/view': 'Agree in part', 'A-01/text': 'We agree about the cost, but not the date.\nThe board meets in March – “late”.', 'A-01/plan': 'Finance revises the budget & the board approves it.', 'A-01/owner': 'Head of finance', 'A-01/person': 'Éric N.', 'A-01/due': '31/03/2027', 'A-01/proof': 'Minutes of the board', 'A-03/view': 'Disagree', 'A-03/text': 'Too costly for the last recipients.' };
const plainText = (s: string) => s.replace(/\s+/g, ' ');
/** What Word does when somebody writes in a field: the help text goes, and so does the sign that it was there. */
const write = (x: string, fill = FILL) => x.replace(/<w:sdt><w:sdtPr>.*?<w:tag w:val="([^"]+)"\/>.*?<\/w:sdt>/gs, (s, tag: string) => fill[tag] ? s.replace('<w:showingPlcHdr/>', '').replace(/<w:sdtContent>.*<\/w:sdtContent>/s, `<w:sdtContent>${fill[tag].split('\n').map(t => `<w:r><w:t>${t.slice(0, 4).replace(/&/g, '&amp;')}</w:t></w:r><w:r><w:t xml:space="preserve">${t.slice(4).replace(/&/g, '&amp;')}</w:t></w:r>`).join('<w:r><w:br/></w:r>')}</w:sdtContent>`) : s);
async function openPdf(b: Uint8Array) { const pdf = await pdfjs.getDocument({ data: b.slice(), verbosity: 0 }).promise, pages = [], fields: Record<string, string> = {}; for (let n = 1; n <= pdf.numPages; n++) { const p = await pdf.getPage(n); pages.push({ ...await itemsOf(p as never, n), h: p.getViewport({ scale: 1 }).height }); for (const a of await p.getAnnotations()) if (a.fieldName) { const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue; fields[a.fieldName] = typeof v === 'string' ? v : ''; } } return { pages, fields }; }
const check = (r: ReturnType<typeof fromRows>, c: ReturnType<typeof demoCase>) => {
  expect(r.ref).toBe(c.id); expect(r.by).toBe('Jane Doe, director'); expect(r.on).toBe('14 January 2027'); expect(r.answers.map(a => a.id)).toEqual(formRows(c).map(x => x.a.id));
  const a = r.answers[0]; expect({ ...a, text: plainText(a.text), plan: plainText(a.plan) }).toEqual({ id: 'A-01', rec: act(c, 'A-01').text, view: 'Agree in part', text: plainText(FILL['A-01/text']), plan: FILL['A-01/plan'], owner: 'Head of finance', person: 'Éric N.', due: '31/03/2027', proof: 'Minutes of the board' });
  expect(r.answers.find(x => x.id === 'A-02')).toMatchObject({ view: '', text: '', plan: '', owner: '', person: '', due: '', proof: '' }); for (const x of r.answers) expect(reworded(act(c, x.id), x)).toBe(false);
};

describe('management response', () => {
  it('comes back from Word', async () => { const c = fresh(), x = await xml(await responseDocx(c)); expect(x).not.toContain('⟦'); check(fromRows(wordRows(write(x))), c); });
  it('comes back from Word when the fields have become ordinary text', async () => { const c = fresh(), x = write(await xml(await responseDocx(c))).replace(/<w:sdtPr>.*?<\/w:sdtPr>|<\/?w:sdt(Content)?>/gs, ''); expect(x).toContain('Write a name here'); check(fromRows(wordRows(x)), c); });
  it('comes back from the PDF, with its fields or without', async () => {
    const c = fresh(), doc = await PDFDocument.load(await responsePdf(c)), f = doc.getForm(); for (const [k, v] of Object.entries(FILL)) if (k.endsWith('/view')) f.getDropdown(k).select(v); else f.getTextField(k).setText(v);
    const a = await openPdf(await doc.save()); check(fromPdf(a.pages, a.fields), c); f.flatten(); const b = await openPdf(await doc.save()); expect(b.fields).toEqual({}); check(fromPdf(b.pages, b.fields), c);
  });
  it('makes a PDF whatever the text holds', async () => { const c = fresh(); c.partner.name = 'Ŋora → ≥ 👍\u0000'; act(c, 'A-01').text = 'word '.repeat(900) + 'x'.repeat(300); c.findings[0].condition = 'long text\n'.repeat(200); act(c, 'A-02').response = { view: 'agree', text: 'Ŋ → čšž 👍', by: '', date: '', reply: '' }; const r = await openPdf(await responsePdf(c)); expect(fromPdf(r.pages, r.fields).answers).toHaveLength(formRows(c).length); await responseDocx(c); }, 20000);
  it('reads the older action plan too', async () => { const c = demoCase(), r = fromRows(wordRows(await xml(await planDocx(c)))); expect(r.answers.find(x => x.id === 'A-01')).toMatchObject({ view: 'Agree', owner: 'TDI finance manager', person: '', due: '2027-01-15' }); expect(already(act(c, 'A-01'), r.answers.find(x => x.id === 'A-01')!)).toBe(true); expect(r.answers.find(x => x.id === 'A-03')).toMatchObject({ view: '', plan: '' }); });
  it('keeps suspicions, comments and closed matters out of the form', async () => {
    const c = demoCase(); act(c, 'A-01').response!.reply = 'SECRETCOMMENT'; c.findings.push({ ...c.findings[0], id: 'F-99', title: 'SECRETFINDING' }); c.actions.push({ ...act(c, 'A-01'), id: 'A-98', findingId: 'F-99', type: 'report', text: 'SECRETREPORT' }, { ...act(c, 'A-01'), id: 'A-99', findingId: 'F-99', text: 'SECRETPOINT' }); act(c, 'A-02').status = 'Closed – verified';
    const x = await xml(await responseDocx(c)), p = await openPdf(await responsePdf(c)), t = p.pages.flatMap(q => q.items.map(i => i.s)).join(' ') + JSON.stringify(p.fields); for (const s of [x, t]) { expect(s).toContain('A-01'); expect(s).not.toMatch(/SECRET|F-99|A-9[89]|A-02|A-05/); }
    expect(formRows(c, true).every(r => !r.a.response?.view)).toBe(true); expect(partnerPlan(c).secret).toHaveLength(1);
  });
  it('makes a blank form', async () => { const x = await xml(await responseDocx()); expect(x).toContain('Recommendation A-02'); expect(x).not.toMatch(/undefined|NaN|⟦|Rwanda|case-/); });
});

describe('what the answers mean', () => {
  it('reads dates as people write them', () => {
    const d = (s: string) => { const x = dateOf(s); return x && `${x.iso}${x.sure ? '' : '?'}`; };
    expect(['2027-03-31', '31/03/2027', '31.3.27', '31 March 2027', '31st of March, 2027', 'March 31, 2027', '1er février 2027', '15 août 2027', 'by 30 June 2027', '03/04/2027', '03/31/2027', 'June 2027', 'Q1 2027', '2027-02-30', 'soon', 'within 30 days', ''].map(d)).toEqual(['2027-03-31', '2027-03-31', '2027-03-31', '2027-03-31', '2027-03-31', '2027-03-31', '2027-02-01', '2027-08-15', '2027-06-30', '2027-04-03?', '2027-03-31', '2027-06-30?', '2027-03-31?', null, null, null, null]);
    expect(['Agree', 'agreed', 'Partly agree', 'Agree in part', 'Disagree', 'We do not agree', 'maybe', ''].map(viewOf)).toEqual(['agree', 'agree', 'part', 'part', 'no', 'no', '', '']);
  });
  const ans = (id: string, p: Partial<Answer>): Answer => ({ id, rec: '', view: '', text: '', plan: '', owner: '', person: '', due: '', proof: '', ...p });
  it('puts them into the action plan without erasing anything', () => {
    const c = fresh(), owner = act(c, 'A-01').owner, was = act(c, 'A-01').originalDue, n = c.evidence.length;
    const said = applyAnswers(c, [ans('A-01', { view: 'Agree', plan: 'Do it', due: '31 March 2027' })], { by: 'Jane, director', on: '2027-01-14' }, 'Management response 2027-01-14'); const a = act(c, 'A-01');
    expect(a).toMatchObject({ owner, plan: 'Do it', originalDue: '2027-03-31', revisedDue: '', response: { view: 'agree', by: 'Jane, director', date: '2027-01-14' } }); expect(said).toBe(`A-01 agree, deadline ${was} changed to 2027-03-31`); expect(c.evidence).toHaveLength(n + 1);
    // Later on the partner asks for more time: the first deadline stays visible.
    a.response!.reply = 'Fine'; applyAnswers(c, [ans('A-01', { view: 'Disagree', text: 'No money', due: '2027-06-30' })], { by: '', on: '' }, 'Management response 2027-01-14'); expect(a).toMatchObject({ plan: 'Do it', originalDue: '2027-03-31', revisedDue: '2027-06-30', response: { view: 'no', text: 'No money', by: 'Jane, director', reply: 'Fine' } }); expect(c.evidence).toHaveLength(n + 1);
  });
  it('points out what needs a look', () => {
    const c = fresh(), a = act(c, 'A-01'), say = (p: Partial<Answer>) => remarks(c, a, ans('A-01', p), '2026-12-31').join(' ');
    expect(say({ view: 'Agree', plan: 'x', owner: 'y', due: a.originalDue, rec: a.text })).toBe(''); expect(say({ view: 'Disagree' })).toContain('no reason'); expect(say({ view: 'Disagree' })).not.toContain('deadline'); expect(say({ view: 'Agree', due: '2027-12-31' })).toMatch(/what they will do.*later than you proposed/); expect(say({ view: 'Agree', due: 'soon' })).toContain('“soon” is not a date'); expect(say({ view: 'Agree', due: '2020-01-01' })).toContain('already passed'); expect(say({ rec: 'Something else' })).toContain('You have changed');
  });
});
