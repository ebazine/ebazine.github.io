// Puts what the person has accepted from an audit report into the case.
import { today } from '../engine/newCase';
import { uid } from '../engine/newCase';
import type { AuditYear, Case } from '../engine/types';
import { nextId } from '../ui/kit';
import type { AuditRead, FigureId, Note } from './extract';

export const YEAR_FIELDS = ['opinion', 'firm', 'signer', 'standard', 'period', 'letter', 'response'] as const;
export type YearField = typeof YEAR_FIELDS[number];
export type FinId = 'currentAssets' | 'currentLiabilities' | 'totalIncome' | 'annualSpend' | 'deficitY1' | 'deficitY2' | 'deficitY3';
export const blankYear = (fy: number | null): AuditYear => ({ id: uid('y'), fy, period: '', firm: '', signer: '', yearsSigned: null, standard: '', opinion: '', letter: '', response: '', received: '', due: '' });
export const yearOf = (c: Case, fy: number | null) => fy ? c.audits.years.find(y => y.fy === fy) : undefined;

export interface Accepted { fy: number; year: Record<YearField, string>; notes: (Note & { fy: number })[]; figures: { id: FinId; value: number }[]; document: { title: string; type: string; date: string } | null }

const same = (a: string, b: string) => a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');
export const already = (c: Case, fy: number, text: string) => c.audits.observations.some(o => o.fy === fy && same(o.text, text));

/** The figures that belong in Financial health. Only the latest year counts, and never the accounts of a single project. */
export function finFigures(c: Case, r: AuditRead, fy: number | null): { id: FinId; value: number; page: number; quote: string; sure: boolean }[] {
  if (!fy || r.project) return []; const latest = Math.max(fy, ...c.audits.years.map(y => y.fy ?? 0)), gap = latest - fy;
  return r.figures.flatMap((f): { id: FinId; value: number; page: number; quote: string; sure: boolean }[] => { if (f.id === 'result') { const back = latest - f.year; return back >= 0 && back < 3 ? [{ ...f, id: (['deficitY3', 'deficitY2', 'deficitY1'] as const)[back] }] : []; } return gap === 0 && f.year === fy ? [{ ...f, id: f.id as Exclude<FigureId, 'result'> }] : []; });
}

export function applyReport(c: Case, a: Accepted) {
  let y = yearOf(c, a.fy); if (!y) { y = blankYear(a.fy); c.audits.years.push(y); c.audits.years.sort((p, q) => (p.fy ?? 9999) - (q.fy ?? 9999)); }
  for (const f of YEAR_FIELDS) if (a.year[f].trim()) y[f] = a.year[f].trim();
  for (const n of a.notes) if (n.text.trim() && !already(c, n.fy, n.text)) c.audits.observations.push({ id: uid('o'), fy: n.fy, category: n.category, text: n.text.trim(), priority: n.priority, response: n.response.trim(), status: n.status, recurrence: '' });
  for (const f of a.figures) c.finHealth[f.id] = f.value;
  if (a.document && !c.evidence.some(d => same(d.title, a.document!.title))) c.evidence.push({ id: nextId('D', c.evidence.map(d => d.id)), ...a.document, source: 'Partner', received: today(), classification: 'Normal', note: '' });
}
