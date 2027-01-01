import { describe, expect, it } from 'vitest';
import { applies, controlState, emptyRating } from '../src/engine/assess';
import { evaluate, exceptions, readiness } from '../src/engine/decide';
import { CONTEXT_FACTORS, GATE } from '../src/engine/defaults';
import { demoCase } from '../src/engine/demo';
import { followOn } from '../src/engine/followOn';
import { CONTROL, CONTROLS } from '../src/engine/library';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import { ABSOLUTE, blankOrg, canReplace, capacity, CAPACITY, needOf, needsWhy, orgFacts, orgMissing, orgText, POSTS, SCALES, suggestPractice } from '../src/engine/org';
import type { Case, Practice, Rating } from '../src/engine/types';
import { planSlides } from '../src/slides/plan';
import { factRows, FACTS, postsOf, preset, applySelf, type SelfReply } from '../src/respond/self';
import { reportDocx } from '../src/word/make';
import JSZip from 'jszip';

const rate = (n: number, p: Partial<Rating> = {}): Rating => ({ ...emptyRating(), design: n, oe: n, evidence: 'verified', refs: [{ doc: 'D01', location: 'p. 3' }], observation: 'Seen', parts: Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => [`p${i}`, 'yes' as const])), tested: { of: 10, n: 10, bad: 0, what: '' }, asked: { a: 'x', b: 'y', same: 'yes' }, ...p });
function small(practice: '' | Practice = ''): Case {
  const c = newCase({ type: 'full', partner: 'Small CSO', controller: 'C' }); c.evidence.push({ id: 'D01', title: 'x', type: '', date: '', source: '', received: '', classification: 'Normal', note: '' });
  c.contribution.donorAnnual = 60_000; c.contribution.currency = 'EUR'; c.engagement.modules.forwarding = 'no'; for (const g of GATE) c.gate[g.id] = { status: 'yes', note: '' };
  for (const f of CONTEXT_FACTORS) c.context.scores[f.id] = { score: 1, unknown: false, note: '' };
  c.org = { ...blankOrg(), posts: { lead: { posts: 1, filled: 1 }, finance: { posts: 2, filled: 1 }, prog: { posts: 4, filled: 4 } }, practice }; return c;
}
const fill = (c: Case, std: number, key = 3) => { for (const x of CONTROLS) if (applies(x, c)) c.ratings[x.id] = rate(x.tier === 'standard' ? std : key); return c; };

