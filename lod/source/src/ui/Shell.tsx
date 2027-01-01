// The frame around an assessment: a rail on wide screens, and a bar with a menu on small ones.
import type { ViewProps } from '../App';
import { nextStep, tools, type Step } from '../engine/steps';
import { engType } from '../engine/defaults';
import { LodName, OwnPlate, Plumb } from './Logo';
import { Menu } from './kit';

export interface Entry { label: string; act: () => void; view?: string }
type P = Pick<ViewProps, 'c' | 'ev' | 'go'> & { view: string; st: Step[]; step?: Step; places: Entry[]; more: Entry[]; saved: string };
const kind = (c: ViewProps['c']) => `${engType(c.engagement.type)?.label ?? 'Type not chosen'}${c.demo ? ' · demo' : ''}`;
const Name = ({ c, go }: Pick<P, 'c' | 'go'>) => <button className="who" onClick={() => go('overview')}><strong>{c.partner.name || 'Unnamed partner'}</strong><span>{kind(c)}</span></button>;
const More = ({ list }: { list: Entry[] }) => <>{list.map(x => <button key={x.label} onClick={x.act}>{x.label}</button>)}<a href="guide.html">Guide</a></>;

export function Rail({ c, ev, go, view, st, step, places, more, saved }: P) {
  const to = nextStep(c, ev).view, all = tools(c), hang = c.status === 'final' ? st[st.length - 1] : st.find(s => s.sections.some(x => x.view === to)) ?? (all.some(t => t.view === to) ? st.find(s => s.id === 'checks') : undefined) ?? st.find(s => s.status !== 'done') ?? st[st.length - 1];
  const under = (s: Step) => { const own = s.id === 'controls' ? [] : s.sections.filter(x => x.label && x.view !== 'checks' || x.label === 'Other checks'); return s.id === 'checks' && !own.length ? all.filter(t => t.fits || t.view === view) : own; };
  return <aside className="rail" aria-label="Assessment">
    <a className="brand" href="#/" title="All assessments"><LodName size={34} /></a>
    <OwnPlate />
    <Name c={c} go={go} />
    <nav aria-label="Steps">
      <button className="ov" aria-current={view === 'overview' ? 'page' : undefined} onClick={() => go('overview')}>Overview</button>
      <ol className="line">{st.map(s => <li key={s.id} className={`${s.status}${s.n <= hang.n ? ' to' : ''}`}>
        <button className="stop" aria-current={step?.id === s.id ? 'step' : undefined} onClick={() => go(s.sections[0].view)}><i aria-hidden="true">{s === hang ? <Plumb /> : s.status === 'done' ? '✓' : s.n}</i><span><b>{s.label}</b><small>{s === hang && c.status !== 'final' && <span className="sr">Next. </span>}{s.detail}</small></span></button>
        {step?.id === s.id && under(s).length > 0 && <div className="under">{under(s).map(x => <button key={x.view} aria-current={view === x.view ? 'page' : undefined} onClick={() => go(x.view)}>{x.label}</button>)}</div>}</li>)}</ol>
    </nav>
    <nav className="places" aria-label="Files and documents">{places.map(x => <button key={x.label} aria-current={x.view === view ? 'page' : undefined} onClick={x.act}>{x.label}</button>)}</nav>
    <div className="rail-foot"><Menu label="More"><More list={more} /></Menu><span className="saved">{saved}</span></div>
  </aside>;
}

export function TopBar({ c, go, view, st, step, places, more }: P) {
  return <><header className="top slim"><a className="brand" href="#/" title="All assessments"><LodName size={26} /></a><Name c={c} go={go} /><span className="grow" /><Menu label="Menu">{places.map(x => <button key={x.label} onClick={x.act}>{x.label}</button>)}<hr /><More list={more} /></Menu></header>
    <nav className="steps" aria-label="Steps"><button className="ov" aria-current={view === 'overview' ? 'step' : undefined} onClick={() => go('overview')}>Overview</button>
      {st.map(s => <button key={s.id} className={s.status} aria-current={step?.id === s.id ? 'step' : undefined} onClick={() => go(s.sections[0].view)}><i aria-hidden="true">{s.status === 'done' ? '✓' : s.n}</i><span aria-hidden="true"><b>{s.label}</b></span><em className="sr">{s.label}: {s.detail}</em></button>)}</nav>
    {step && step.id !== 'controls' && step.sections.length > 1 && <nav className="tabs sections" aria-label={step.label}>{step.sections.map(x => <button key={x.view} aria-current={view === x.view ? 'page' : undefined} onClick={() => go(x.view)}>{x.label}</button>)}</nav>}</>;
}
