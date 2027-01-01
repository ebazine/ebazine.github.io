import { waterWords } from '../src/water';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { newCase } from '../src/engine/newCase';
import { addMonths, partnerPlan, planGaps, priorityOf, reportDates, reportDue, schedule, suggestedDue } from '../src/engine/plan';
import { planDocx, reportDocx, spotDocx } from '../src/word/make';

const act = (c: ReturnType<typeof demoCase>, id: string) => c.actions.find(a => a.id === id)!;
const text = async (b: Uint8Array) => { const z = await JSZip.loadAsync(b); expect(Object.values(z.files).some(f => f.dir)).toBe(false); return (await z.file('word/document.xml')!.async('string')); };

describe('action plan', () => {
  it('takes the priority from the finding unless one is chosen', () => { const c = demoCase(), a = act(c, 'A-01'); expect(priorityOf(c, a)).toBe('High'); c.findings[0].severity = 'Critical'; expect(priorityOf(c, a)).toBe('Urgent'); a.priority = 'Low'; expect(priorityOf(c, a)).toBe('Low'); c.engagement.date = '2026-01-01'; expect(suggestedDue(c, a)).toBe('2027-01-01'); });
  it('keeps the end of the month', () => { expect(addMonths('2027-01-31', 1)).toBe('2027-02-28'); expect(addMonths('2027-01-31', 3)).toBe('2027-04-30'); expect(addMonths('2027-11-30', 3)).toBe('2028-02-29'); expect(addMonths('', 1)).toBe(''); });
  it('ties each deadline to the next report', () => {
    const c = demoCase(); expect(reportDates(c)).toEqual(['2027-01-31', '2027-04-30', '2027-07-31']); expect(reportDue(c, act(c, 'A-01'))).toBe('2027-01-31'); expect(reportDue(c, act(c, 'A-03'))).toBe('2027-04-30');
    act(c, 'A-03').reportBy = '2027-02-10'; expect(schedule(c).map(s => s.date)).toContain('2027-02-10'); expect(schedule(c).flatMap(s => s.actions).length).toBe(7); act(c, 'A-01').status = 'Closed – verified'; expect(schedule(c)[0].actions.map(a => a.id)).toEqual(['A-07', 'A-02'].sort());
  });
  it('says what is missing', () => { const c = demoCase(); expect(planGaps(c, act(c, 'A-01'))).toEqual([]); expect(planGaps(c, act(c, 'A-05'))).toEqual([]); expect(planGaps(c, act(c, 'A-03'))).toContain('a management response'); act(c, 'A-01').response!.view = 'no'; act(c, 'A-01').response!.text = ''; expect(planGaps(c, act(c, 'A-01'))).toEqual(['the reason for not agreeing', 'your comment on the disagreement']); });
});

describe('Word files', () => {
  it('never shows a suspicion, or that something was left out, to the partner', async () => {
    const c = demoCase(); c.findings.push({ ...c.findings[0], id: 'F-99', title: 'SECRETFINDING', condition: 'SECRETFACT', consequence: '', severity: 'Critical' });
    c.actions.push({ ...act(c, 'A-01'), id: 'A-98', findingId: 'F-99', type: 'report', text: 'SECRETREPORT', originalDue: '2029-12-31' }, { ...act(c, 'A-01'), id: 'A-99', findingId: 'F-99', type: 'ml', text: 'SECRETPOINT', originalDue: '2029-12-31' });
    act(c, 'A-01').donorOfficer = 'SECRETOFFICER'; act(c, 'A-01').response!.reply = 'SECRETCOMMENT';
    expect(partnerPlan(c).secret.map(f => f.id)).toEqual(['F-99']); const x = await text(await planDocx(c));
    expect(x).not.toMatch(/SECRET|F-99|A-9[89]|2029|2028|A-05|left out|confidential finding/i); expect(x).toContain('A-01');
    expect(await text(await reportDocx(c))).toContain('SECRETFACT');
  });
  it('fills in the report and leaves a template to fill in', async () => {
    const x = await text(await reportDocx(demoCase())); for (const w of ['Draft report', 'Sitting allowances in the workshop budget', 'Agree in part', 'Approved budget and board minutes', '2027-04-30', 'Acceptable if exceptions']) expect(x).toContain(w); expect(x).not.toMatch(/undefined|NaN|>null</);
    for (const y of [await text(await reportDocx()), await text(await planDocx())]) { expect(y).toContain('w:val="yellow"'); expect(y).toContain('A-02'); expect(y).not.toMatch(/undefined|NaN|>null<|Rwanda/); }
  });
  it('shows the test, the missing parts and the explanation for a key control', async () => {
    const c = demoCase(), r = c.ratings['F.04']; r.tested = { of: 900, n: 25, bad: 5, what: 'No second signature' }; r.parts = { ...r.parts, p1: 'part' }; r.why = 'All from one month';
    const x = await text(await reportDocx(c)); for (const w of ['Tested 25 of 900', '5 failed: No second signature', 'Partly in place: Approval is dated before the payment', 'Why the rating stands: All from one month']) expect(x).toContain(w);
  });
  it('survives an empty case and characters that Word refuses', async () => { const c = demoCase(); c.findings[0].condition = 'Bad\u0000 and\u000b <b>&'; const x = await text(await reportDocx(c)); expect(x).toContain('Bad and &lt;b&gt;&amp;'); for (const f of [reportDocx, planDocx]) await text(await f(newCase())); });
});

describe('the look of the Word files', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  it('carries its typefaces and only the logo of the user, never the one of Lod', async () => {
    for (const make of [reportDocx, planDocx]) {
      const plain = await JSZip.loadAsync(await make(demoCase())), own = await JSZip.loadAsync(await make(demoCase(), { src: png, w: 400, h: 100 })), heads = async (z: JSZip) => (await Promise.all(Object.keys(z.files).filter(n => /^word\/(header\d|document)\.xml$/.test(n)).map(n => z.file(n)!.async('string')))).join('');
      expect(await plain.file('word/fontTable.xml')!.async('string')).toMatch(/Atkinson Hyperlegible Next[\s\S]*Familjen Grotesk/); expect(Object.keys(plain.files).some(n => /^word\/media\//.test(n))).toBe(false); expect(await heads(plain)).not.toMatch(/<pic:pic|PowerPlus/); const x = await heads(own); expect(x.match(/<pic:pic/g)!.length).toBeGreaterThan(1);
      expect(Object.keys(own.files).filter(n => /^word\/media\//.test(n)).length).toBe(1);
    }
  });
});
describe('the watermark', () => {
  it('stands in every header of a report, and only when it is asked for and the case is not final', async () => {
    for (const make of [reportDocx, planDocx, spotDocx]) { const z = await JSZip.loadAsync(await make(demoCase(), null, waterWords(demoCase(), 'both'))), heads = Object.keys(z.files).filter(n => /^word\/header\d+\.xml$/.test(n)); expect(heads.length).toBeGreaterThan(0);
      for (const n of heads) { const x = await z.file(n)!.async('string'); expect(x.match(/PowerPlusWaterMarkObject/g)).toHaveLength(1); expect(x).toContain('string="DRAFT – CONFIDENTIAL"'); } }
    expect(waterWords({ status: 'final' }, 'draft')).toBe(''); expect(waterWords(undefined, 'draft')).toBe(''); expect(waterWords({ status: 'draft' }, 'none')).toBe('');
  }, 20000);
});
