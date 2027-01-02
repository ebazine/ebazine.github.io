// Invented demo case: Tamarind Development Initiative (the same invented partner as Crookbook's demo).
import { blankItem } from './spot';
import { SPOT } from './spotAreas';
import { applies, emptyRating, sampleFor } from './assess';
import { CONTEXT_FACTORS, ELIGIBILITY, GATE, MUSTS } from './defaults';
import { exceptions } from './decide';
import { DEEP_AREA } from './deep';
import { CONTROLS } from './library';
import { newCase } from './newCase';
import { ownQuestions } from './own';
import type { Action, Case, OwnAnswer, Recipient } from './types';

const hash = (s: string) => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** How many there were of what each key control counts, for a partner of this size. */
const MANY: Record<string, number> = { 'S.04': 3, 'S.05': 3, 'S.06': 8, 'O.03': 4, 'O.04': 40, 'O.05': 860, 'O.07': 26, 'O.11': 31, 'F.02': 1240, 'F.03': 860, 'F.04': 860, 'F.05': 48, 'F.09': 36, 'F.10': 74, 'F.17': 9, 'F.19': 120, 'F.20': 4, 'P.02': 22, 'P.04': 57, 'P.06': 14, 'L.01': 83, 'H.03': 276, 'H.04': 132, 'H.07': 23, 'A.01': 2, 'A.04': 7, 'B.07': 34, 'C.01': 8, 'C.03': 5, 'C.05': 2, 'C.07': 18, 'C.09': 3, 'T.01': 19, 'T.02': 31, 'T.06': 2, 'D.02': 11, 'V.02': 46, 'R.03': 12 };

