// Lod — case model. Everything a controller records lives in one Case object, stored on the user's own machine.

export type EngType = 'full' | 'simplified' | 'amendment' | 'followup' | 'spot' | 'auditreview' | 'completion';
export type Stage = 'A' | 'S' | 'M' | 'F' | 'R' | 'C';
export type Tier = 'floor' | 'critical' | 'standard';
export type Authority = 'Law' | 'Agreement' | 'Donor rule' | 'Donor guidance' | 'Own methodology' | 'Good practice';
export type ContextLevel = 'Low' | 'Medium' | 'High' | 'Very high';

export interface Control {
  id: string; domain: string; title: string; question: string; evidence: string;
  levels: string[]; test: string; redFlags: string; lead: string; stages: string; appliesIf: string;
  coso: string; frameworks: string; country: string; response: string; fraud: string;
  tier: Tier; authority: Authority; source: string; beasts: string[]; depth: 'core' | 'extended';
  /** What the question consists of, answered one by one. A part that must hold limits the rating. */ parts?: ControlPart[];
  /** Key controls: one scale for the rules and one for what is done. The others share "levels". */ paper?: string[]; practice?: string[];
  /** "Show me the last…": a real case to ask for. */ last?: string;
  /** What a test counts, such as "payments in the period". */ unit?: string; /** Test everything, not a sample. */ whole?: boolean;
  /** How it read in the first set of questions, for assessments made with those. */ was?: Partial<Control>; since?: number;
}
export interface ControlPart { key: string; text: string; must?: boolean }
export type PartAnswer = 'yes' | 'part' | 'no' | 'na';
export interface Domain { code: string; name: string; anchor: string }
export interface Beast {
  id: string; code: string; name: string; method: string; family: string; colour: string;
  observation: string; firstTest: string; portrait: string; safeguarding: boolean;
}

export type EvidenceStatus = '' | 'verified' | 'partly' | 'asserted' | 'notprovided' | 'na' | 'scope';
export interface EvidenceRef { doc: string; location: string }
export interface Rating {
  design: number | null;            // 1–5 control design
  oe: number | 'nt' | null;          // 1–5 operating effectiveness, or 'nt' = not yet testable
  evidence: EvidenceStatus;
  refs: EvidenceRef[];
  observation: string;
  testRef: string;
  self: number | null;              // partner self-rating
  previous: number | null;          // effective rating at the previous engagement
  naReason: string; naApprover: string; naDate: string;
  scopeReason: string;
  // Added with the second set of questions. Left out until used, so that older final cases keep their fingerprint.
  parts?: Record<string, PartAnswer>;
  /** How many there were, how many were tested, how many failed and how. */ tested?: { of: number | null; n: number | null; bad: number | null; what: string };
  /** Two people asked separately, by role. */ asked?: { a: string; b: string; same: '' | 'yes' | 'no' };
  /** Why the rating stands although something speaks against it. */ why?: string;
  /** What the partner does instead, when the control cannot be solved in the usual way. */ alt?: { text: string; ok: boolean };
}

/** The level of practice that fits the partner and the grant. */
export type Practice = 'essential' | 'standard' | 'advanced';
export interface Org {
  posts: Record<string, { posts: number | null; filled: number | null }>; /** Which posts are vacant, since when, and who does the work. */ vacant: string;
  cap: Record<string, { v: '' | 'yes' | 'part' | 'no'; note: string }>; practice: '' | Practice; why: string;
  /** What the partner says itself about its capacity. A claim. */ said?: Record<string, 'yes' | 'part' | 'no'>;
}

export interface DeepAnswer { v: '' | 'good' | 'part' | 'weak' | 'na'; note: string }
export interface DeepRecord { level: number | null; previous?: number | null; note: string; a: Record<string, DeepAnswer> }
/** What the partner says about itself on one control. A claim, never a rating. */
export interface OwnAnswer { v: '' | 'yes' | 'part' | 'no' | 'na'; text: string; doc: string }
/** One time that proposals from AI help were added. */
export interface AiUse { at: string; service: string; model: string; docs: string[]; answers: number; /** Suggested payments for the spot check, from a ledger, or answers from interview notes. */ kind?: 'ledger' | 'interviews' | 'project' }
/** Something that the donor ("us") or the partner ("them") has promised the other. */
export interface Duty { id: string; side: 'us' | 'them'; kind: string; text: string; when: string; date: string; amount: number | null; /** Document, paragraph and page. */ place: string; quote: string; state: '' | 'met' | 'later' | 'notmet'; note: string }
export interface Project { about: string; goals: string; who: string; roles: string; duties: Duty[] }
export interface Doc { id: string; title: string; type: string; date: string; source: string; received: string; classification: string; note: string }

