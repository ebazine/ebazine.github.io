import type { EngType, Method, Stage } from './types';

export const ENG_TYPES: { id: EngType; label: string; stage: Stage; appraisal: boolean; hint: string }[] = [
  { id: 'full', label: 'Full appraisal', stage: 'A', appraisal: true, hint: 'New contribution: every core control, all modules that apply' },
  { id: 'simplified', label: 'Simplified appraisal', stage: 'S', appraisal: true, hint: 'Only on a ground the rules of the donor permit. Floor controls, budget and structure — never skipped' },
  { id: 'amendment', label: 'Amendment', stage: 'M', appraisal: true, hint: 'Major amendment: the controls the change touches; revalidate the register' },
  { id: 'spot', label: 'Spot check', stage: 'F', appraisal: false, hint: 'During implementation: follow the money to real invoices, goods, people and activities. No rating of controls' },
  { id: 'followup', label: 'Follow-up of controls', stage: 'F', appraisal: false, hint: 'During implementation: rate the controls again, with a spot check of payments' },
  { id: 'auditreview', label: 'Audit & report review', stage: 'R', appraisal: false, hint: 'Annual audit, management letter and financial report' },
  { id: 'completion', label: 'Completion review', stage: 'C', appraisal: false, hint: 'Final audit, unspent funds and interest, assets, open findings' },
];
export const engType = (t: string) => ENG_TYPES.find(e => e.id === t);

export const SIMPLIFIED_GROUNDS = [
  { id: 'i', label: '(i) Small grant below the donor\'s threshold' },
  { id: 'ii', label: '(ii) Known partner — prior assessments verified as current' },
  { id: 'iii', label: '(iii) Exceptional unforeseeable urgency — decided and documented, controller signs' },
];

export const PARTNER_TYPES = ['National NGO', 'International NGO', 'Faith-based organisation', 'Microfinance institution',
  'Private sector or membership body', 'Public agency', 'Multilateral organisation', 'Other'];
export const SUPPORT_FORMS = ['Project / programme support', 'Core support', 'State-to-state', 'Short / small contribution'];
export const AUDIT_REGIME: Record<string, string> = {
  'Project / programme support': 'Annual audit of the financial report (ISA 800/805) with agreed-upon procedures (ISRS 4400), a management letter and a management response.',
  'Core support': 'Statutory audit if to international or equivalent standards; management letter and management response still required.',
  'State-to-state': 'Supreme audit institution as starting point, with an explicit assessment of its capacity and timeliness; complementary audit where needed.',
  'Short / small contribution': 'Up to 23 months: a final audit may suffice. For small grants other forms of control may replace audit if risk-justified and decided.',
};

export const GATE = [
  { id: 'relevance', label: 'Strategic relevance: a defensible results chain to a goal area of the governing strategy', na: false },
  { id: 'funds', label: 'Funds available within the budget or authorisation of the donor', na: false },
  { id: 'legal', label: 'Legal capacity: the partner is a legal entity able to sign; registration evidence held', na: false },
  { id: 'sanctions', label: 'Sanctions: partner, board and key staff not on the applicable sanctions lists (UN, EU, national)', na: false },
  { id: 'stateaid', label: 'State aid or subsidy rules: assessment not required, or completed', na: true },
  { id: 'type', label: 'Appraisal type confirmed (full or simplified, with ground); QA and controller involvement set', na: false },
  { id: 'publicity', label: 'Partner informed of transparency obligations (public access, open-data publication) and personal-data handling', na: false },
];

