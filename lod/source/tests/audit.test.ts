/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { applyReport, finFigures } from '../src/audit/apply';
import { extract, parseDate, type AuditRead } from '../src/audit/extract';
import type { Page } from '../src/audit/lines';
import { newCase } from '../src/engine/newCase';

// Twelve invented reports in different layouts, as pdf.js reads them.
const files = import.meta.glob<Page[]>('./reports/*.json', { eager: true, import: 'default' }), pages = (k: string) => files[`./reports/${k}.json`], read = (k: string) => extract(pages(k));
const facts = (r: AuditRead) => [r.fy, r.opinion, r.firm, r.signer, r.standard, r.date, r.letter, r.response].map(x => x?.value ?? '');
const notes = (r: AuditRead) => r.notes.map(n => [n.earlier, n.category, n.priority, n.status]);

describe('what an audit report says', () => {
  it.each([
    ['A', ['2025', 'Unmodified', 'Kivu Hills Associates Ltd', 'Jean Claude Ndayisenga', 'ISA', '2025-09-26', '', '']],
    ['B', ['2024', 'Qualified', 'BDO Rwanda Limited', 'Grace Wanjiru', 'ISA 800 + ISA 805 + ISRS 4400', '2025-04-30', 'yes', '']],
    ['C', ['2024', '', 'Grant Thornton Rwanda Ltd', '', '', '', 'yes', 'yes']],
    ['D', ['2025', '', 'PKF Kenya LLP', '', '', '', 'yes', 'yes']],
    ['E', ['2023', 'Disclaimer', 'Ernst & Young', 'Samuel Okello', 'ISA', '2024-06-14', '', '']],
    ['F', ['2025', '', 'Mugisha & Partners', '', '', '', 'yes', 'yes']],
    ['H', ['2024', 'Unmodified', 'PricewaterhouseCoopers Rwanda Limited', '', 'ISA', '2024-06-28', '', '']],
    ['I', ['2023', '', 'Umucyo Audit Services Ltd', 'Claudine Uwase', '', '', 'yes', 'yes']],
    ['J', ['2024', '', 'HLB MN & Associates Ltd', '', '', '', 'yes', 'yes']],
    ['L', ['2024', 'Adverse', 'RSM Eastern Africa LLP', 'Elvis Ogeto', 'ISA', '2025-04-11', '', '']],
  ])('report %s', (k, want) => expect(facts(read(k))).toEqual(want));

  it('finds nothing in a text that is no audit report', () => { const r = read('G'); expect(facts(r).join('')).toBe(''); expect(r.notes).toEqual([]); expect(r.figures).toEqual([]); });
  it('says when a report is not in English', () => { expect(read('K').english).toBe(false); expect(read('A').english).toBe(true); });
  it('does not take the opinion of an earlier auditor, or the date of the directors', () => { const r = read('A'); expect(r.opinion!.page).toBe(4); expect(r.date!.value).toBe('2025-09-26'); });
  it('reads observations under headings, and the follow-up of the year before', () => {
    const r = read('C'); expect(notes(r)).toEqual([[false, 'Unreported or unliquidated advances', 'High', 'Open'], [false, 'Procurement violations', 'Medium', 'Open'], [false, 'Missing or late reconciliations', 'Low', 'Open'], [true, 'Assets and inventory', '', 'In progress'], [true, 'Payroll and timesheets', '', 'Implemented – to verify']]);
    expect(r.notes[1].response).toBe('The procurement officer has been trained.');
  });
  it('reads observations in a table', () => { const r = read('D'); expect(notes(r)).toEqual([[false, 'Tax and statutory', 'High', 'Open'], [false, 'Payroll and timesheets', 'Medium', 'Open'], [false, 'Forwarded funds and third parties', 'High', 'Open'], [true, 'Assets and inventory', '', 'Open'], [true, 'Governance', '', 'Implemented – to verify']]); expect(r.notes[2]).toMatchObject({ text: 'Sub-grantee reports not verified. Reports from two sub-grantees were accepted without a review of supporting documents.', response: 'Agreed.' }); });
  it('reads figures from the right year, in thousands, and past the note numbers', () => {
    const f = (k: string) => Object.fromEntries(read(k).figures.map(x => [x.id + x.year, x.value]));
    expect(f('A')).toEqual({ totalIncome2025: 845_900_000, annualSpend2025: 858_300_000, result2025: -12_400_000, result2024: 29_250_000, currentAssets2025: 240_500_000, currentLiabilities2025: 98_700_000 });
    expect(f('E')).toEqual({ currentAssets2023: 402_110_500, currentLiabilities2023: 655_400_000, result2023: -310_000_000, result2022: 15_000_000 });
  });
  it('reads dates', () => expect(['31st December 2023', 'December 31, 2023', '31/12/2023', '2023-12-31', '31 Dec. 2023'].map(parseDate)).toEqual(Array(5).fill('2023-12-31')));
});

describe('adding a report to the assessment', () => {
  const year = { opinion: 'Qualified', firm: 'Firm', signer: '', standard: '', period: '', letter: '', response: '' }, add = { fy: 2024, year, notes: [], figures: [], document: null };
  it('fills one audit from a report and its management letter, and never erases', () => {
    const c = newCase(); applyReport(c, add); applyReport(c, { ...add, year: { ...year, opinion: '', firm: '', letter: 'yes' } });
    expect(c.audits.years).toHaveLength(1); expect(c.audits.years[0]).toMatchObject({ fy: 2024, opinion: 'Qualified', firm: 'Firm', letter: 'yes' });
  });
  it('does not add an observation or a document twice', () => {
    const c = newCase(), n = read('C').notes.map(x => ({ ...x, fy: x.earlier ? 2023 : 2024 })), a = { ...add, notes: n, document: { title: 'Management letter 2024', type: 'Management letter', date: '' } };
    applyReport(c, a); applyReport(c, a); expect(c.audits.observations).toHaveLength(5); expect(c.evidence).toHaveLength(1);
  });
  it('leaves the accounts of a project, and of an older year, out of Financial health', () => {
    const c = newCase(); expect(finFigures(c, read('B'), 2024)).toEqual([]);
    expect(finFigures(c, read('A'), 2025).map(f => f.id).sort()).toEqual(['annualSpend', 'currentAssets', 'currentLiabilities', 'deficitY2', 'deficitY3', 'totalIncome']);
    applyReport(c, { ...add, fy: 2026 }); expect(finFigures(c, read('A'), 2025).map(f => f.id)).toEqual(['deficitY2', 'deficitY1']);
  });
});
