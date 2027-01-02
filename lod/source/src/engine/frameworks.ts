// How the controls line up with COSO, ISO 31000, the COSO/ACFE guide on fraud and the IIA. It explains a control and reads the ratings from another angle.
// The links are this application's own judgement, in its own words. They never change a rating, and they say nothing about certification or conformity.
import type { Evaluation } from './decide';
import { CONTROLS } from './library';
import type { Control } from './types';

export interface Element { ref: string; group: string; text: string; controls: string[] }
export interface Framework { id: string; name: string; short: string; about: string; items: Element[] }

const PRINCIPLES: [string, string[]][] = [
  ['Control environment', ['Integrity and ethical values', 'A board that is independent and oversees control', 'Structure, reporting lines and authority', 'Able people: recruit, develop and keep them', 'People answer for their part in control']],
  ['Risk assessment', ['Goals clear enough to see what threatens them', 'Risks to the goals are found and analysed', 'The risk of fraud is assessed', 'Changes that could upset control are noticed']],
  ['Control activities', ['Controls that bring risks down to an acceptable level', 'Controls over technology', 'Controls set out in policies and carried out']],
  ['Information and communication', ['Relevant information of good quality', 'Communication inside the organisation', 'Communication with outsiders']],
  ['Monitoring', ['Regular and separate checks that control works', 'Weaknesses are reported and put right in time']],
];
/** "RA P6–P7; CA P10" gives 6, 7 and 10. */
export const principles = (c: Control): number[] => [...(c.coso ?? '').matchAll(/P(\d+)(?:–P?(\d+))?/g)].flatMap(m => Array.from({ length: Number(m[2] ?? m[1]) - Number(m[1]) + 1 }, (_, i) => Number(m[1]) + i));
const el = (group: string, ref: string, text: string, ids: string): Element => ({ group, ref, text, controls: ids.split(' ') });

let n = 0;
export const FRAMEWORKS: Framework[] = [
  { id: 'coso', name: 'COSO Internal Control – Integrated Framework (2013)', short: 'COSO 2013', about: 'The 17 principles of internal control, in five parts.',
    items: PRINCIPLES.flatMap(([group, texts]) => texts.map(text => { const no = ++n; return { group, ref: `Principle ${no}`, text, controls: CONTROLS.filter(c => principles(c).includes(no)).map(c => c.id) }; })) },
  { id: 'iso', name: 'ISO 31000:2018 Risk management – Guidelines', short: 'ISO 31000:2018', about: 'How risk is led, assessed, handled and followed. It is guidance, and nobody can be certified against it.', items: [
    el('Leading', 'Clause 5.2', 'Leaders commit to managing risk', 'O.03 M.01'),
    el('Listening', 'Clause 6.2', 'Talking with those concerned', 'M.05 O.09 M.02'),
    el('Context and limits', 'Clause 6.3', 'The surroundings, and how much risk is acceptable', 'M.01 M.02'),
    el('Assessing', 'Clause 6.4', 'Finding, analysing and weighing risks', 'M.01 M.02 C.02 S.05 B.10 T.07'),
    el('Handling', 'Clause 6.5', 'Choosing and carrying out actions', 'M.01 L.03 O.08 D.03'),
    el('Following', 'Clause 6.6', 'Watching whether the actions work', 'M.01 M.04 F.22 V.07'),
    el('Recording', 'Clause 6.7', 'Recording and reporting', 'M.01 O.03 M.06')] },
  { id: 'fraud', name: 'COSO and ACFE: Fraud Risk Management Guide (2nd edition, 2023)', short: 'COSO/ACFE fraud guide', about: 'Five principles for preventing and finding fraud.', items: [
    el('Governance', 'Principle 1', 'Board and leaders show that fraud is taken seriously', 'C.01 O.03 O.06'),
    el('Risk assessment', 'Principle 2', 'The ways fraud could happen are worked through', 'C.02 C.09 O.10'),
    el('Prevention and detection', 'Principle 3', 'Controls that prevent fraud, and controls that find it', 'C.06 O.07 O.11 F.03 F.04 F.05 F.11 F.17 F.21 P.02 P.04 P.06 H.01 H.07 H.08 D.05 V.04'),
    el('Reports and investigation', 'Principle 4', 'Suspicions can be reported, and are investigated and put right', 'C.03 C.04 C.05 P.09'),
    el('Monitoring', 'Principle 5', 'The work against fraud is itself checked', 'C.06 M.06 M.07')] },
  { id: 'iia', name: 'The Institute of Internal Auditors: Three Lines Model and Global Internal Audit Standards (2024)', short: 'IIA', about: 'Who owns risk, who helps and questions, and who checks independently.', items: [
    el('The board', 'Three Lines', 'The board oversees, and answers for the whole', 'O.02 O.03'),
    el('First line', 'Three Lines', 'Those who do the work own its risks and controls', 'O.04 O.05 F.03 F.04 M.01'),
    el('Second line', 'Three Lines', 'Others support, question and follow up', 'F.07 C.06 C.07 V.06 M.06'),
    el('Third line', 'Three Lines; Principle 7', 'Internal audit or review stands free from management', 'M.07'),
    el('Internal audit and the board', 'Principles 6 and 8', 'The board gives internal audit its mandate and follows its work', 'M.07 O.03'),
    el('Results', 'Principle 15', 'Results are reported and actions are followed to the end', 'M.06 M.07 A.03')] },
];

/** Where a control belongs, in words, one line for each framework. */
export const placesOf = (id: string): { f: Framework; items: Element[] }[] => FRAMEWORKS.map(f => ({ f, items: f.items.filter(x => x.controls.includes(id)) })).filter(x => x.items.length);

export interface Coverage { ref: string; group: string; text: string; total: number; rated: number; lowest: number | null; weak: string[] }
/** What the ratings say about each element: the lowest counts, because an average would hide a gap. */
export function coverage(f: Framework, ev: Evaluation, byGroup = false): Coverage[] {
  const rows: Element[] = !byGroup ? f.items : [...new Set(f.items.map(x => x.group))].map(group => { const own = f.items.filter(x => x.group === group); return { group, ref: '', text: own.map(x => x.text).join('. '), controls: [...new Set(own.flatMap(x => x.controls))] }; });
  return rows.map(x => {
    const own = ev.states.filter(s => s.inScope && s.status !== 'na' && x.controls.includes(s.ctrl.id)), rated = own.filter(s => s.status === 'rated' && s.effective !== null), low = rated.length ? Math.min(...rated.map(s => s.effective as number)) : null;
    return { ref: x.ref, group: x.group, text: x.text, total: own.length, rated: rated.length, lowest: low, weak: rated.filter(s => s.short || (s.effective as number) <= 2).map(s => s.ctrl.id) };
  });
}
export const coverageText = (r: Coverage): string => !r.total ? 'Not part of this review' : !r.rated ? 'Not rated yet' : r.weak.length ? `Weak: ${r.weak.join(', ')}` : r.rated < r.total ? 'Nothing weak so far' : 'Nothing weak';