describe('the level of practice', () => {
  it('only lowers supporting controls that exist, and never what the law or the agreement asks', () => {
    for (const id of SCALES) { expect(CONTROL[id], id).toBeTruthy(); expect(CONTROL[id].tier, id).toBe('standard'); expect(['Law', 'Agreement'], id).not.toContain(CONTROL[id].authority); }
    for (const id of ABSOLUTE) expect(CONTROL[id], id).toBeTruthy();
    const c = small('essential'); for (const x of CONTROLS) expect(needOf(c, x)).toBe(SCALES.has(x.id) ? 2 : 3); c.org!.practice = 'advanced'; for (const x of CONTROLS) expect(needOf(c, x)).toBe(x.tier !== 'standard' && canReplace(x) ? 4 : 3);
  });
  it('changes nothing for an assessment without it', async () => {
    const c = demoCase(), was = structuredClone(c); delete was.org; const a = evaluate(c), b = evaluate(was); expect(a.domains.map(d => [d.conclusion, d.reasons])).toEqual(b.domains.map(d => [d.conclusion, d.reasons]));
    expect(normalise(JSON.parse(JSON.stringify(newCase()))).org).toBeUndefined(); expect(await fingerprint(normalise(JSON.parse(JSON.stringify(was))))).toBe(await fingerprint(was)); was.status = 'final'; expect(readiness(was).some(x => x.id === 'org')).toBe(false);
  });
  it('judges a small organisation on what it needs, but not on less for the money', () => {
    const c = fill(small('standard'), 2), part = (x: Case) => evaluate(x).domains.find(d => d.code === 'M')!.conclusion; expect(part(c)).toBe('inadequate'); c.org!.practice = 'essential'; expect(part(c)).not.toBe('inadequate');
    const k = fill(small('essential'), 3, 2); expect(evaluate(k).domains.find(d => d.code === 'F')!.conclusion).not.toBe('adequate');
    const a = fill(small('advanced'), 3, 3); expect(evaluate(a).domains.find(d => d.code === 'F')!.conclusion).toBe('conditions'); expect(evaluate(fill(small('advanced'), 3, 4)).domains.find(d => d.code === 'F')!.conclusion).toBe('adequate');
  });
  it('does not accept the partner’s word alone as enough', () => { const c = small('essential'), x = CONTROL['M.01']; c.ratings['M.01'] = rate(2, { evidence: 'asserted' }); expect(controlState(x, c).short).toBe(true); c.ratings['M.01'] = rate(2); expect(controlState(x, c).short).toBe(false); });
  it('lets another arrangement count only when it is described, seen and allowed', () => {
    const c = small('standard'); c.engagement.modules.forwarding = 'yes'; const short = (id: string, r: Rating) => { c.ratings[id] = r; return controlState(CONTROL[id], c).short; }, alt = { text: 'The treasurer checks every month', ok: true };
    expect(short('F.03', rate(2))).toBe(true); expect(short('F.03', rate(2, { alt }))).toBe(false); expect(controlState(CONTROL['F.03'], c).effective).toBe(2);
    expect(short('F.03', rate(2, { alt: { ...alt, ok: false } }))).toBe(true); expect(short('F.03', rate(2, { alt: { ...alt, text: ' ' } }))).toBe(true); expect(short('F.03', rate(2, { alt, evidence: 'asserted' }))).toBe(true); expect(short('F.03', rate(1, { alt }))).toBe(true);
    expect(short('M.07', rate(1, { alt }))).toBe(false); for (const id of ABSOLUTE) expect(short(id, rate(2, { alt })), id).toBe(true); for (const x of CONTROLS) if (x.authority === 'Law') expect(canReplace(x)).toBe(false);
  });
  it('is suggested from the money, the risk and the size', () => {
    const c = small(); expect(suggestPractice(c).level).toBe('essential'); c.contribution.donorAnnual = 900_000; expect(suggestPractice(c).level).toBe('standard'); c.org!.practice = 'essential'; expect(needsWhy(c)).toBe(true); expect(orgMissing(c).join()).toContain('reason'); c.org!.why = 'Only one year'; expect(orgMissing(c).join()).not.toContain('reason');
    c.contribution.donorAnnual = 5_000_000; expect(suggestPractice(c).level).toBe('advanced'); c.contribution.donorAnnual = 60_000; c.engagement.modules.forwarding = 'yes'; expect(suggestPractice(c).level).toBe('standard');
    c.engagement.modules.forwarding = 'no'; c.contribution.currency = 'XYZ'; expect(suggestPractice(c).level).toBeNull(); c.contribution.currency = 'SEK'; c.contribution.donorAnnual = 1_500_000; expect(suggestPractice(c).level).toBe('essential');
    const d = small(); d.context.override = { level: 'Very high', reason: 'War' }; expect(suggestPractice(d).level).toBe('advanced'); d.org = undefined; d.context.override.level = ''; expect(suggestPractice(d).level).toBeNull();
  });
});

