import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { ENG_TYPES } from '../src/engine/defaults';
import { newCase } from '../src/engine/newCase';
import { partnerPlan } from '../src/engine/plan';
import { slidesPptx } from '../src/slides/make';
import { cut, planSlides, type SlideChoice } from '../src/slides/plan';
import type { Action, Case } from '../src/engine/types';

const ALL: SlideChoice[] = (['before', 'after'] as const).flatMap(stage => (['partner', 'own'] as const).flatMap(reader => (['all', 'severe'] as const).map(only => ({ stage, reader, only }))));
const words = (c: Case, o: SlideChoice) => JSON.stringify(planSlides(c, o));
async function texts(b: Uint8Array) { const z = await JSZip.loadAsync(b); let all = ''; for (const [n, f] of Object.entries(z.files)) if (/\.(xml|rels)$/.test(n)) all += `\n${n} ${await f.async('string')}`; return { z, all }; }
/** A case with a reported suspicion, a donor's own measure and a comment that the partner must not see. */
function secretCase() {
  const c = demoCase(), base = c.actions[0]; c.findings.push({ ...c.findings[0], id: 'F-90', title: 'SECRETTITLE', condition: 'SECRETCONDITION', severity: 'Critical', amount: 987654 });
  const act = (id: string, f: string, type: string, text: string): Action => ({ ...structuredClone(base), id, findingId: f, type, text }); c.actions.push(act('A-90', 'F-90', 'report', 'SECRETREPORT'), act('A-91', 'F-90', 'ml', 'SECRETSIBLING'), act('A-92', c.findings[0].id, 'risk', 'OWNMEASURE'));
  const a = partnerPlan(c).rows[0].a; a.response = { view: 'no', text: 'REASONTEXT', by: 'X', date: '2026-01-01', reply: 'OURCOMMENT' }; return c;
}

describe('slides', () => {
  it('never shows the partner a reported suspicion, the donor’s own measures or the reviewer’s comments, also not in the notes of the file', async () => {
    const c = secretCase(), hidden = /SECRET|F-90|987\D{0,8}654|OWNMEASURE|OURCOMMENT|Overall conclusion/;
    for (const o of ALL.filter(x => x.reader === 'partner')) { expect(words(c, o)).not.toMatch(hidden); expect((await texts(await slidesPptx(c, o))).all).not.toMatch(hidden); }
    const own = words(c, { stage: 'after', reader: 'own', only: 'all' }); for (const x of ['SECRETTITLE', 'SECRETREPORT', 'OWNMEASURE', 'OURCOMMENT', 'REASONTEXT', 'Internal. Not for the partner']) expect(own).toContain(x);
  }, 30000);
  it('shows answers only after the management response', () => {
    const c = secretCase(); expect(words(c, { stage: 'before', reader: 'own', only: 'all' })).not.toMatch(/REASONTEXT|OURCOMMENT|No answer yet/);
    expect(words(c, { stage: 'after', reader: 'partner', only: 'all' })).toContain('REASONTEXT');
  });
  it('has every finding and every recommendation that the reader may see', () => {
    const c = demoCase(); for (const o of ALL.filter(x => x.only === 'all')) { const t = words(c, o), p = partnerPlan(c); for (const f of o.reader === 'own' ? c.findings : c.findings.filter(f => !p.secret.includes(f))) expect(t).toContain(`${f.id} `); for (const { a } of p.rows) expect(t).toContain(cut(a.text, 80).slice(0, 60)); }
  });
  it('keeps long text in the notes when the slide shortens it, and spreads many recommendations', () => {
    const c = demoCase(), long = `START ${'word '.repeat(900)}END`; c.findings[0].condition = long; for (let i = 0; i < 25; i++) c.actions.push({ ...structuredClone(c.actions[0]), id: `A-${200 + i}`, text: `Recommendation ${i} ${'more '.repeat(60)}` });
    for (const o of ALL) { const s = planSlides(c, o), f = s.find(x => x.title.startsWith(c.findings[0].id)); if (!f) continue; expect(f.notes).toContain('END'); expect(JSON.stringify({ ...f, notes: '' })).not.toContain('END'); for (let i = 0; i < 25; i++) expect(JSON.stringify(s)).toContain(`Recommendation ${i} `); }
  });
  it('makes a sound file for every kind of assessment, and whatever the text holds', async () => {
    for (const t of ENG_TYPES) { const c = demoCase(); c.engagement.type = t.id; c.partner.name = 'Ŋora & <b> "x" \u0000👍'; c.findings[1].condition = 'line one\nline two & <tag>';
      const { z, all } = await texts(await slidesPptx(c, { stage: 'after', reader: 'own', only: 'all' })); expect(Object.values(z.files).some(f => f.dir)).toBe(false); expect(all).not.toContain('\u0000'); expect(all).toContain('&lt;tag&gt;');
      const types = await z.file('[Content_Types].xml')!.async('string'); for (const m of types.matchAll(/PartName="\/([^"]+)"/g)) expect(z.file(m[1]), m[1]).toBeTruthy(); }
    const empty = newCase({ type: 'full' }); for (const o of ALL) expect(planSlides(empty, o).length).toBeGreaterThan(0);
  }, 30000);
  it('has no logo but the user’s own, and a watermark on every layout when asked for', async () => {
    const o: SlideChoice = { stage: 'before', reader: 'partner', only: 'all' }, a = await texts(await slidesPptx(demoCase(), o)), b = await texts(await slidesPptx(demoCase(), o, null, 'DRAFT'));
    expect(Object.keys(a.z.files).filter(n => /^ppt\/media\/.*\.(png|svg)$/.test(n))).toEqual([]); expect(a.all).not.toContain('>DRAFT<'); expect(b.all.match(/>DRAFT</g)).toHaveLength(6);
  }, 20000);
});
