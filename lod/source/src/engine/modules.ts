import { allStates, type CtrlState } from './assess';
import { DISBURSEMENT_QUESTIONS, FIN_INDICATORS, LOCI, RECURRENCE } from './defaults';
import type { Case, Recipient, Tranche } from './types';

const num = (v: number | null | undefined) => (typeof v === 'number' && isFinite(v) ? v : 0);

// ── Forwarding of funds ───────────────────────────────────────────────
export type FwdClass = 'forwarding' | 'not' | 'unclassified';
export const classify = (r: Recipient): FwdClass => {
  const t = [r.sameEntity, r.commonStructure, r.procurementPayment];
  if (t.includes('yes')) return 'not';
  if (t.every(x => x === 'no')) return 'forwarding';
  return 'unclassified';
};
export interface FwdNode { r: Recipient; level: number; cls: FwdClass; outstanding: number; cycle: boolean }
export function forwardingTree(c: Case) {
  const byId = Object.fromEntries(c.forwarding.map(r => [r.id, r]));
  const nodes: FwdNode[] = c.forwarding.map(r => {
    let level = 1, p = r.parentId, cycle = false; const seen = new Set([r.id]);
    while (p && byId[p]) { if (seen.has(p)) { cycle = true; break; } seen.add(p); level++; p = byId[p].parentId; }
    return { r, level, cls: classify(r), outstanding: Math.max(0, num(r.transferred) - num(r.liquidated)), cycle };
  });
  const fwd = nodes.filter(n => n.cls === 'forwarding');
  const first = fwd.filter(n => n.level === 1);
  const onward = fwd.filter(n => n.level > 1);
  const ceiling = num(c.contribution.ceiling);
  const firstPlanned = first.reduce((a, n) => a + num(n.r.planned), 0);
  // what reaches implementers = forwarded amounts not passed further down
  const passedOn = (id: string) => fwd.filter(n => n.r.parentId === id).reduce((a, n) => a + num(n.r.planned), 0);
  const leaves = fwd.reduce((a, n) => a + Math.max(0, num(n.r.planned) - passedOn(n.r.id)), 0);
  const maxStep = fwd.reduce((a, n) => Math.max(a, n.level), 0);
  const any = fwd.length > 0;
  const flag = c.engagement.modules.forwarding;
  return {
    nodes, count: fwd.length, unclassified: nodes.filter(n => n.cls === 'unclassified').length,
    firstPlanned, onwardPlanned: onward.reduce((a, n) => a + num(n.r.planned), 0), reachesImplementers: leaves,
    firstShare: ceiling ? firstPlanned / ceiling : null, maxStep,
    outstanding: fwd.reduce((a, n) => a + n.outstanding, 0), fees: fwd.reduce((a, n) => a + num(n.r.fee), 0),
    missing: {
      conditions: fwd.filter(n => n.r.conditions !== 'yes').map(n => n.r.name || n.r.id),
      dd: fwd.filter(n => n.r.dueDiligence !== 'yes').map(n => n.r.name || n.r.id),
      screened: fwd.filter(n => n.r.screened !== 'yes').map(n => n.r.name || n.r.id),
      audit: fwd.filter(n => !n.r.audit.trim()).map(n => n.r.name || n.r.id),
    },
    mismatch: (flag === 'no' && any) ? 'Engagement says no forwarding, but recipients are classified as forwarding'
      : (flag === 'yes' && !any && c.forwarding.length > 0) ? 'Engagement says forwarding, but no recipient is classified as forwarding' : '',
    cycles: nodes.filter(n => n.cycle).map(n => n.r.name || n.r.id),
  };
}

// ── Audits ────────────────────────────────────────────────────────────
export function auditAlerts(c: Case) {
  const obs = c.audits.observations.filter(o => o.fy && o.category);
  return obs.map(o => ({
    o,
    alert: obs.some(p => p.id !== o.id && p.category === o.category && p.fy === (o.fy as number) - 1),
    confirmed: RECURRENCE.find(x => x.id === o.recurrence)?.recurring ?? false,
  }));
}
export const recurringConfirmed = (c: Case) => auditAlerts(c).filter(a => a.alert && a.confirmed).length;

// ── Testing ───────────────────────────────────────────────────────────
export function testingStats(c: Case) {
  const t = c.testing.txns.filter(x => x.voucher.trim());
  const complete = t.filter(x => x.attrs.length === 6 && x.attrs.every(a => a === 'pass' || a === 'fail' || a === 'na'));
  const exc = complete.filter(x => x.attrs.includes('fail'));
  const proc = c.testing.proc.filter(p => p.ref.trim());
  const procComplete = proc.filter(p => p.attrs.length === 7 && p.attrs.every(a => a === 'pass' || a === 'fail' || a === 'na'));
  return {
    entered: t.length, complete: complete.length, incomplete: t.length - complete.length, exceptions: exc.length,
    rate: complete.length ? exc.length / complete.length : null,
    amountTested: complete.reduce((a, x) => a + num(x.amount), 0), questioned: t.reduce((a, x) => a + num(x.questioned), 0),
    coverage: c.testing.population.value ? complete.reduce((a, x) => a + num(x.amount), 0) / num(c.testing.population.value) : null,
    attrFails: [0, 1, 2, 3, 4, 5].map(i => complete.filter(x => x.attrs[i] === 'fail').length),
    proc: proc.length, procComplete: procComplete.length, procExceptions: procComplete.filter(p => p.attrs.includes('fail') || p.indicators.length).length,
    cash: c.testing.cash.filter(x => x.book !== null && x.cash !== null).map(x => {
      const total = num(x.cash) + num(x.vouchers), diff = total - num(x.book);
      const pct = num(x.book) ? Math.abs(diff) / num(x.book) : null;
      return { x, total, diff, pct, flag: pct === null ? '' : pct > 0.05 ? 'Critical' : pct > 0.01 ? 'High' : 'OK' };
    }),
    assetMismatch: c.testing.assets.filter(a => a.match === 'no').length,
  };
}

