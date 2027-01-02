// The frame around an assessment: a rail on wide screens, and a bar with a menu on small ones.
import type { ViewProps } from '../App';
import { nextStep, tools, type Step } from '../engine/steps';
import { engType } from '../engine/defaults';
import { Lens, LodName, OwnPlate, Plumb, Spark, Version } from './Logo';
import { Menu } from './kit';

export interface Entry { label: string; act: () => void; view?: string }
type P = Pick<ViewProps, 'c' | 'ev' | 'go'> & { view: string; st: Step[]; step?: Step; places: Entry[]; /** What the menu holds: for this assessment, and for Lod as a whole. */ mine: Entry[]; lod: Entry[]; /** Opens AI help. Not in a final assessment. */ ai?: () => void; find: () => void; saved: string };
const kind = (c: ViewProps['c']) => `${engType(c.engagement.type)?.label ?? 'Type not chosen'}${c.demo ? ' · demo' : ''}`;
const Name = ({ c, go }: Pick<P, 'c' | 'go'>) => <button className="who" onClick={() => go('overview')}><strong>{c.partner.name || 'Unnamed partner'}</strong><span>{kind(c)}</span></button>;
const Group = ({ name, list }: { name: string; list: Entry[] }) => <div role="group" aria-label={name}><p className="mh" aria-hidden="true">{name}</p>{list.map(x => <button key={x.label} onClick={x.act}>{x.label}</button>)}</div>;
/** Names short enough to stand under the numbers on a phone. */
const SHORT: Record<string, string> = { 'Rate controls': 'Rate', 'Extra checks': 'Checks', 'Other checks': 'Checks', 'Decide what to do': 'Decide', 'Spot check': 'Spot check' };

export function Rail({ c, ev, go, view, st, step, places, mine, lod, ai, find, saved }: P) {
  const to = nextStep(c, ev).view, all = tools(c), hang = c.status === 'final' ? st[st.length - 1] : st.find(s => s.sections.some(x => x.view === to)) ?? (all.some(t => t.view === to) ? st.find(s => s.id === 'checks') : undefined) ?? st.find(s => s.status !== 'done') ?? st[st.length - 1];
  const under = (s: Step) => { const own = s.id === 'controls' ? [] : s.sections.filter(x => x.label && x.view !== 'checks' || x.label === 'Other checks'); return s.id === 'checks' && !own.length ? all.filter(t => t.fits || t.view === view) : own; };
  return <aside className="rail" aria-label="Assessment">
    <a className="brand" href="#/" title="All assessments"><LodName size={34} /><Version /></a>
    <OwnPlate />
    <a className="all" href="#/">← All assessments</a>
    <Name c={c} go={go} />
    <div className="quick">{ai && <button aria-current={view === 'ai' ? 'page' : undefined} onClick={ai}><Spark />AI help</button>}<button title="Find a page or a control (Ctrl+K)" onClick={find}><Lens />Find</button></div>
    <nav aria-label="Steps">
      <button className="ov" aria-current={view === 'overview' ? 'page' : undefined} onClick={() => go('overview')}>Overview</button>
      <ol className="line">{st.map(s => <li key={s.id} className={`${s.status}${s.n <= hang.n ? ' to' : ''}`}>
        <button className="stop" aria-current={step?.id === s.id ? 'step' : undefined} onClick={() => go(s.sections[0].view)}><i aria-hidden="true">{s === hang ? <Plumb /> : s.status === 'done' ? '✓' : s.n}</i><span><b>{s.label}</b><small>{s === hang && c.status !== 'final' && <span className="sr">Next. </span>}{s.detail}</small></span></button>
        {step?.id === s.id && under(s).length > 0 && <div className="under">{under(s).map(x => <button key={x.view} aria-current={view === x.view ? 'page' : undefined} onClick={() => go(x.view)}>{x.label}</button>)}</div>}</li>)}</ol>
    </nav>
    <nav className="places" aria-label="Files and documents">{places.map(x => <button key={x.label} aria-current={x.view === view ? 'page' : undefined} onClick={x.act}>{x.label}</button>)}</nav>
    <div className="rail-foot"><Menu label="More"><Group name="This assessment" list={mine} /><Group name="Lod" list={lod} /></Menu><span className="saved">{saved}</span></div>
  </aside>;
}

export function TopBar({ c, go, view, st, step, places, mine, lod, ai, find }: P) {
  return <><header className="top slim"><a className="brand" href="#/" title="All assessments"><LodName size={26} /><Version /></a><Name c={c} go={go} /><span className="grow" />{ai && <button className="aibtn" aria-current={view === 'ai' ? 'page' : undefined} onClick={ai}><Spark /><span>AI<em> help</em></span></button>}<Menu label="Menu"><div><button onClick={find}>Find</button><a href="#/">All assessments</a></div><Group name="Files" list={places} /><Group name="This assessment" list={mine} /><Group name="Lod" list={lod} /></Menu></header>
    <nav className="steps" aria-label="Steps"><button className="ov" aria-current={view === 'overview' ? 'step' : undefined} onClick={() => go('overview')}><svg className="home" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 9l7-6 7 6v8h-5v-5H8v5H3z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>Overview</button>
      {st.map(s => <button key={s.id} className={s.status} aria-current={step?.id === s.id ? 'step' : undefined} onClick={() => go(s.sections[0].view)}><i aria-hidden="true">{s.status === 'done' ? '✓' : s.n}</i><span aria-hidden="true"><b>{s.label}</b><b className="tiny">{SHORT[s.label] ?? s.label}</b></span><em className="sr">{s.label}: {s.detail}</em></button>)}</nav>
    {step && step.id !== 'controls' && step.sections.length > 1 && <nav className="tabs sections" aria-label={step.label}>{step.sections.map(x => <button key={x.view} aria-current={view === x.view ? 'page' : undefined} onClick={() => go(x.view)}>{x.label}</button>)}</nav>}</>;
}