export const CONTEXT_FACTORS = [
  { id: 'amount', label: 'Annual grant amount (millions, case currency)', levels: ['< 2', '2–10', '10–30', '> 30'], weight: 2 },
  { id: 'share', label: 'Grant share of partner income', levels: ['< 25%', '25–50%', '50–75%', '> 75%'], weight: 2 },
  { id: 'forwarding', label: 'Forwarding of funds', levels: ['None', 'One step, few recipients', 'One step, many recipients', 'More than one step'], weight: 3 },
  { id: 'track', label: 'Track record with the donor', levels: ['Long and clean', 'Some history', 'New partner', 'Past irregularities'], weight: 2 },
  { id: 'audit', label: 'Audit history', levels: ['Clean; minor letter points', 'Moderate observations', 'Recurring or material observations', 'Modified opinion or no audit'], weight: 3 },
  { id: 'economy', label: 'Sector and political-economy exposure', levels: ['Low-risk service delivery', 'Mixed', 'Politically connected sector', 'State- or party-affiliated; gatekeepers'], weight: 2 },
  { id: 'sanctions', label: 'Sanctions and high-risk counterparties', levels: ['None', 'Limited', 'Security, transport, fuel or customs in scope', 'Conflict-affected cross-border operations'], weight: 2 },
  { id: 'cash', label: 'Cash and mobile-money intensity', levels: ['Bank only', 'Some cash', 'Significant cash or mobile money', 'Mostly cash'], weight: 1 },
  { id: 'seah', label: 'SEAH exposure', levels: ['No direct contact', 'Adult participants', 'Vulnerable adults', 'Children or highly vulnerable groups'], weight: 2 },
  { id: 'ada', label: 'Anti-democratic activity screening signal', levels: ['None', 'Low', 'Unresolved indications', 'Credible concern'], weight: 3 },
  { id: 'staff', label: 'Key staff turnover and vacancies', levels: ['Stable', 'Some turnover', 'High turnover', 'Key posts vacant'], weight: 2 },
  { id: 'absorption', label: 'Absorption: increase of partner income from the grant', levels: ['< 10%', '10–30%', '30–60%', '> 60%'], weight: 2 },
];
export const CONTEXT_LEVELS = ['Low', 'Medium', 'High', 'Very high'] as const;

export const ELIGIBILITY = [
  { id: 'bonus', label: 'Bonuses or performance pay' },
  { id: 'sitting', label: 'Sitting allowances' },
  { id: 'topups', label: 'Salary top-ups to civil servants' },
  { id: 'perdiem', label: 'Per diems above actual cost or differentiated by seniority' },
  { id: 'business', label: 'Business-class travel or luxury hotels' },
  { id: 'reserves', label: 'Reserves or endowment funded by the grant' },
  { id: 'contingency', label: "Unspecified contingency or 'miscellaneous'" },
  { id: 'taxes', label: 'Taxes where exemption or refund is available' },
  { id: 'overhead', label: 'Undisclosed or double-counted overhead' },
  { id: 'noactivity', label: 'Expenditure with no corresponding activity' },
  { id: 'levy', label: 'UN 1% coordination levy in the contribution budget (multilateral)' },
  { id: 'buildings', label: 'Buildings or land (usually needs explicit approval from the donor)' },
];
export const COST_TYPES = ['Salaries', 'Benefits', 'Inventory and equipment', 'Activity and result-area costs', 'Travel and per diem',
  'Consultancy services', 'Office and administration', 'Stated overhead / indirect costs', 'Audit', 'Monitoring, evaluation and learning',
  'Security', 'Forwarded to third parties', 'Other'];
export const MUSTS = [
  { id: 'audit', label: 'Audit line consistent with last audit fee and required scope' },
  { id: 'mel', label: 'Monitoring, evaluation (where partner-contracted) and learning' },
  { id: 'control', label: 'Finance and control functions adequately resourced' },
  { id: 'fwdfollow', label: "Partner's own follow-up of third parties (if forwarding)" },
  { id: 'fwdaudit', label: 'Downstream audits of third parties (if forwarding)' },
];

