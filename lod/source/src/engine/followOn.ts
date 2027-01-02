// The next assessment of the same partner. What is known about the partner is kept. What was checked, decided or signed last time is not.
import { DEEP_AREA } from './deep';
import type { Evaluation } from './decide';
import { newCase, now } from './newCase';
import { blankOrg } from './org';
import type { Case } from './types';

export function followOn(c: Case, ev: Evaluation): Case {
  const n = structuredClone(c), fresh = newCase();
  n.id = fresh.id; n.status = 'draft'; n.finalised = null; n.createdAt = n.updatedAt = now(); n.questions = 2; n.engagement.modules.culture = 'full';
  for (const [k, r] of Object.entries(n.ratings)) {
    // A spot check in between rates no controls, so the rating before it still is the last one.
    const last = ev.states.find(x => x.ctrl.id === k)?.effective ?? r.previous ?? null;
    n.ratings[k] = { ...r, previous: last, design: null, oe: null, evidence: '', refs: [], observation: '', testRef: '', self: null, scopeReason: '' };
    for (const x of ['parts', 'tested', 'asked', 'why', 'alt'] as const) delete n.ratings[k][x];
  }
  for (const [k, r] of Object.entries(n.deep ?? {})) { if (DEEP_AREA[k]) n.deep![k] = { level: null, previous: r.level ?? r.previous, note: '', a: {} }; else delete n.deep![k]; }
  Object.assign(n.engagement, { type: '', date: fresh.engagement.date, periodFrom: '', periodTo: '', simplifiedGround: '' });
  // Proof, figures and decisions belong to the review they were made in.
  n.testing = fresh.testing; n.delivery = fresh.delivery; n.finHealth = fresh.finHealth; n.budget = fresh.budget; n.overrides = fresh.overrides; n.qa = fresh.qa;
  n.noDonorRisks = { ...n.noDonorRisks, confirmed: false };
  for (const g of Object.values(n.gate)) g.status = '';
  for (const [k, d] of Object.entries(n.exceptions)) if (d.disposition !== 'finding') delete n.exceptions[k];
  // The posts are where to start from. The judgement is made anew.
  if (n.org) n.org = { ...blankOrg(), posts: n.org.posts, vacant: n.org.vacant };
  // The agreement still binds. How each commitment stands is asked anew.
  for (const d of n.project?.duties ?? []) { d.state = ''; d.note = ''; }
  delete n.ai; delete n.own;
  n.log = [{ at: n.createdAt, who: n.engagement.controller, what: `Started from ${c.partner.acronym || c.partner.name} ${c.engagement.date}; previous ratings carried over` }];
  return n;
}
