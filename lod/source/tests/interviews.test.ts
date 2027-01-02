import { aiNote, applyProposals, batches, merge, readReply, taskOf, type Proposal } from '../src/ai/ask';
import { fromText, hide, type Doc } from '../src/ai/docs';
import { nameWords, plainPlace, TALK_SCHEMA, talkTitles, talkTopics, topicsFor, twoScales } from '../src/ai/interviews';
import { finder } from '../src/ai/places';
import { modelFor, suggest } from '../src/ai/models';
import { evaluate } from '../src/engine/decide';
import { CONTROL } from '../src/engine/library';
import { demoCase } from '../src/engine/demo';
import { newCase } from '../src/engine/newCase';

const talk = (title: string, text: string): Doc => ({ name: title, title, scanned: 0, parts: fromText(text).map((p, i) => ({ id: String(i + 1), ...p })) });
const HR = 'Interview with HR officer, 2026-11-03', NEW = 'Interview with staff member, 2026-11-04';
const notes = [talk(HR, 'Every post is advertised for two weeks.\n\nA panel of three always scores the candidates.'), talk(NEW, 'Was asked to start by the director. No interview took place.')];
const who = { [HR]: { role: 'HR officer', date: '2026-11-03' }, [NEW]: { role: 'staff member', date: '2026-11-04' } };
const use = { service: 'Claude', model: 'm' };
const fresh = () => newCase({ type: 'full', partner: 'Example' });
const key = (c = fresh()) => talkTopics(c, evaluate(c), true).flatMap(t => t.items).find(i => i.practice && CONTROL[i.control!].tier !== 'standard' && twoScales(CONTROL[i.control!]))!;

describe('interview notes', () => {
  it('suggests topics from the role', () => {
    expect([...topicsFor(['HR officer'])]).toEqual(['H', 'W', 'T']); expect(topicsFor(['Procurement officer'])).toContain('P'); expect(topicsFor(['Finance manager']).has('H')).toBe(false); expect(topicsFor(['']).size).toBe(0);
  });
  it('gives each interview its own title and takes the names out', () => {
    const t = { role: 'HR officer', date: '2026-11-03', name: 'Anna Berg' }; expect(talkTitles([t, t])).toEqual([HR, `${HR} (2)`]);
    expect(hide('Anna Berg said that Anna signs. ANNABEL checks.', nameWords([t]), false)).toBe('[hidden] said that [hidden] signs. ANNABEL checks.');
  });
  it('asks about practice and never about the rules', () => {
    const c = fresh(), items = talkTopics(c, evaluate(c), false).flatMap(t => t.items); expect(items.some(i => i.kind === 'q')).toBe(true); expect(items.filter(i => i.kind === 'c').every(i => i.practice && i.levels!.length === 5)).toBe(true); expect(items.some(i => i.kind === 'f')).toBe(false);
    expect(TALK_SCHEMA.properties.answers.items.required).toContain('people'); expect(batches(notes)[0].text).toContain(`title="${HR}"`);
  });
  it('believes that two people agree or not only when both are quoted', () => {
    const c = fresh(), t = talkTopics(c, evaluate(c), false).find(t => t.id === 'H')!, { ids } = taskOf(t), find = plainPlace(finder(notes)), a = { page: '1.1', text: 'A panel of three always scores the candidates' }, b = { page: '2.1', text: 'No interview took place' };
    const r = readReply(JSON.stringify({ answers: [{ id: 'Q1', answer: 'weak', note: 'x', people: 'different', quotes: [a, b] }, { id: 'Q2', answer: 'strong', note: 'x', people: 'same', quotes: [a] }, { id: 'Q3', answer: 'strong', note: 'x', people: 'one', quotes: [{ page: '1.1', text: 'we never said anything like this' }] }] }), ids, find);
    expect(r.found.map(p => p.people)).toEqual(['different', undefined]); expect(r.lost).toBe(1); expect(r.found[0].sources.map(s => [s.doc, s.label])).toEqual([[HR, 'paragraph 2'], [NEW, 'paragraph 1']]);
  });
  it('marks what it fills in as told, so that the limit without proof holds', () => {
    const c = fresh(), item = key(c), p: Proposal = { item, answer: '5', note: 'The HR officer says so.', people: 'different', sources: [{ doc: HR, label: 'paragraph 1', text: 'a' }, { doc: NEW, label: 'paragraph 1', text: 'b' }] };
    applyProposals(c, [p], use, who); const r = c.ratings[item.control!]; expect([r.design, r.oe, r.evidence, r.asked]).toEqual([null, 5, 'asserted', { a: 'HR officer', b: 'staff member', same: 'no' }]);
    expect(c.evidence.map(d => [d.type, d.date, d.classification])).toEqual([['Interview', '2026-11-03', 'Sensitive'], ['Interview', '2026-11-04', 'Sensitive']]); expect(r.observation).toContain(`Source: ${HR}, paragraph 1: “a”`);
    const state = () => evaluate(c).states.find(s => s.ctrl.id === item.control)!; expect(state().status).toBe('unaddressed'); r.design = 5; expect(state().effective).toBeLessThanOrEqual(c.method.capAsserted);
    expect(aiNote(c)).toContain('notes of these interviews'); expect(aiNote(c)).not.toContain('from this document');
  });
  it('never changes a rating that rests on proof, and keeps an answer when told to', () => {
    const c = demoCase(), items = talkTopics(c, evaluate(c), true).flatMap(t => t.items), item = items.find(i => i.practice && c.ratings[i.control!]?.evidence === 'verified')!, q = items.find(i => i.kind === 'q' && i.now === 'Strong')!, before = structuredClone(c.ratings[item.control!]), eff = evaluate(c).states.map(s => s.effective), sources = [{ doc: HR, label: 'paragraph 1', text: 'a' }];
    expect(item.fixed).toBe(true); applyProposals(c, [{ item, answer: '1', note: 'Said.', sources }, { item: q, answer: 'weak', note: 'Said.', sources, keep: true }], use, who);
    const r = c.ratings[item.control!]; expect([r.design, r.oe, r.evidence]).toEqual([before.design, before.oe, 'verified']); expect(r.observation).toContain('Said.'); expect(evaluate(c).states.map(s => s.effective)).toEqual(eff);
    expect(talkTopics(c, evaluate(c), true).flatMap(t => t.items).find(i => i.id === q.id)!.now).toBe('Strong');
  });
  it('lets the lower answer decide when long notes are read in parts', () => {
    const item = key(), p = (answer: string): Proposal => ({ item, answer, note: answer, sources: [] }); expect(merge([p('4')], [p('2')], true)[0].answer).toBe('2'); expect(merge([p('4')], [p('2')])[0].answer).toBe('4');
  });
  it('has a model of its own', () => { const list = ['claude-sonnet-5-6', 'claude-opus-5-6']; expect(suggest('claude', 'interviews', list)[0].id).toBe('claude-opus-5-6'); expect(modelFor({ service: 'claude', key: 'k', keep: false, list, picked: { interviews: 'claude-sonnet-5-6' } }, 'interviews')).toBe('claude-sonnet-5-6'); });
});