export const FIN_INPUTS = [
  { id: 'currentAssets', label: 'Current assets' }, { id: 'currentLiabilities', label: 'Current liabilities' },
  { id: 'unrestrictedCash', label: 'Unrestricted cash available' }, { id: 'monthlyOpex', label: 'Monthly operating expenditure' },
  { id: 'totalIncome', label: 'Total income (last year)' }, { id: 'largestDonor', label: 'Income from largest donor' },
  { id: 'donorIncome', label: 'Income from this donor' }, { id: 'plannedSpend', label: 'Planned expenditure (next 12 months)' },
  { id: 'confirmedFunding', label: 'Confirmed financing (next 12 months)' }, { id: 'overdueLiabilities', label: 'Obligations past due' },
  { id: 'payroll3m', label: 'Payroll for the next 3 months' }, { id: 'fundsAvailable', label: 'Funds available for payroll' },
  { id: 'advances', label: 'Outstanding advances' }, { id: 'annualSpend', label: 'Annual expenditure' },
  { id: 'eligibleSpent', label: 'Eligible expenditure in the period' }, { id: 'plannedPeriod', label: 'Planned expenditure in the period' },
  { id: 'deficitY1', label: 'Result, year –2 (surplus +, deficit –)' }, { id: 'deficitY2', label: 'Result, year –1' }, { id: 'deficitY3', label: 'Result, latest year' },
  { id: 'restrictedHeld', label: 'Restricted funds held' }, { id: 'restrictedOwed', label: 'Remaining eligible obligations on restricted funds' },
];
// direction 'low' = lower is worse; 'high' = higher is worse
export const FIN_INDICATORS = [
  { id: 'liquidity', label: 'Liquidity ratio', unit: 'x', dir: 'low', calc: ['currentAssets', 'currentLiabilities'], help: 'Current assets ÷ current liabilities' },
  { id: 'runway', label: 'Unrestricted cash runway', unit: 'months', dir: 'low', calc: ['unrestrictedCash', 'monthlyOpex'], help: 'Unrestricted cash ÷ monthly operating expenditure' },
  { id: 'donorDep', label: 'Dependence on largest donor', unit: '%', dir: 'high', calc: ['largestDonor', 'totalIncome'], help: 'Largest donor ÷ total income' },
  { id: 'thisDonorDep', label: 'Dependence on this donor', unit: '%', dir: 'high', calc: ['donorIncome', 'totalIncome'], help: 'Income from this donor ÷ total income' },
  { id: 'gap', label: 'Funding gap', unit: '%', dir: 'high', calc: ['plannedSpend', 'confirmedFunding'], help: '(Planned – confirmed) ÷ planned' },
  { id: 'overdue', label: 'Overdue liabilities', unit: '%', dir: 'high', calc: ['overdueLiabilities', 'currentLiabilities'], help: 'Past-due obligations ÷ current liabilities' },
  { id: 'payroll', label: 'Payroll cover', unit: 'x', dir: 'low', calc: ['fundsAvailable', 'payroll3m'], help: 'Funds available ÷ payroll for 3 months' },
  { id: 'advances', label: 'Advance exposure', unit: '%', dir: 'high', calc: ['advances', 'annualSpend'], help: 'Outstanding advances ÷ annual expenditure' },
  { id: 'absorption', label: 'Budget absorption', unit: '%', dir: 'low', calc: ['eligibleSpent', 'plannedPeriod'], help: 'Eligible expenditure ÷ planned in the period' },
  { id: 'deficits', label: 'Deficit years (of last three)', unit: 'years', dir: 'high', calc: ['deficitY1', 'deficitY2', 'deficitY3'], help: 'Number of years with a deficit' },
  { id: 'restricted', label: 'Restricted funding cover', unit: 'x', dir: 'low', calc: ['restrictedHeld', 'restrictedOwed'], help: 'Restricted funds held ÷ remaining eligible obligations' },
];

export const LOCI = [
  { id: 'sod', locus: 'Segregation of duties and cash', act: 'Embezzlement; unrecorded receipts', tri: 'O', controls: ['F.03', 'F.05', 'F.06', 'F.20'], beasts: ['tapeworm', 'hoarding-monitor'] },
  { id: 'auth', locus: 'Payment authorisation', act: 'Unauthorised or fictitious payments; changed bank details', tri: 'O', controls: ['F.04', 'O.05', 'F.17', 'O.11'], beasts: ['spoofed-mongoose', 'tapeworm'] },
  { id: 'board', locus: 'Board and management', act: 'Unchecked management discretion; override', tri: 'O/R', controls: ['O.03', 'O.04', 'O.11'], beasts: ['boardroom-dormouse', 'old-walrus'] },
  { id: 'fwd', locus: 'Forwarding of funds', act: 'Kick-backs, embezzlement, nepotism in recipient selection', tri: 'O', controls: ['S.05', 'S.06', 'S.04'], beasts: ['hermit-crab', 'pantomime-horse', 'tithe-weasel'] },
  { id: 'proc', locus: 'Procurement', act: 'Kick-backs, bid rigging, split purchases, inflated prices', tri: 'O', controls: ['P.01', 'P.02', 'P.06', 'P.07'], beasts: ['bloated-bullfrog', 'velvet-civet'] },
  { id: 'suppliers', locus: 'Suppliers and contracts', act: 'Fictitious or related suppliers; substitution at delivery', tri: 'O', controls: ['P.04', 'O.07', 'P.08'], beasts: ['hermit-crab', 'swap-jackdaw', 'layer-nautilus'] },
  { id: 'recruit', locus: 'Recruitment and consultants', act: 'Nepotism; ghost consultants', tri: 'O', controls: ['H.01', 'H.02', 'O.07'], beasts: ['cowbird', 'weaverbird'] },
  { id: 'payroll', locus: 'Payroll', act: 'Ghost employees; inflated salaries; double charging', tri: 'O', controls: ['H.03', 'H.04', 'H.06', 'H.07'], beasts: ['nesting-cuckoo', 'famine-buffalo'] },
  { id: 'perdiem', locus: 'Per diem, workshops and travel', act: 'Inflated participant lists; sitting allowances', tri: 'P/O', controls: ['B.05', 'F.06', 'F.10'], beasts: ['gorged-tick'] },
  { id: 'advances', locus: 'Advances', act: 'Unreported or diverted advances', tri: 'O', controls: ['F.10', 'F.05', 'F.04'], beasts: ['gorged-tick', 'tapeworm'] },
  { id: 'assets', locus: 'Assets, fleet and stores', act: 'Asset stripping; fuel theft; private use', tri: 'O', controls: ['L.01', 'L.02', 'V.05'], beasts: ['silver-magpie', 'storeroom-rat'] },
  { id: 'mobile', locus: 'Cash transfers and mobile money', act: 'Ghost recipients; agent capture', tri: 'O', controls: ['F.19', 'V.04'], beasts: ['sim-swarm', 'phantom-leopard', 'doorstep-jackal'] },
  { id: 'service', locus: 'Service delivery points', act: 'Access payments; informal fees', tri: 'O', controls: ['M.05', 'T.05', 'C.03', 'V.06'], beasts: ['turnstile-lynx', 'gatekeeper-badger'] },
  { id: 'reporting', locus: 'Reporting', act: 'Falsified results or costs; double funding', tri: 'P/R', controls: ['F.08', 'F.09', 'M.03', 'V.02'], beasts: ['mirage-oryx', 'swarm-locust', 'echo-lyrebird'] },
  { id: 'culture', locus: 'Culture and handling of suspicions', act: 'Suppression of cases; retaliation', tri: 'R', controls: ['C.03', 'C.05', 'C.04', 'H.09'], beasts: ['vengeful-raven', 'desk-ostrich'] },
  { id: 'sanctions', locus: 'Sanctions and high-risk counterparties', act: 'Funds reaching designated or conflict actors', tri: 'O', controls: ['C.07', 'C.09', 'C.08'], beasts: ['stone-marten', 'toll-crocodile', 'trapdoor-spider'] },
];

