// The partner's self-assessment: what it asks, and how the answers compare with the review.
// What the partner says about itself is a claim. It is shown beside the ratings and never sets one.
import { moduleOn } from './assess';
import type { Evaluation } from './decide';
import { engType } from './defaults';
import { controlOf, controlsOf, DOMAINS } from './library';
import type { Case, OwnAnswer } from './types';

/** One plain question for one control. `show` is the kind of document that would prove it. */
export interface OwnQuestion { id: string; q: string; show: string }
const Q = (id: string, q: string, show: string): OwnQuestion => ({ id, q, show });
export const OWN: OwnQuestion[] = [
  Q('O.03', 'Does your board meet as often as your statutes say, and are there minutes from each meeting?', 'Minutes of the last two meetings'),
  Q('O.05', 'Do you have a written list of who may approve what, and up to which amount?', 'Delegation of authority'),
  Q('O.07', 'Do board members and staff declare conflicts of interest in writing?', 'Register of declarations'),
  Q('F.02', 'Can your accounting system show income and costs for each project and each donor?', 'Report for one project'),
  Q('F.03', 'Are payments approved, paid, recorded and checked by different people?', 'Finance manual, job descriptions'),
  Q('F.04', 'Is every payment approved in writing before the money leaves?', 'A paid voucher with approvals'),
  Q('F.05', 'Do you compare the bank and cash balances with your books every month?', 'Latest bank reconciliation'),
  Q('F.09', 'Do you have a written method for dividing shared costs, such as rent, between donors?', 'Cost allocation policy'),
  Q('F.10', 'Are advances accounted for within a set time?', 'List of open advances'),
  Q('F.17', 'If a supplier asks you to pay to a new bank account, do you call a number you already had to confirm it?', 'Finance manual'),
  Q('F.19', 'Is mobile money approved and checked in the same way as bank payments?', 'Mobile money statement'),
  Q('F.20', 'Are all your bank and mobile money accounts in the organisation’s name and in your books?', 'List of accounts'),
  Q('S.04', 'Do your agreements with the organisations you pass money to include the donor’s conditions?', 'A signed agreement'),
  Q('S.05', 'Do you assess an organisation before you pass money to it?', 'A completed assessment'),
  Q('S.06', 'Do you check how those organisations used the money, and follow up what you find?', 'A visit or audit report'),
  Q('P.02', 'Do you compare offers from several suppliers before you buy?', 'File for a recent purchase'),
  Q('P.04', 'Do you check that a new supplier exists and is suitable before you use it?', 'Supplier list or check'),
  Q('P.06', 'Do you have a written plan for the year’s purchases?', 'Procurement plan'),
  Q('L.01', 'Do you have a list of your equipment, and do you count it every year?', 'Asset register, last count'),
  Q('H.01', 'Do you advertise vacancies, and check references before you hire?', 'File for a recent recruitment'),
  Q('H.03', 'Is the payroll prepared by one person and approved by another every month?', 'Last approved payroll'),
  Q('H.04', 'Do staff who are paid by a project record the time they work on it?', 'A signed timesheet'),
  Q('A.01', 'Does an independent auditor audit your accounts every year?', 'Last audit report'),
  Q('A.04', 'Have you solved everything the auditor pointed out last time?', 'Response to the management letter'),
  Q('B.02', 'Can you show all your income this year, by donor?', 'List of income'),
  Q('B.10', 'Do you have enough money to pay your bills over the next year?', 'Cash forecast'),
  Q('C.01', 'Do you have an approved anti-corruption policy that your staff know?', 'Policy, training list'),
  Q('C.03', 'Can staff and others report wrongdoing safely, also without giving their name?', 'Whistleblowing policy'),
  Q('C.05', 'Do your rules say that the donor must be told at once if you suspect corruption?', 'Policy or manual'),
  Q('C.07', 'Do you check staff, suppliers and partners against sanctions lists?', 'Record of a check'),
  Q('T.02', 'Do you have a policy against sexual exploitation, abuse and harassment that covers everyone who works for you?', 'Policy'),
  Q('D.02', 'Does everyone have their own login to the accounts, the bank and e-mail, and is it closed when they leave?', 'List of users'),
  Q('M.01', 'Do you have a list of your main risks, and do you review it at least once a year?', 'Risk register'),
  Q('M.05', 'Can the people you work for complain, and do they get an answer?', 'Complaints procedure'),
  Q('V.02', 'Do you compare the money spent with the work done at least every quarter?', 'Last progress report'),
  Q('R.03', 'Do you deduct payroll tax and withholding tax, and pay it on time?', 'Last tax receipts'),
  Q('W.02', 'Do you ask your staff at least every second year how it is to work for you, and share the results with them?', 'Last staff survey or minutes'),
  Q('W.05', 'Do all staff have the health cover and sick pay that the law asks for?', 'Insurance policy, last payment'),
  Q('W.08', 'Do staff know whom to turn to about bullying or harassment, also if it is about the director?', 'Policy'),
];

