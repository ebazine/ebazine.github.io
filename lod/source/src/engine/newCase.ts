import { CONTEXT_FACTORS, DEFAULT_METHOD, GATE } from './defaults';
import type { Case, EngType } from './types';

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const now = () => new Date().toISOString();

export function newCase(init: { type?: EngType | ''; partner?: string; controller?: string } = {}): Case {
  return {
    id: uid('case-'), schema: 4, questions: 2, createdAt: now(), updatedAt: now(), status: 'draft',
    engagement: {
      type: init.type ?? '', date: now().slice(0, 10), periodFrom: '', periodTo: '', controller: init.controller ?? '', programmeOfficer: '', reviewer: '',
      overlay: 'Rwanda', simplifiedGround: '', depthChoice: 'auto',
      modules: { forwarding: '', procurement: false, mobile: false, delivery: false, mfi: false },
    },
    partner: { name: init.partner ?? '', acronym: '', type: '', legalForm: '', country: 'Rwanda', regNo: '', ownership: '', leaders: '', history: '', regulator: '' },
    contribution: { title: '', number: '', strategy: '', supportForm: 'Project / programme support', template: '', ceiling: null, currency: 'EUR', period: '', partnerIncome: null, donorAnnual: null },
    gate: Object.fromEntries(GATE.map(g => [g.id, { status: '', note: '' }])),
    context: { scores: Object.fromEntries(CONTEXT_FACTORS.map(f => [f.id, { score: null, unknown: false, note: '' }])), override: { level: '', reason: '' } },
    evidence: [], ratings: {}, forwarding: [], audits: { years: [], observations: [] },
    budget: { items: {}, costs: {}, musts: {} }, finHealth: {},
    delivery: { budget: null, spent: null, activities: null, beneficiaries: null, time: null, note: '' },
    corruption: {},
    testing: { population: { count: null, value: null, from: '', to: '', source: '', complete: '', materiality: null, method: '', seed: '' }, txns: [], proc: [], cash: [], assets: [], payroll: {} },
    exceptions: {}, findings: [], actions: [], risks: [], noDonorRisks: { confirmed: false, reason: '' },
    followUp: [], overrides: {}, tranches: [], qa: { reviewer: '', date: '', comment: '', signed: false }, finalised: null,
    method: structuredClone(DEFAULT_METHOD),
    log: [{ at: now(), who: init.controller ?? '', what: 'Case created' }],
  };
}

// Stable serialisation for the integrity fingerprint
export function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}
export async function fingerprint(c: Case): Promise<string> {
  // The id is left out so that a copy opened from a file still verifies.
  const { finalised, log, updatedAt, id, ...rest } = c; void finalised; void log; void updatedAt; void id;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(rest)));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Bring older or partial files up to the current shape
export function normalise(raw: Partial<Case>): Case {
  const base = newCase();
  const c = { ...base, ...raw } as Case;
  c.engagement = { ...base.engagement, ...(raw.engagement ?? {}), modules: { ...base.engagement.modules, ...(raw.engagement?.modules ?? {}) } };
  c.partner = { ...base.partner, ...(raw.partner ?? {}) };
  c.contribution = { ...base.contribution, ...(raw.contribution ?? {}) };
  c.gate = { ...base.gate, ...(raw.gate ?? {}) };
  c.context = { scores: { ...base.context.scores, ...(raw.context?.scores ?? {}) }, override: { ...base.context.override, ...(raw.context?.override ?? {}) } };
  c.testing = { ...base.testing, ...(raw.testing ?? {}), population: { ...base.testing.population, ...(raw.testing?.population ?? {}) } };
  c.method = { ...base.method, ...(raw.method ?? {}), fin: { ...base.method.fin, ...(raw.method?.fin ?? {}) } };
  c.schema = 4;
  if (raw.questions === undefined) delete c.questions; // made with the first set of questions
  return c;
}