export const TXN_ATTRS = ['Authorised before payment', 'Supporting documents complete', 'Eligible and within the budget line', 'Correct period', 'Recorded and coded to the donor project', 'Taxes, withholding and receipts correct'];
export const PROC_ATTRS = ['Method per thresholds', 'Competition obtained', 'Conflict-of-interest declarations', 'Evaluation documented', 'Supplier verified', 'Delivery accepted', 'Payment matched'];
export const PROC_INDICATORS = [
  'Purchases just below approval thresholds', 'Quotes with identical formatting or errors', 'Suppliers share bank, phone or address',
  'Same supplier wins repeatedly', 'Losing bidders always appear together', 'Supplier created shortly before the tender',
  'Repeated emergency or single-source buying', 'Specification fits only one supplier', 'Contract increased substantially after award',
  'Payment before confirmed delivery',
];
export const PAYROLL_TESTS = [
  'Staff sharing a bank account or phone', 'Duplicate ID numbers', 'Payroll compared with the HR register', 'Pay after the leaving date',
  'Unusual salary increases', 'Staff charged above 100% across projects', 'Bank file compared with the approved payroll',
  'Salary and consultancy to the same person', 'Senior management pay reviewed separately',
];

export const ML_CATEGORIES = ['Unreported or unliquidated advances', 'Authorisation breaches', 'Transactions without documentation', 'Procurement violations',
  'Missing or late reconciliations', 'Payroll and timesheets', 'Assets and inventory', 'Tax and statutory', 'Budget overruns and reallocations',
  'Reporting errors', 'Forwarded funds and third parties', 'Governance', 'Other'];
export const RECURRENCE = [
  { id: 'same', label: 'Same finding repeated', recurring: true },
  { id: 'cause', label: 'Same underlying cause', recurring: true },
  { id: 'ineffective', label: 'Previous recommendation ineffective', recurring: true },
  { id: 'similar', label: 'Similar control weakness', recurring: false },
  { id: 'unrelated', label: 'Same category, unrelated', recurring: false },
];

