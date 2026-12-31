import { describe, expect, it } from 'vitest';
import { readReply, taskOf, topicsOf } from '../src/ai/ask';
import { auditHint, misfit, ORG_TYPES, orgLabel, SUPPORT_TYPES, supportLabel } from '../src/engine/dac';
import { evaluate, summary } from '../src/engine/decide';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import { applyForm } from '../src/form/apply';
import { BOX, decode, encode, formPages, layout, TYPES } from '../src/form/layout';
import { readPage } from '../src/form/read';
import type { Case } from '../src/engine/types';
import first from './older/first.json';
import { scan } from './scan';

const info = (c: Case) => evaluate(c).checks.find(x => x.id === 'info')!.detail;
describe('OECD DAC types', () => {
  it('have a code, a name, a group and a text, each once', () => {
    for (const list of [ORG_TYPES, SUPPORT_TYPES]) { expect(new Set(list.map(x => x.code)).size).toBe(list.length); for (const x of list) { expect(x.name && x.group && x.about, x.code).toBeTruthy(); expect(x.about).toMatch(/\.$/); } }
    expect(SUPPORT_TYPES.filter(x => x.own).map(x => x.code)).toEqual(['other']); for (const x of SUPPORT_TYPES) if (x.code !== 'other') expect(auditHint(x.code), x.code).not.toBe('');
  });
  it('are asked in a new appraisal, and nothing is filled in beforehand', () => {
    const c = newCase({ type: 'full' }); expect([c.partner.type, c.contribution.supportForm]).toEqual(['', '']); expect(info(c)).toContain('type of organisation'); expect(info(c)).toContain('type of support');
    c.partner.type = '23000'; c.contribution.supportForm = 'C01'; expect(info(c)).not.toMatch(/type of/); expect(info(newCase({ type: 'spot' }))).not.toContain('type of');
  });
  it('leave earlier answers alone', async () => {
    const c = normalise(structuredClone(first.case) as unknown as Case); expect(await fingerprint(c)).toBe(first.print); expect([orgLabel(c.partner.type), supportLabel(c.contribution.supportForm)]).toEqual(['National NGO', 'Project / programme support']);
    expect(auditHint(c.contribution.supportForm)).toContain('ISA 800'); expect(summary(c, evaluate(c)).en).not.toContain('OECD'); expect(misfit(c)).toBe(''); expect(info(c)).toBe('');
  });
  it('are written out in the summary', () => { const c = newCase({ type: 'full' }); c.partner.type = '22000'; c.contribution.supportForm = 'B01'; expect(summary(c, evaluate(c)).en).toContain('type of organisation is: Donor country-based NGO (22000); the type of support is: Core support to NGOs, other private bodies, PPPs and research institutes (B01).'); });
  it('point out what does not fit', () => {
    const f = (type: string, supportForm: string) => { const c = newCase(); c.partner.type = type; c.contribution.supportForm = supportForm; return misfit(c); };
    for (const [o, s] of [['23000', 'A01'], ['12003', 'A02'], ['21000', 'B02'], ['41000', 'B01'], ['12001', 'B01']]) expect(f(o, s), `${o} ${s}`).not.toBe('');
    for (const [o, s] of [['12001', 'A01'], ['12002', 'A02'], ['41000', 'B02'], ['21000', 'B01'], ['31000', 'B01'], ['51000', 'B01'], ['62000', 'B01'], ['90000', 'A01'], ['23000', 'C01'], ['', 'A01'], ['23000', '']]) expect(f(o, s), `${o} ${s}`).toBe('');
  });
  it('can be crossed on paper', () => {
    const d = formPages(['basics']).find(p => p.ids[0] === TYPES)!, l = layout(d); expect(decode(encode(d, 5))).toEqual({ desc: d, tag: 5 }); expect(l.bottom).toBeLessThan(802); for (const g of l.groups) for (const o of g.options) expect(o.x + BOX).toBeLessThan(550);
    const r = readPage(scan(d, { 'org=23000': 'x', 'support=B01': 'x' })); if (!r.ok) throw new Error(r.why); const v = Object.fromEntries(r.page.groups.map(g => [g.group.id, g.values])); expect(v).toEqual({ org: ['23000'], support: ['B01'] });
    const c = newCase(); applyForm(c, { checks: v, texts: {} }); expect([c.partner.type, c.contribution.supportForm]).toEqual(['23000', 'B01']);
  });
  it('AI help may only suggest a code from the list', () => {
    const c = newCase({ type: 'full' }), t = topicsOf(c, evaluate(c), false)[0], { ids } = taskOf(t), id = Object.keys(ids).find(k => ids[k].field === 'type')!, find = () => ({ doc: 'Statutes', label: 'page 1', text: 'national association' }) as never;
    const say = (note: string) => readReply(JSON.stringify({ answers: [{ id, answer: 'value', note, quotes: [{ page: '1.1', text: 'national association' }] }] }), ids, find).found.map(p => p.answer);
    expect(say('23000 = Developing country-based NGO')).toEqual(['23000']); expect(say('99999')).toEqual([]); expect(say('A national NGO')).toEqual([]);
  });
});