export function demoCase(): Case {
  const c = newCase({ type: 'full', partner: 'Tamarind Development Initiative (invented)', controller: 'Demo Controller' });
  c.demo = true;
  Object.assign(c.engagement, { date: '2026-11-24', periodFrom: '2024-01-01', periodTo: '2025-12-31', programmeOfficer: 'Demo Programme Officer', reviewer: '' });
  c.engagement.modules = { forwarding: 'yes', procurement: true, mobile: true, delivery: false, mfi: false, culture: 'full' };
  Object.assign(c.partner, {
    acronym: 'TDI', type: '23000', legalForm: 'National non-governmental organisation', country: 'Rwanda', regNo: 'Invented 0000/2016',
    ownership: 'Member association; general assembly elects a board of seven; no controlling entity', leaders: 'Invented names only',
    history: 'Invented partner for demonstration. Two earlier projects funded by the same donor, both audited without modification.',
  });
  Object.assign(c.contribution, {
    title: 'Women traders’ market access (invented)', number: 'DEMO-0001', strategy: 'Strategy goal area: inclusive economic development (invented)',
    supportForm: 'C01', template: 'NGO project/programme', ceiling: 1_800_000, currency: 'USD', period: '2027–2029',
    partnerIncome: 1_450_000, donorAnnual: 600_000,
  });
  const k = (side: 'us' | 'them', kind: string, text: string, when: string, date: string, place: string, quote: string, state: '' | 'met' | 'later' | 'notmet' = 'later') => ({ id: '', side, kind, text, when, date, amount: null, place: `Draft grant agreement, ${place}`, quote, state, note: '' });
  c.project = {
    about: 'The project trains women who trade across the border, helps them form savings groups and pays small grants to the groups.', goals: 'Traders should earn more, know their rights at the border and have access to fair credit.',
    who: '4,200 women traders in three border districts.', roles: 'The partner runs the training and the follow-up. Two local organisations support the groups.',
    duties: [
      k('us', 'money', 'Pay the grant twice a year, after the earlier payment has been accounted for', 'within 30 days after an approved request', '2027-02-01', 'paragraph 3.2, page 2', 'The Donor shall pay within 30 days after it has approved a request for payment'),
      k('us', 'dialogue', 'Answer a report from the partner', 'within 60 days', '', 'paragraph 5.4, page 4', 'The Donor shall reply in writing to each report within 60 days'),
      k('them', 'report', 'Submit an annual financial report and a progress report', 'by 31 March each year', '2028-03-31', 'paragraph 5.1, page 3', 'The Partner shall submit an annual financial report and a progress report no later than 31 March each year'),
      k('them', 'audit', 'Have the accounts of the project audited each year by an external auditor', 'by 30 June each year', '2028-06-30', 'paragraph 6.1, page 4', 'The accounts of the Project shall be audited annually by an external and independent auditor'),
      k('them', 'integrity', 'Tell the donor at once about any suspicion of corruption or misuse', 'without delay', '', 'paragraph 9.2, page 6', 'The Partner shall without delay inform the Donor of any suspicion of corruption or other irregularity', ''),
      k('them', 'forwarding', 'Put the same rules on the organisations that receive part of the money', 'before money is passed on', '', 'paragraph 10.1, page 6', 'The Partner shall ensure that the same conditions apply to every organisation to which funds are transferred', ''),
    ].map((d, i) => ({ ...d, id: `K0${i + 1}` })),
  };
  for (const g of GATE) c.gate[g.id] = { status: g.id === 'stateaid' ? 'na' : 'yes', note: g.id === 'stateaid' ? 'No economic activity supported; legal unit consulted on the template.' : '' };
  const ctx = { amount: 2, share: 3, forwarding: 4, track: 2, audit: 2, economy: 2, sanctions: 2, cash: 3, seah: 2, ada: 1, staff: 2, absorption: 3 } as Record<string, number>;
  for (const f of CONTEXT_FACTORS) c.context.scores[f.id] = { score: ctx[f.id], unknown: false, note: '' };

  c.evidence = [
    ['Statutes and registration certificate', 'Legal'], ['Board minutes 2025 (four meetings)', 'Governance'], ['Finance and administration manual v3', 'Policy'],
    ['Audit report and management letter 2024', 'Audit'], ['Audit report and management letter 2025', 'Audit'], ['Bank reconciliations Jan–Mar 2026', 'Finance'],
    ['Procurement guidelines 2025', 'Policy'], ['Payroll and HR export, June 2026', 'Finance'], ['Draft budget and budget narrative', 'Proposal'],
    ['Sub-grant manual and two signed sub-grant agreements', 'Forwarding'], ['Whistleblowing policy and case register (anonymised)', 'Integrity'],
    ['Safeguarding policy and anonymised case summary', 'Safeguarding'], ['Interview notes: finance manager and two board members', 'Interview'],
  ].map(([title, type], i) => ({ id: `D${String(i + 1).padStart(2, '0')}`, title, type, date: '2026-10-15', source: 'Partner', received: '2026-11-03', classification: type === 'Safeguarding' || type === 'Integrity' ? 'Sensitive' : 'Normal', note: '' }));

  const special: Record<string, number> = { 'P.02': 2, 'B.05': 2, 'F.10': 2, 'S.06': 2, 'F.19': 3, 'L.01': 2, 'H.07': 3, 'M.04': 2, 'C.06': 2, 'O.02': 3, 'W.02': 2, 'W.07': 3, 'W.08': 3 };
  for (const ctrl of CONTROLS) {
    if (!applies(ctrl, c)) continue;
    const h = hash(ctrl.id);
    const n = special[ctrl.id] ?? (ctrl.tier === 'standard' ? 3 + (h % 2) : 4);
    const doc = c.evidence[h % c.evidence.length].id;
    c.ratings[ctrl.id] = {
      ...emptyRating(), design: Math.min(5, n + (h % 3 === 0 ? 1 : 0)), oe: n, evidence: h % 5 === 0 ? 'partly' : 'verified',
      refs: [{ doc, location: `section ${1 + (h % 9)}` }], observation: 'Demo observation: control described and tested on a small sample.',
      self: Math.min(5, n + 1), previous: ctrl.domain === 'F' || ctrl.domain === 'P' ? Math.max(1, n - (h % 2)) : null,
    };
  }
  for (const ctrl of CONTROLS) { const r = c.ratings[ctrl.id]; if (!r) continue; const n = r.oe as number, must = ctrl.parts?.findIndex(p => p.must) ?? -1;
    if (ctrl.parts) r.parts = Object.fromEntries(ctrl.parts.map((p, i) => [p.key, n <= 2 && i === must ? 'part' : 'yes']));
    if (ctrl.tier !== 'standard') { const of = MANY[ctrl.id] ?? 20, t = ctrl.whole ? of : sampleFor(of, false) ?? of; r.tested = { of, n: t, bad: n <= 2 ? Math.ceil(t * 0.3) : 0, what: n <= 2 ? 'Demo: approval or support was missing.' : '' }; r.asked = { a: 'Finance manager', b: 'Field officer', same: 'yes' as const }; } }
  c.ratings['T.07'] = { ...emptyRating(), evidence: 'notprovided' };

  c.org = {
    posts: { lead: { posts: 2, filled: 2 }, finance: { posts: 4, filled: 3 }, buy: { posts: 2, filled: 1 }, admin: { posts: 2, filled: 2 }, control: { posts: 0, filled: 0 }, monitor: { posts: 2, filled: 1 }, prog: { posts: 11, filled: 11 }, other: { posts: 3, filled: 3 } },
    vacant: 'Accountant for field offices, vacant since August 2026; the finance manager does the work. Procurement officer since October 2026; the administrator stands in. Monitoring officer since September 2026; nobody does the work.',
    cap: { people: { v: 'part', note: 'The finance manager also does the work of the vacant accountant.' }, split: { v: 'yes', note: '' }, skills: { v: 'yes', note: '' }, systems: { v: 'yes', note: '' }, lead: { v: 'yes', note: '' }, cover: { v: 'part', note: 'No stand-in is named for the finance manager.' } },
    practice: 'standard', why: '', said: { people: 'yes', split: 'yes', skills: 'yes', systems: 'yes', lead: 'yes', cover: 'part' },
  };
  const own = (v: OwnAnswer['v'], text = '', doc = ''): OwnAnswer => ({ v, text, doc });
  c.own = { by: 'TDI director', on: '2026-10-20', stopped: 'None', improve: 'Follow-up of the member groups that receive money. We would like training for two field officers.',
    answers: { ...Object.fromEntries(ownQuestions(c).map(q => [q.id, own('yes', '', q.show)])), 'F.10': own('yes', 'Advances are settled within 30 days.', 'Finance manual, section 7'), 'P.02': own('yes', 'We ask for three quotations.', 'Procurement guidelines 2025'), 'S.06': own('part', 'We visit the larger groups, but not all of them.', 'Two visit reports'), 'L.01': own('part', 'There is a register. The last count was in 2024.', 'Asset register') } };

  const r = (id: string, parentId: string, name: string, planned: number, extra: Partial<Recipient> = {}): Recipient => ({
    id, parentId, name, legalForm: 'Cooperative', country: 'Rwanda', relationship: 'Implementing member group', sameEntity: 'no', commonStructure: 'no', procurementPayment: 'no',
    planned, transferred: Math.round(planned * 0.4), liquidated: Math.round(planned * 0.3), fee: null, conditions: 'yes', dueDiligence: 'yes', ddDate: '2026-09-30',
    screened: 'yes', audit: 'Within TDI audit scope (ISRS 4400 extension)', auditReceived: '', risk: 'Medium', openFindings: '', nextMonitoring: '2027-03-31', ...extra,
  });
  c.forwarding = [
    r('fw1', '', 'Rubavu border traders’ cooperative (invented)', 320_000),
    r('fw2', '', 'Rusizi women’s market group (invented)', 240_000),
    r('fw3', 'fw2', 'Kamembe savings circle (invented)', 60_000, { legalForm: 'Informal group', dueDiligence: 'no', screened: 'no', audit: '' }),
    { ...r('fw4', '', 'Lakeside Transport Ltd (invented)', 90_000), legalForm: 'Company', relationship: 'Supplier of transport', procurementPayment: 'yes', conditions: '', dueDiligence: '', screened: 'yes', audit: '' },
  ];
  c.audits.years = [
    { id: 'y1', fy: 2024, period: 'Jan–Dec 2024', firm: 'Invented Audit Partners', signer: 'Invented', yearsSigned: 3, standard: 'ISA 800 + ISRS 4400', opinion: 'Unmodified', letter: 'yes', response: 'yes', received: '2025-06-20', due: '2025-06-30' },
    { id: 'y2', fy: 2025, period: 'Jan–Dec 2025', firm: 'Invented Audit Partners', signer: 'Invented', yearsSigned: 4, standard: 'ISA 800 + ISRS 4400', opinion: 'Unmodified', letter: 'yes', response: 'yes', received: '2026-07-12', due: '2026-06-30' },
  ];
  c.audits.observations = [
    { id: 'o1', fy: 2024, category: 'Unreported or unliquidated advances', text: 'Staff advances open beyond 60 days', priority: 'High', response: 'New policy', status: 'Closed – verified', recurrence: '' },
    { id: 'o2', fy: 2025, category: 'Unreported or unliquidated advances', text: 'Field advances liquidated late', priority: 'High', response: 'Weekly ageing review', status: 'In progress', recurrence: 'ineffective' },
    { id: 'o3', fy: 2025, category: 'Procurement violations', text: 'Two purchases without three quotations', priority: 'Medium', response: 'Training', status: 'Open', recurrence: '' },
  ];
  ELIGIBILITY.forEach(e => (c.budget.items[e.id] = { found: e.id === 'sitting' ? 'yes' : 'no', amount: e.id === 'sitting' ? 14_500 : null, ref: e.id === 'sitting' ? 'Line 3.2 workshops' : '', action: e.id === 'sitting' ? 'Remove; replace with actual-cost meals' : '' }));
  MUSTS.forEach(m => (c.budget.musts[m.id] = 'yes'));
  Object.assign(c.budget.costs, { Salaries: 630_000, Benefits: 70_000, 'Activity and result-area costs': 410_000, 'Travel and per diem': 140_000, 'Office and administration': 90_000, 'Stated overhead / indirect costs': 108_000, Audit: 36_000, 'Monitoring, evaluation and learning': 56_000, 'Forwarded to third parties': 260_000 });
  Object.assign(c.finHealth, { currentAssets: 410_000, currentLiabilities: 260_000, unrestrictedCash: 115_000, monthlyOpex: 52_000, totalIncome: 1_450_000, largestDonor: 610_000, donorIncome: 440_000, plannedSpend: 1_600_000, confirmedFunding: 1_240_000, overdueLiabilities: 9_000, payroll3m: 160_000, fundsAvailable: 210_000, advances: 64_000, annualSpend: 1_390_000, eligibleSpent: 520_000, plannedPeriod: 600_000, deficitY1: 12_000, deficitY2: -8_000, deficitY3: 21_000, restrictedHeld: 240_000, restrictedOwed: 230_000 });
  Object.assign(c.delivery, { budget: 600_000, spent: 78, activities: 70, beneficiaries: 74, time: 75, note: 'Previous project with this donor, final year (invented).' });

  c.findings = [
    { id: 'F-01', controls: ['B.05', 'B.07'], title: 'Sitting allowances in the workshop budget', criteria: 'The donor does not fund sitting allowances; per diems cover actual costs only.', condition: 'Budget line 3.2 includes USD 14,500 in sitting allowances for 12 workshops (D09, line 3.2).', cause: 'Copied from a government cost norm.', consequence: 'USD 14,500, 0.8% of the ceiling, is ineligible.', amount: 14_500, severity: 'High', decision: { text: '', by: '', date: '' } },
    { id: 'F-02', controls: ['S.05', 'S.04'], title: 'Second-step recipient without due diligence', criteria: 'Forwarding beyond one step needs specific justification; the donor’s conditions and due diligence follow the funds.', condition: 'Rusizi women’s market group passes USD 60,000 to an informal savings circle that was neither assessed nor screened (D10).', cause: 'Sub-grant manual silent on onward transfers.', consequence: 'USD 60,000, 3.3% of the ceiling, without assurance.', amount: 60_000, severity: 'High', decision: { text: '', by: '', date: '' } },
    { id: 'F-03', controls: ['F.10'], title: 'Advances liquidated late for two years', criteria: 'Partner policy: 30 days.', condition: 'Recurring management-letter observation 2024 and 2025 (D04, D05).', cause: 'No weekly ageing review until 2026.', consequence: 'USD 64,000 open at year end.', amount: null, severity: 'Medium', decision: { text: '', by: '', date: '' } },
    { id: 'F-04', controls: ['P.02', 'P.06'], title: 'Purchases without competition', criteria: 'Procurement guidelines: three quotations above RWF 500,000.', condition: '2 of 8 procurement files lacked quotations (Testing, procurement files).', cause: 'Urgency before a trade fair.', consequence: 'Value for money not shown for USD 21,000.', amount: 21_000, severity: 'Medium', decision: { text: '', by: '', date: '' } },
    { id: 'F-05', controls: ['T.07'], title: 'Environmental assessment not provided', criteria: 'Area 2 requires the partner’s environmental assessment.', condition: 'Not received despite request (Information Request List).', cause: '—', consequence: 'Area cannot be concluded until received.', amount: null, severity: 'Low', decision: { text: '', by: '', date: '' } },
  ];
  const a = (id: string, findingId: string, type: string, text: string, owner: string, due: string, status = 'Open'): Action => ({ id, findingId, type, text, owner, donorOfficer: 'Demo Programme Officer', originalDue: due, revisedDue: '', extensionReason: '', status, implementationEvidence: '', verificationProcedure: 'Controller reviews evidence', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' });
  c.actions = [
    a('A-01', 'F-01', 'cp', 'Revised budget without sitting allowances; workshop costs at actual cost', 'TDI finance manager', '2027-01-15'),
    a('A-02', 'F-02', 'cp', 'Sub-grant manual amended: onward transfers need TDI due diligence, screening and the donor’s conditions; second step justified in writing', 'TDI director', '2027-01-15'),
    a('A-03', 'F-02', 'sc', 'Agreement clause: ISRS 4400 procedures extended to all recipients of forwarded funds', 'Programme officer', '2027-02-01'),
    a('A-04', 'F-03', 'ml', 'Weekly advance ageing reviewed by the finance manager; no new advance while one is open', 'TDI finance manager', '2027-03-31'),
    a('A-05', 'F-03', 'risk', 'Register entry R-02: controller reviews ageing at each tranche', 'Controller', '2027-06-30'),
    a('A-06', 'F-04', 'dialogue', 'Procurement planning before events; framework agreements for recurring purchases', 'Programme officer', '2027-06-30'),
    a('A-07', 'F-05', 'info', 'Provide the environmental assessment of logistics and market infrastructure activities', 'TDI director', '2026-12-20'),
  ];
  const answer = (id: string, view: 'agree' | 'part' | 'no', text: string, plan: string, proof: string, reply = '') => Object.assign(c.actions.find(x => x.id === id)!, { response: { view, text, by: 'TDI director', date: '2026-11-20', reply }, plan, proof });
  answer('A-01', 'agree', 'The allowances followed a government norm. We will use actual cost.', 'Finance revises line 3.2 and has the budget approved by the board.', 'Approved budget and board minutes');
  answer('A-02', 'agree', '', 'The sub-grant manual gets a section on onward transfers. The savings circle is assessed and screened.', 'Approved manual, assessment and screening result');
  answer('A-04', 'part', 'Weekly review is agreed. A full stop for new advances is hard for the field offices.', 'Weekly ageing list. A second advance only with written approval from the director.', 'Ageing lists for three months in a row', 'Acceptable if exceptions are recorded and shown at each spot check.');
  c.reporting = { frequency: 'Quarterly', first: '2027-01-31', to: 'Demo Programme Officer', how: 'This plan, updated, with proof for each finished action' };
  c.risks = [
    { id: 'R-01', domain: 'S', source: 'F-02', name: 'Forwarded funds may not be accounted for at the second step', description: 'Informal groups without systems receive onward transfers → funds used outside the plan → ineligible costs and reputational damage.', likelihood: 3, consequence: 3, response: 'Mitigate – agreement', measure: 'Special condition A-03; controller samples second-step liquidations at each spot check.', owner: 'Controller', when: 'Each tranche', status: 'Active' },
    { id: 'R-02', domain: 'F', source: 'F-03', name: 'Advances may stay unaccounted for', description: 'Weak ageing review → advances rolled over → funds diverted or lost.', likelihood: 3, consequence: 2, response: 'Mitigate – other', measure: 'Controller reviews the advance ageing before each disbursement.', owner: 'Controller', when: 'Each tranche', status: 'Active' },
    { id: 'R-03', domain: 'B', source: 'Context', name: 'The partner may not absorb a large funding increase', description: 'The grant adds about 40% to income → finance capacity stretched → errors and delays.', likelihood: 2, consequence: 3, response: 'Mitigate – dialogue', measure: 'Programme officer discusses the recruitment plan at the start-up meeting.', owner: 'Programme officer', when: 'Start-up and annual review', status: 'Active' },
    { id: 'R-04', domain: 'C', source: 'Context', name: 'Border transport may involve informal payments', description: 'Traders cross a busy border post → requests for speed money → corrupt payments in the chain.', likelihood: 2, consequence: 2, response: 'Accept and monitor', measure: 'Controller asks about border costs in every spot check.', owner: 'Controller', when: 'Spot checks', status: 'Active' },
  ];
  c.followUp = [
    { what: 'Conditions precedent A-01 and A-02 met', how: 'Documentary evidence before signature', who: 'Programme officer; controller verifies', when: 'Before agreement' },
    { what: 'Annual audit, management letter and response', how: 'Follow-up of controls in Lod, with the audit report', who: 'Controller', when: 'Each year by 30 June' },
    { what: 'Second-step forwarding and advances', how: 'Spot check with transaction sample', who: 'Controller', when: 'Twice a year' },
  ];
  c.testing.proc = [
    { id: 'p1', ref: 'PR-2025-014', method: 'Request for quotations', value: 9_200, attrs: ['pass', 'fail', 'pass', 'na', 'pass', 'pass', 'pass'], indicators: ['Repeated emergency or single-source buying'], note: 'Single quote; urgency before trade fair' },
    { id: 'p2', ref: 'PR-2025-021', method: 'Open tender', value: 21_400, attrs: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass'], indicators: [], note: '' },
  ];
  const seen = (area: string, no: Record<string, 'bad' | 'none' | 'na'> = {}) => Object.fromEntries(SPOT[area].qs.map(q => [q.key, no[q.key] ?? 'ok' as const]));
  c.testing.items = [
    blankItem('s-1', 'pay', { ref: 'PV-2025-118', date: '2025-06-12', who: 'Kivu Office Supplies (invented)', what: 'Laptops, 4 pieces', line: '4.1 Equipment', amount: 5_600, basis: 'Large amount', checks: seen('pay'), place: 'Binder 6, voucher 118' }),
    blankItem('s-2', 'goods', { ref: 'PV-2025-118', date: '2025-06-12', who: 'Kivu Office Supplies (invented)', what: 'Laptops, 4 pieces', line: '4.1 Equipment', amount: 5_600, basis: 'Followed from payments and invoices', from: 's-1', checks: seen('goods'), a: 4, b: 4, place: 'Photos 3 to 6, Kigali office' }),
    blankItem('s-3', 'events', { ref: 'PV-2025-203', date: '2025-09-19', who: 'Hotel in Rubavu (invented)', what: 'Traders’ training, 17 to 19 September', line: '2.3 Training', amount: 4_800, basis: 'Warning sign: round amount', checks: seen('events', { cost: 'bad' }), a: 40, b: 35, questioned: 600, note: 'The hotel charged meals for 40 people. The lists show 35 on each of the three days, and five participants who were called confirm that they came.', place: 'Hotel invoice, lists for each day' }),
  ];
  c.tranches = [{ id: 't1', label: 'First disbursement', amount: 600_000, date: '2027-02-01', note: '', answers: { accounted: { a: 'na', note: 'New agreement' }, conditions: { a: 'no', note: 'A-01, A-02 open' }, critical: { a: 'yes', note: '' }, bank: { a: 'yes', note: 'Bank certificate verified' }, advances: { a: 'yes', note: '' }, cash: { a: 'yes', note: '' }, audit: { a: 'yes', note: '' }, forecast: { a: 'yes', note: '' } } }];
  const dig = (id: string, level: number, note: string, said: [v: 'good' | 'part' | 'weak', note?: string][]) => { (c.deep ??= {})[id] = { level, note, a: Object.fromEntries(DEEP_AREA[id].qs.slice(0, said.length).map((q, i) => [q.key, { v: said[i][0], note: said[i][1] ?? '' }])) }; };
  dig('H-post', 2, 'Solid terms for programme posts, weak for drivers. Outsiders seldom hear about vacancies in the field.', [['good', 'A written request signed by finance for the last three posts.'], ['part', 'The manager drafts, HR checks and the director approves. Missing for two short contracts, and the driver post was copied from 2019.'], ['weak', 'Website and a notice board in the capital. The last two posts were open for five days, and the salary is never shown.']]);
  dig('H-choose', 3, 'Panels score well, but ties are not always declared in writing.', [['good', 'Two people score on separate sheets.'], ['good', 'Same questions for all, and a practical test for finance.'], ['part', 'Ties are told to HR, not written down.']]);
  dig('W-voice', 2, 'Staff meet every month, but are not asked in a way that protects them.', [['part', 'One survey in 2023. 14 of 26 answered.'], ['weak', 'The results were shown to the management only.'], ['good', 'Two staff representatives meet the director every quarter, with minutes.']]);
  for (const e of exceptions(c)) {
    const findingFor: Record<string, string> = { 'budget:sitting': 'F-01', 'fwd:steps': 'F-02', 'fwd:dd:fw3': 'F-02', 'fwd:scr:fw3': 'F-02', 'fwd:aud:fw3': 'F-02', 'aud:rec:o2': 'F-03', 'proc:p1': 'F-04' };
    c.exceptions[e.id] = findingFor[e.id] ? { disposition: 'finding', note: '', findingId: findingFor[e.id] } : { disposition: 'accepted', note: e.id === 's-3' ? 'Demo: the partner has paid back the 600.' : 'Demo: explained by the partner and reflected in the rating.', findingId: '' };
  }
  c.log.push({ at: new Date().toISOString(), who: 'Lod', what: 'Demo case created with invented data' });
  return c;
}
