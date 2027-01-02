// What the project is, and what the agreement asks of the donor and of the partner. It gives the review its yardstick and never changes a rating.
import { today } from './newCase';
import type { Case, Duty, Project } from './types';

/** What a commitment is about, and the controls it bears on. */
export const DUTY_KINDS: { id: string; label: string; about: string; controls: string[] }[] = [
  { id: 'report', label: 'Reporting', about: 'progress and financial reports, and their dates', controls: ['F.08', 'M.03'] },
  { id: 'audit', label: 'Audit', about: 'audits, audit reports and the response to them', controls: ['A.01', 'A.03', 'A.05'] },
  { id: 'money', label: 'Payments and unspent funds', about: 'payment of the grant, bank accounts, interest, exchange rates, unspent or repaid funds', controls: ['F.13', 'F.20', 'F.25'] },
  { id: 'costs', label: 'Budget and eligible costs', about: 'what the money may be used for, and changes to the budget', controls: ['F.07', 'B.07', 'B.08'] },
  { id: 'procurement', label: 'Procurement', about: 'rules for buying goods and services', controls: ['P.01', 'P.02'] },
  { id: 'forwarding', label: 'Passing money on', about: 'conditions when money goes to other organisations', controls: ['S.04', 'S.05', 'S.06'] },
  { id: 'integrity', label: 'Corruption and misuse', about: 'corruption, fraud, sanctions and the duty to report suspicions', controls: ['C.01', 'C.04', 'C.05'] },
  { id: 'people', label: 'Safeguarding and rights', about: 'sexual exploitation, abuse, harassment, human rights and working conditions', controls: ['T.02', 'T.05'] },
  { id: 'notify', label: 'Changes and information', about: 'telling or asking the other party about changes, delays and events', controls: ['O.09'] },
  { id: 'records', label: 'Records and access', about: 'keeping accounts and papers, and giving access to them', controls: ['F.15'] },
  { id: 'assets', label: 'Equipment and assets', about: 'ownership, use, insurance and transfer of what is bought', controls: ['L.01', 'L.03'] },
  { id: 'data', label: 'Personal data', about: 'protection of personal data', controls: ['D.01', 'D.06'] },
  { id: 'results', label: 'Activities and results', about: 'what must be done or achieved, and conditions for it', controls: ['V.01', 'V.07'] },
  { id: 'dialogue', label: 'Dialogue and support', about: 'meetings, answers, approvals, advice and support', controls: [] },
  { id: 'other', label: 'Other', about: 'anything else that binds', controls: [] },
];
export const kindOf = (id: string) => DUTY_KINDS.find(k => k.id === id) ?? DUTY_KINDS.at(-1)!;
export const DUTY_STATES = [{ value: 'met', label: 'Met' }, { value: 'later', label: 'Not due yet' }, { value: 'notmet', label: 'Not met' }] as const;
export const ABOUT: { id: 'about' | 'goals' | 'who' | 'roles'; label: string; hint: string; ask: string }[] = [
  { id: 'about', label: 'What the project does', hint: 'The main activities, in a few sentences', ask: 'What the project does: its main activities. Two to five plain sentences.' },
  { id: 'goals', label: 'What it should lead to', hint: 'The goals and expected results', ask: 'The goals and the most important expected results of the project. Two to five plain sentences.' },
  { id: 'who', label: 'For whom and where', hint: 'Groups of people, numbers and places', ask: 'The people the project is for, how many they are, and where it takes place. One to three plain sentences.' },
  { id: 'roles', label: 'Who does what', hint: 'The partner, other organisations and the donor', ask: 'Which organisations take part in the project and what each of them does. One to four plain sentences.' },
];

export const blankProject = (): Project => ({ about: '', goals: '', who: '', roles: '', duties: [] });
export const projectOf = (c: Case): Project => c.project ??= blankProject();
export const hasProject = (c: Case) => !!c.project && (c.project.duties.length > 0 || ABOUT.some(a => c.project![a.id].trim()));
/** The day has passed and nobody has said how it went. */
export const passed = (d: Duty, on = today()) => !d.state && !!d.date && d.date < on;
/** What the partner has agreed to that bears on a control. */
export const dutiesFor = (c: Case, control: string): Duty[] => (c.project?.duties ?? []).filter(d => d.side === 'them' && kindOf(d.kind).controls.includes(control));
export const stateText = (d: Duty, on?: string) => DUTY_STATES.find(s => s.value === d.state)?.label ?? (passed(d, on) ? 'The date has passed' : 'Not checked');
/** In the order of the dates. Those without a date come last. */
export const byDate = (l: Duty[]) => [...l].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