// Seeded random selection (documented and repeatable)
export function sampleNumbers(population: number, size: number, seed: string): number[] {
  let h = 2166136261;
  for (const ch of seed || 'lod') { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1_000_000) / 1_000_000; };
  const picked = new Set<number>();
  const n = Math.min(size, population);
  while (picked.size < n) picked.add(1 + Math.floor(rnd() * population));
  return [...picked].sort((a, b) => a - b);
}

// ── Financial health ──────────────────────────────────────────────────
export function finIndicators(c: Case) {
  const v = c.finHealth;
  return FIN_INDICATORS.map(ind => {
    const a = ind.calc.map(k => v[k]);
    let value: number | null = null;
    if (ind.id === 'deficits') value = a.every(x => x === null || x === undefined) ? null : a.filter(x => typeof x === 'number' && x < 0).length;
    else if (ind.id === 'gap') value = a[0] && a[1] !== null && a[1] !== undefined ? ((num(a[0]) - num(a[1])) / num(a[0])) * 100 : null;
    else if (a[0] !== null && a[0] !== undefined && a[1]) value = (num(a[0]) / num(a[1])) * (ind.unit === '%' ? 100 : 1);
    const t = c.method.fin[ind.id] ?? { watch: null, concern: null };
    let level: 'na' | 'ok' | 'watch' | 'concern' = 'na';
    if (value !== null) {
      const hit = (x: number | null) => x !== null && (ind.dir === 'low' ? value! <= x : value! >= x);
      level = hit(t.concern) ? 'concern' : hit(t.watch) ? 'watch' : 'ok';
    }
    return { ...ind, value, level, thresholds: t };
  });
}

// ── Delivery check ────────────────────────────────────────────────────
export function deliveryCheck(c: Case) {
  const d = c.delivery;
  if (d.spent === null || (d.activities === null && d.beneficiaries === null)) return { ready: false, gap: null as number | null, flag: false, timeGap: null as number | null, text: '' };
  const progress = Math.min(...[d.activities, d.beneficiaries].filter((x): x is number => x !== null));
  const gap = d.spent - progress;
  const timeGap = d.time === null ? null : d.spent - d.time;
  const flag = gap >= c.method.deliveryGap;
  return {
    ready: true, gap, timeGap, flag,
    text: flag ? `${d.spent}% of the budget is used but only ${progress}% of the planned delivery is achieved — a gap of ${Math.round(gap)} points. Assess jointly with the programme officer.`
      : `Spending and delivery are within ${c.method.deliveryGap} points of each other.`,
  };
}

// ── Corruption map coverage ───────────────────────────────────────────
export type Coverage = 'na' | 'notAssessed' | 'partial' | 'weak' | 'adequate' | 'strong';
export const COVERAGE_LABEL: Record<Coverage, string> = { na: 'Not applicable', notAssessed: 'Not assessed', partial: 'Partially assessed', weak: 'Weak', adequate: 'Adequate', strong: 'Strong' };
export function corruptionMap(c: Case, states: CtrlState[] = allStates(c)) {
  const S = Object.fromEntries(states.map(s => [s.ctrl.id, s]));
  return LOCI.map(l => {
    const linked = l.controls.map(id => S[id]).filter(s => s && s.inScope);
    const rated = linked.filter(s => s.status === 'rated');
    const weakest = rated.length ? Math.min(...rated.map(s => s.effective as number)) : null;
    const unaddressed = linked.filter(s => s.status !== 'rated').length;
    let cov: Coverage;
    if (!linked.length) cov = 'na';
    else if (!rated.length) cov = 'notAssessed';
    else if (weakest !== null && weakest <= 2) cov = 'weak';
    else if (unaddressed) cov = 'partial';
    else cov = (weakest as number) >= 4 ? 'strong' : 'adequate';
    return { ...l, linked: linked.map(s => s.ctrl.id), weakest, cov, unaddressed };
  });
}

// ── Disbursement readiness ────────────────────────────────────────────
export type DisbCode = 'pending' | 'proceed' | 'conditions' | 'defer' | 'escalate';
export const DISB_LABEL: Record<DisbCode, string> = {
  pending: 'Not yet assessed', proceed: 'Proceed', conditions: 'Proceed subject to specified conditions',
  defer: 'Defer pending clarification', escalate: 'Escalate for decision',
};
export function disbursement(t: Tranche): { code: DisbCode; reasons: string[] } {
  const unanswered = DISBURSEMENT_QUESTIONS.filter(q => !t.answers[q.id]?.a);
  if (unanswered.length) return { code: 'pending', reasons: [`${unanswered.length} question(s) unanswered`] };
  const no = DISBURSEMENT_QUESTIONS.filter(q => t.answers[q.id].a === 'no');
  if (no.some(q => q.id === 'critical')) return { code: 'escalate', reasons: ['Open critical finding or unreported suspicion'] };
  const critNo = no.filter(q => q.critical);
  if (critNo.length) return { code: 'defer', reasons: critNo.map(q => q.text) };
  if (no.length) return { code: 'conditions', reasons: no.map(q => q.text) };
  return { code: 'proceed', reasons: [] };
}