export const ACTION_TYPES = [
  { id: 'cp', label: 'Condition precedent', note: 'Met before decision or agreement' },
  { id: 'sc', label: 'Special condition', note: 'Regulated in the agreement' },
  { id: 'risk', label: 'Risk register response', note: "The donor's own measure; write the risk in the register" },
  { id: 'dialogue', label: 'Dialogue issue', note: 'Behaviour or relation to influence' },
  { id: 'info', label: 'Information request', note: 'Documentation silent or missing' },
  { id: 'icr', label: 'Internal control review scope', note: 'Needs an independent review' },
  { id: 'ml', label: 'Management-letter point', note: 'Partner action, verified at follow-up' },
  { id: 'financial', label: 'Financial review or recovery', note: 'Eligibility of costs, repayment' },
  { id: 'report', label: 'Reporting obligation', note: "Suspicion reported to the donor's investigation function" },
];
export const ACTION_STATUS = ['Open', 'In progress', 'Implemented – to verify', 'Closed – verified', 'Closed – risk accepted'];
export const CLOSED = (s: string) => s === 'Closed – verified' || s === 'Closed – risk accepted';

export const DISBURSEMENT_QUESTIONS = [
  { id: 'accounted', text: 'Previous funding adequately accounted for (report approved)', critical: true },
  { id: 'conditions', text: 'Agreement conditions due by now are fulfilled', critical: true },
  { id: 'critical', text: 'No open critical finding or unreported suspicion', critical: true },
  { id: 'bank', text: 'Bank-account details independently verified (unchanged or confirmed)', critical: true },
  { id: 'advances', text: 'Outstanding advances and unspent balance are reasonable', critical: false },
  { id: 'cash', text: 'Cash on hand does not already cover the next period', critical: false },
  { id: 'audit', text: 'No material audit observation left unresolved', critical: false },
  { id: 'forecast', text: "The next period's cash-flow need is credible", critical: false },
];

export const DEFAULT_METHOD: Method = {
  capPartly: 3, capAsserted: 2, capNotTestable: 3,
  inadequateShare: 0.5, conditionsShare: 0.25,
  contextThresholds: [1.75, 2.5, 3.25],
  contextWeights: Object.fromEntries(CONTEXT_FACTORS.map(f => [f.id, f.weight])),
  likelihoodLabels: ['Very unlikely', 'Unlikely', 'Likely', 'Very likely'],
  consequenceLabels: ['Minor', 'Moderate', 'Major', 'Severe'],
  riskMatrix: [['Low', 'Low', 'Medium', 'Medium'], ['Low', 'Medium', 'Medium', 'High'], ['Medium', 'Medium', 'High', 'Very high'], ['Medium', 'High', 'Very high', 'Very high']],
  fuMatrix: {
    Low: ['Annual audit to the required standard. One follow-up (desk review and visit) per agreement period. Disbursement per plan.',
      'Annual audit with agreed-upon procedures on the weak areas. Follow-up within 6 months to verify conditions. Disburse once conditions precedent are met.',
      'Appraisal: internal control review before decision; if approved, conditions precedent and smaller tranches. Implementation: corrective plan; follow-up at each tranche.'],
    Medium: ['Annual audit. One spot check per year. Disbursement per plan.',
      'Annual audit with extended procedures. Two spot checks per year. Next disbursement depends on verified conditions.',
      'Appraisal: internal control review before decision; if approved, semi-annual tranches tied to approved reports. Implementation: hold the next disbursement pending corrective action.'],
    High: ['Annual audit with extended scope. Two spot checks per year. Semi-annual disbursement.',
      'Extended audit including third parties. Spot check per tranche. Tranches tied to an approved report and verified liquidation.',
      'Appraisal: do not proceed on current evidence — review first; consider redesign or rejection. Implementation: hold disbursement; special audit; inform the Head of Development Cooperation.'],
    'Very high': ['Extended audit including third parties. Quarterly controller follow-up. Tranches tied to verified liquidation.',
      'As High, plus a no-objection clause above a procurement threshold and third-party monitoring. Inform the Head of Development Cooperation.',
      'Appraisal: recommend rejection or fundamental redesign, documenting the risk against the cost of not supporting. Implementation: suspend disbursement; consider termination.'],
  },
  sampleSizes: { Low: 15, Medium: 25, High: 40, 'Very high': 60 },
  qaRequired: false,
  deliveryGap: 20,
  fin: {
    liquidity: { watch: 1.2, concern: 1 }, runway: { watch: 3, concern: 1 }, donorDep: { watch: 60, concern: 80 },
    thisDonorDep: { watch: 50, concern: 75 }, gap: { watch: 20, concern: 40 }, overdue: { watch: 10, concern: 25 },
    payroll: { watch: 1.2, concern: 1 }, advances: { watch: 5, concern: 10 }, absorption: { watch: 70, concern: 50 },
    deficits: { watch: 1, concern: 2 }, restricted: { watch: 1.05, concern: 1 },
  },
};