export type GateStatus = '' | 'yes' | 'no' | 'pending' | 'na';
export interface Recipient {
  id: string; parentId: string; name: string; /** OECD DAC code. Left out until used. */ type?: string; legalForm: string; country: string; relationship: string;
  sameEntity: string; commonStructure: string; procurementPayment: string; // 'yes' | 'no' | ''
  planned: number | null; transferred: number | null; liquidated: number | null; fee: number | null;
  conditions: string; dueDiligence: string; ddDate: string; screened: string; audit: string; auditReceived: string;
  risk: string; openFindings: string; nextMonitoring: string;
}
export interface AuditYear { id: string; fy: number | null; period: string; firm: string; signer: string; yearsSigned: number | null; standard: string; opinion: string; letter: string; response: string; received: string; due: string }
export interface Observation { id: string; fy: number | null; category: string; text: string; priority: string; response: string; status: string; recurrence: string }
export interface Txn { id: string; voucher: string; date: string; payee: string; line: string; amount: number | null; basis: string; attrs: string[]; questioned: number | null; findingId: string }
export interface ProcFile { id: string; ref: string; method: string; value: number | null; attrs: string[]; indicators: string[]; note: string }
/** Not in order, or could not be shown at all. */
export type SpotAnswer = 'ok' | 'bad' | 'none' | 'na';
export interface SpotItem {
  id: string; area: string; ref: string; date: string; who: string; what: string; line: string; amount: number | null;
  /** Why it was picked. */ basis: string; /** What to look at here, suggested by AI and accepted. */ hint?: string;
  checks: Record<string, SpotAnswer>; a: number | null; b: number | null; signs: string[]; note: string; place: string; questioned: number | null;
  /** The item it was followed from. */ from?: string;
  /** From an earlier version, with fewer checks. */ old?: boolean;
  /** The checks the focus quiz chose for it. Left out when all are asked. */ only?: string[];
}
/** The focus quiz: the answers, and what the reviewer changed in the advice. */
export interface Focus { a: Record<string, string[]>; n?: Record<string, number>; keys?: Record<string, string[]> }
export interface CashCount { id: string; location: string; date: string; custodian: string; counter: string; book: number | null; cash: number | null; vouchers: number | null }
export interface AssetCheck { id: string; tag: string; description: string; registerLocation: string; foundLocation: string; donor: string; match: string; note: string }
export interface Finding {
  id: string; controls: string[]; title: string; criteria: string; condition: string; cause: string; consequence: string;
  amount: number | null; severity: '' | 'Critical' | 'High' | 'Medium' | 'Low';
  decision: { text: string; by: string; date: string };
}
export interface Action {
  id: string; findingId: string; type: string; text: string; owner: string; donorOfficer: string;
  originalDue: string; revisedDue: string; extensionReason: string; status: string;
  implementationEvidence: string; verificationProcedure: string; verifier: string; verificationDate: string;
  closureNote: string; residualExposure: string; acceptanceAuthority: string;
  // The action plan. Left out until used, like Case.deep.
  priority?: string; person?: string; plan?: string; proof?: string; reportBy?: string;
  response?: { view: '' | 'agree' | 'part' | 'no'; text: string; by: string; date: string; reply: string };
}
export interface Risk {
  id: string; domain: string; source: string; name: string; description: string;
  likelihood: number | null; consequence: number | null; response: string; measure: string; owner: string; when: string; status: string;
}
export interface Tranche { id: string; label: string; amount: number | null; date: string; answers: Record<string, { a: string; note: string }>; note: string }
export interface LogEntry { at: string; who: string; what: string }

