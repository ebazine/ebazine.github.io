// The project and the agreement: what it is about, what we have promised the partner, and what the partner has promised us.
import { openAi, type ViewProps } from '../App';
import { nextId } from '../ui/kit';
import { ABOUT, byDate, DUTY_KINDS, DUTY_STATES, hasProject, kindOf, passed, projectOf, stateText } from '../engine/project';
import { CONTROL } from '../engine/library';
import type { Case, Duty } from '../engine/types';
import { Area, EditBtn, Btn, Field, fmtN, Fold, Num, Panel, Pill, Seg, Select, Text } from '../ui/kit';
import { Spark } from '../ui/Logo';
import { blankFinding } from './conclude';

/** The offer to read the project documents. */
export const ProjectOffer = ({ c }: { c: Case }) => c.status === 'final' ? null : <section className="offer" aria-label="Project documents"><Spark /><p><b>{hasProject(c) ? 'Have more project documents?' : 'Do you have the agreement, the project document or the budget?'}</b> AI can take out the facts, the payments and what each side has promised, for you to check.</p>
  <div className="row"><Btn onClick={() => openAi(c.id, 'project')}>Upload documents</Btn></div></section>;

const tone = (d: Duty) => d.state === 'met' ? 'good' as const : d.state === 'notmet' ? 'bad' as const : passed(d) ? 'warn' as const : 'neutral' as const;
export const dutyWhen = (d: Duty) => [d.when, d.date, d.amount !== null ? fmtN(d.amount) : ''].filter(Boolean).join(' · ');