describe('the organisation', () => {
  it('counts posts, vacancies and what is unknown', () => {
    const c = small(), f = orgFacts(c); expect([f.posts, f.filled, f.vacant, f.office]).toEqual([7, 6, 1, 2]); expect(orgText(c)).toContain('1 post is vacant (14%)'); c.org!.posts.finance = { posts: 1, filled: 3 }; expect(orgFacts(c).wrong).toEqual(['Finance']); expect(orgFacts(c).vacant).toBe(0);
    c.org!.posts.finance = { posts: 2, filled: null }; expect(orgFacts(c).rows[1].vacant).toBeNull(); expect(orgMissing(c)[0]).toContain('finance'); c.engagement.type = 'spot'; expect(orgFacts(c).rows).toEqual([]);
  });
  it('sums up the capacity, and says so as a red flag when it is not enough', () => {
    const c = small(), set = (...v: ('yes' | 'part' | 'no')[]) => { CAPACITY.forEach((q, i) => { c.org!.cap[q.id] = { v: v[i] ?? 'yes', note: '' }; }); return capacity(c).result; };
    expect(capacity(c).result).toBeNull(); expect(set()).toBe('enough'); expect(set('part')).toBe('enough'); expect(set('part', 'part')).toBe('support'); expect(set('no')).toBe('support'); expect(set('no', 'no')).toBe('low');
    const ids = () => exceptions(c, evaluate(c).states).map(e => e.id).filter(x => x.startsWith('org')); expect(ids()).toEqual(['org:low', 'org:vacant:finance']); c.org!.vacant = 'Accountant since May'; expect(ids()).toEqual(['org:low']); c.org!.posts.finance.filled = 0; expect(ids()).toContain('org:finance');
  });
  it('keeps the posts for the next assessment and judges anew', () => { const n = followOn(demoCase(), evaluate(demoCase())); expect(n.org!.posts).toEqual(demoCase().org!.posts); expect(n.org!.cap).toEqual({}); expect(n.org!.practice).toBe(''); expect(n.org!.said).toBeUndefined(); });
});

describe('what the partner says about its people', () => {
  it('is read as people write it', () => {
    expect(['4 and 3', '4 posts, 3 filled', '4/3', '3 of 4', '4', '0', 'none', '-', 'many', ''].map(postsOf)).toEqual([...Array(4).fill({ posts: 4, filled: 3 }), { posts: 4, filled: null }, { posts: 0, filled: 0 }, { posts: 0, filled: 0 }, { posts: 0, filled: 0 }, null, null]);
    for (const p of POSTS) expect(FACTS.find(f => f.key === `post_${p.id}`)!.label).toBe(p.label);
  });
  it('fills the posts, and stays a claim for the capacity', () => {
    const c = newCase({ type: 'full', partner: 'X', controller: 'Y' }), r: SelfReply = { ref: '', by: '', on: '', answers: [], facts: { post_finance: '3 posts, 2 filled', vacant: 'Cashier', cap_cover: 'Not enough', cap_split: 'Enough' } }, rows = factRows(c, r);
    applySelf(c, r, rows.filter(preset).map(x => x.key), { by: '', on: '' }, ''); expect(c.org!.posts.finance).toEqual({ posts: 3, filled: 2 }); expect(c.org!.vacant).toBe('Cashier'); expect(c.org!.said).toEqual({ cover: 'no', split: 'yes' }); expect(c.org!.cap).toEqual({}); expect(factRows(c, r).every(x => x.same)).toBe(true);
  });
});

describe('the report and the slides', () => {
  const text = async (c: Case) => (await (await JSZip.loadAsync(await reportDocx(c))).file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, ' ');
  it('show the organisation, its capacity and the level', async () => { const c = demoCase(), x = await text(c); for (const s of ['The organisation and its capacity', 'Administrative capacity', 'Enough with support', '3 posts are vacant', 'standard level of practice', 'Needed']) expect(x).toContain(s); delete c.org; const y = await text(c); expect(y).not.toContain('The organisation and its capacity'); expect(y).not.toContain('Needed'); });
  it('keep the reviewer’s remarks out of the partner’s slides', () => {
    const c = demoCase(); c.org!.vacant = c.org!.cap.people.note = c.org!.why = 'SECRETNOTE'; const partner = planSlides(c, { stage: 'before', reader: 'partner', only: 'all' }), own = planSlides(c, { stage: 'before', reader: 'own', only: 'all' });
    expect(partner.some(s => s.kind === 'posts')).toBe(true); expect(JSON.stringify(partner)).not.toContain('SECRET'); expect(JSON.stringify(own)).toContain('SECRET');
  });
});