export interface Method {
  capPartly: number; capAsserted: number; capNotTestable: number;
  inadequateShare: number; conditionsShare: number;
  contextThresholds: [number, number, number];
  contextWeights: Record<string, number>;
  likelihoodLabels: string[]; consequenceLabels: string[]; riskMatrix: string[][];
  fuMatrix: Record<string, string[]>;
  sampleSizes: Record<string, number>;
  qaRequired: boolean;
  deliveryGap: number;
  /** Percent. Left out until changed, so that finished assessments keep their fingerprint. */
  spotLimit?: number;
  /** Up to the first a grant is small, from the second it is large. Euros a year. Left out until changed. */ grantSize?: [number, number];
  fin: Record<string, { watch: number | null; concern: number | null }>;
}

export interface Case {
  id: string; schema: 4; createdAt: string; updatedAt: string;
  status: 'draft' | 'review' | 'reviewed' | 'final';
  demo?: boolean;
  /** Which set of questions it uses. Left out in assessments made with the first set, which keep it. */ questions?: number;
  engagement: {
    type: EngType | ''; date: string; periodFrom: string; periodTo: string; controller: string; programmeOfficer: string; reviewer: string;
    overlay: 'Rwanda' | 'None'; simplifiedGround: string; depthChoice: 'auto' | 'extended';
    modules: { forwarding: '' | 'yes' | 'no'; procurement: boolean; mobile: boolean; delivery: boolean; mfi: boolean; /** Working culture and leadership: 'full' means only in a full appraisal. Left out in assessments made before version 5.11, which do not have it. */ culture?: 'full' | 'yes' | 'no' };
  };
  partner: { name: string; acronym: string; type: string; legalForm: string; country: string; regNo: string; ownership: string; leaders: string; history: string; regulator: string };
  contribution: { title: string; number: string; strategy: string; supportForm: string; template: string; ceiling: number | null; currency: string; period: string; partnerIncome: number | null; donorAnnual: number | null };
  gate: Record<string, { status: GateStatus; note: string }>;
  context: { scores: Record<string, { score: number | null; unknown: boolean; note: string }>; override: { level: string; reason: string } };
  evidence: Doc[];
  ratings: Record<string, Rating>;
  /** Answers to the questions in each sub-topic. Left out until used, so that the fingerprint of older final cases still holds. */
  deep?: Record<string, DeepRecord>;
  /** The partner's self-assessment. Left out until used. */
  own?: { by: string; on: string; answers: Record<string, OwnAnswer>; stopped: string; improve: string };
  /** Posts, vacancies, capacity and the level of practice. Left out until used. */
  org?: Org;
  /** The project and the commitments in the agreement. Left out until used. */
  project?: Project;
  /** What AI help has drafted. Left out until used. */
  ai?: AiUse[];
  forwarding: Recipient[];
  audits: { years: AuditYear[]; observations: Observation[] };
  budget: { items: Record<string, { found: string; amount: number | null; ref: string; action: string }>; costs: Record<string, number | null>; musts: Record<string, string> };
  finHealth: Record<string, number | null>;
  delivery: { budget: number | null; spent: number | null; activities: number | null; beneficiaries: number | null; time: number | null; note: string };
  corruption: Record<string, { comment: string; response: string }>;
  testing: {
    population: { count: number | null; value: number | null; from: string; to: string; source: string; complete: string; materiality: number | null; method: string; seed: string };
    /** What was picked and checked. The two lists after it come from earlier versions. */
    items?: SpotItem[];
    /** Left out until the quiz is used. */ focus?: Focus;
    txns: Txn[]; proc: ProcFile[]; cash: CashCount[]; assets: AssetCheck[]; payroll: Record<string, { done: string; result: string }>;
  };
  exceptions: Record<string, { disposition: string; note: string; findingId: string }>;
  findings: Finding[];
  actions: Action[];
  /** How progress is reported to the donor. */
  reporting?: { frequency: string; first: string; to: string; how: string };
  risks: Risk[];
  noDonorRisks: { confirmed: boolean; reason: string };
  followUp: { what: string; how: string; who: string; when: string }[];
  overrides: Record<string, { conclusion: string; reason: string; approver: string; date: string }>;
  tranches: Tranche[];
  qa: { reviewer: string; date: string; comment: string; signed: boolean };
  finalised: { date: string; by: string; hash: string } | null;
  method: Method;
  log: LogEntry[];
}