export function ProjectPage({ c, up, go }: ViewProps) {
  const p = c.project, all = p?.duties ?? [];
  const set = (id: string, x: Partial<Duty>, log?: string) => up(y => { Object.assign(projectOf(y).duties.find(d => d.id === id)!, x); }, log);
  const raise = (d: Duty) => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push(blankFinding(id, { title: `Commitment not met: ${d.text}`.slice(0, 90), controls: kindOf(d.kind).controls.slice(0, 1), criteria: [d.text, d.when, d.place && `(${d.place})`].filter(Boolean).join(' '), condition: d.note })); }, `Finding ${id} raised from commitment ${d.id}`); go('findings', id); };
  const side = (s: Duty['side'], title: string, about: string) => { const list = byDate(all.filter(d => d.side === s)), bad = list.filter(d => d.state === 'notmet').length, late = list.filter(d => passed(d)).length;
    return <section><div className="spread"><h2>{title}{list.length > 0 && ` (${list.length})`}</h2><EditBtn small onClick={() => up(x => { const l = projectOf(x).duties; l.push({ id: nextId('K', l.map(d => d.id)), side: s, kind: 'other', text: '', when: '', date: '', amount: null, place: '', quote: '', state: '', note: '' }); })}>Add</EditBtn></div>
      <p className="soft">{about}{bad > 0 && <> <b>{bad} not met.</b></>}{late > 0 && <> <b>{late} with a date that has passed.</b></>}</p>
      {!list.length && <p className="soft">Nothing here yet.</p>}
      {list.map(d => <Fold key={d.id} start={!d.text} head={<><b>{d.text || 'New commitment'}</b><Pill tone={tone(d)}>{stateText(d)}</Pill><span className="small soft">{[kindOf(d.kind).label, dutyWhen(d)].filter(Boolean).join(' · ')}</span></>}><div className="stack">
        {d.quote && <span className="source">{d.place}: “{d.quote}”</span>}
        <div className="qrow"><span><b>How does it stand?</b></span><Seg aria={`How does it stand: ${d.text}`} value={d.state} onChange={v => set(d.id, { state: (v ?? '') as Duty['state'] }, `Commitment ${d.id} set to ${DUTY_STATES.find(x => x.value === v)?.label.toLowerCase() ?? 'not checked'}`)} options={DUTY_STATES.map(x => ({ ...x }))} /></div>
        <Field label="Note" hint={d.state === 'notmet' ? 'What has happened, and why?' : undefined}><Area rows={2} value={d.note} onChange={v => set(d.id, { note: v })} /></Field>
        <Field label="Commitment"><Area rows={2} value={d.text} bad={!d.text.trim()} onChange={v => set(d.id, { text: v })} /></Field>
        <div className="grid2"><Field label="When or how often"><Text value={d.when} onChange={v => set(d.id, { when: v })} /></Field><Field label="Next date"><Text type="date" value={d.date} onChange={v => set(d.id, { date: v })} /></Field>
          <Field label="What it is about"><Select blank={null} value={d.kind} onChange={v => set(d.id, { kind: v })} options={DUTY_KINDS.map(k => ({ value: k.id, label: k.label }))} /></Field><Field label={`Amount${c.contribution.currency && ` (${c.contribution.currency})`}`}><Num value={d.amount} onChange={v => set(d.id, { amount: v })} /></Field>
          <Field label="Where it stands" wide hint="Document, paragraph and page"><Text value={d.place} onChange={v => set(d.id, { place: v })} /></Field></div>
        {s === 'them' && kindOf(d.kind).controls.length > 0 && <p className="small">Shown with these controls: {kindOf(d.kind).controls.map((id, i) => <span key={id}>{i > 0 && ', '}<button className="link" title={CONTROL[id].title} onClick={() => go('controls', id)}>{id} {CONTROL[id].title}</button></span>)}</p>}
        <div className="row">{s === 'them' && d.state === 'notmet' && <EditBtn small onClick={() => raise(d)}>Raise a finding</EditBtn>}<EditBtn small kind="danger" onClick={() => up(x => { const q = projectOf(x); q.duties = q.duties.filter(y => y.id !== d.id); }, undefined, `${d.id} removed`)}>Remove</EditBtn></div></div></Fold>)}</section>; };
  return <>
    <h1>Project and agreement</h1>
    <p className="lead">What the money is for, and what each side has promised the other. This is what you measure against. Optional.</p>
    <ProjectOffer c={c} />
    <Panel title="The project"><div className="stack">{ABOUT.map(a => <Field key={a.id} label={a.label} hint={a.hint}><Area rows={2} value={p?.[a.id] ?? ''} onChange={v => up(x => { projectOf(x)[a.id] = v; })} /></Field>)}</div></Panel>
    {side('us', 'What we have promised the partner', 'Such as payments, answers within a time, and dialogue. Check that the donor has done its part before you blame the partner for a delay.')}
    {side('them', 'What the partner has promised us', 'Such as reports, audits and rules for purchases. They are shown next to the controls they bear on, and in the report.')}
    <p className="small soft gap">These are short versions. The agreement itself applies. This is not legal advice.</p>
  </>;
}

/** For the report on the screen. */
export function ProjectReport({ c }: { c: Case }) {
  const p = c.project!, list = (s: Duty['side']) => byDate(p.duties.filter(d => d.side === s && d.text.trim()));
  return <>{ABOUT.filter(a => p[a.id].trim()).map(a => <p key={a.id}><b>{a.label}.</b> {p[a.id]}</p>)}
    {(['us', 'them'] as const).map(s => list(s).length > 0 && <div key={s}><h3>{s === 'us' ? 'What the donor has promised the partner' : 'What the partner has promised the donor'}</h3>
      <table><thead><tr><th>Commitment</th><th>When</th><th>Where it stands</th><th>State</th></tr></thead><tbody>{list(s).map(d => <tr key={d.id}><td>{d.text}</td><td>{dutyWhen(d) || '–'}</td><td>{d.place || '–'}</td><td>{stateText(d)}{d.note && `. ${d.note}`}</td></tr>)}</tbody></table></div>)}
    {p.duties.length > 0 && <p>These are short versions. The agreement itself applies.</p>}</>;
}