/** Only a full appraisal and an amendment use it. If the type is changed, the answers stay in the case but are not shown or used. */
export const ownUsed = (c: Case) => c.engagement.type === 'full' || c.engagement.type === 'amendment';
export const ownOf = (c: Case) => ownUsed(c) ? c.own : undefined;

/** The questions that can matter in this assessment. Forwarding and mobile money are asked until we know that they do not. */
export function ownQuestions(c?: Case): OwnQuestion[] {
  if (!c) return OWN; const t = engType(c.engagement.type), by = Object.fromEntries(controlsOf(c).map(x => [x.id, x]));
  return OWN.filter(({ id }) => { const x = by[id]; if (!x || t && !x.stages.includes(t.stage)) return false; if (!x.appliesIf || x.appliesIf === 'mobile') return true; return x.appliesIf === 'fwd' ? c.engagement.modules.forwarding !== 'no' : moduleOn(c, x.appliesIf); });
}
export const topicsOf = (list: OwnQuestion[]) => DOMAINS.map(d => ({ code: d.code, name: d.name, list: list.filter(q => q.id.startsWith(`${d.code}.`)) })).filter(t => t.list.length);
export const OWN_LABEL: Record<OwnAnswer['v'], string> = { yes: 'Yes', part: 'Partly', no: 'No', na: 'Does not apply', '': 'No answer' };

export interface OwnGap { ids: string[]; text: string }
/** Where the partner's answer and the review do not fit together, and where the partner itself points to a gap. */
export function ownGaps(c: Case, ev: Evaluation): OwnGap[] {
  const own = ownOf(c)?.answers; if (!own) return [];
  const pick = (f: (v: OwnAnswer['v'], s: Evaluation['states'][number]) => boolean) => ev.states.filter(s => s.inScope && own[s.ctrl.id] && f(own[s.ctrl.id].v, s)).map(s => s.ctrl.id), rated = (s: Evaluation['states'][number]) => s.status === 'rated' ? s.effective as number : null;
  return [
    { ids: pick((v, s) => (v === 'no' || v === 'part') && s.status === 'unaddressed'), text: 'The partner itself says that something is missing. Start here' },
    { ids: pick((v, s) => v === 'yes' && (rated(s) ?? 5) <= 2), text: 'The partner says yes, but the rating is 2 or lower' },
    { ids: pick((v, s) => v === 'yes' && s.status === 'notprovided'), text: 'The partner says yes, but has not sent the document you asked for' },
    { ids: pick((v, s) => v === 'no' && (rated(s) ?? 0) >= 4), text: 'The partner says no, but the rating is 4 or higher' },
    { ids: pick((v, s) => v === 'na' && s.status !== 'na'), text: 'The partner says that it does not apply. Check that this is right' },
  ].filter(g => g.ids.length);
}
export const ownCount = (c: Case) => { const v = Object.values(c.own?.answers ?? {}).map(a => a.v); return { all: v.length, yes: v.filter(x => x === 'yes').length, part: v.filter(x => x === 'part').length, no: v.filter(x => x === 'no').length, na: v.filter(x => x === 'na').length }; };
/** For the report. Empty when there is no self-assessment. */
export function ownText(c: Case, ev: Evaluation): string {
  const own = ownOf(c); if (!own) return ''; const n = ownCount(c), high = ev.states.filter(s => s.inScope && s.status === 'rated' && (s.effective as number) <= 2 && own.answers[s.ctrl.id]?.v === 'yes').map(s => s.ctrl.id);
  return `The partner filled in a self-assessment${own.on ? ` (${own.on})` : ''} with ${n.all} ${n.all === 1 ? 'answer' : 'answers'}: ${n.yes} yes, ${n.part} partly, ${n.no} no and ${n.na} not applicable. The answers guided the review, but they are not proof and did not set any rating.${high.length ? ` The partner answered yes about ${high.length} ${high.length === 1 ? 'control' : 'controls'} that the review rates 2 or lower: ${high.map(id => `${id} ${controlOf(c, id)?.title ?? ''}`.trim()).join('; ')}.` : ''}`;
}
