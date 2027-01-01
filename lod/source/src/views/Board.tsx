// All controls on one page: a board with every control by name and rating, or a table to compare them.
import { useEffect, useState } from 'react';
import { openAi, type ViewProps } from '../App';
import { CONCLUSION_LABEL, type CtrlState } from '../engine/assess';
import { areasOf, deepState, LEVELS, type DeepArea } from '../engine/deep';
import { DOMAIN } from '../engine/library';
import { boardGroup, isKey, live, needsWork, type Group } from '../engine/board';
import type { Case } from '../engine/types';
import { MoveOn } from './MoveOn';
import { PRACTICE } from '../engine/org';
import { Btn, Empty, Pill, Seg } from '../ui/kit';
import { toneOf } from './Overview';

/** What the user last looked at, so that coming back from a control leads to the same place. */
const kept: { owner: string; view: string; group: Group | 'work' | ''; key: boolean; sort: string; from: string; /** Names hidden, and the topics that differ from that. */ fold: boolean; flip: string[] } = { owner: '', view: 'board', group: '', key: false, sort: 'topic', from: '', fold: matchMedia('(max-width: 620px)').matches, flip: [] };

const GROUPS: { id: Group; label: string; cls: string }[] = [
  { id: 'weak', label: 'Weak, 1 or 2', cls: 'weak' }, { id: 'fair', label: 'Fair, 3', cls: 'fair' }, { id: 'good', label: 'Good, 4 or 5', cls: 'good' },
  { id: 'none', label: 'No evidence', cls: 'none' }, { id: 'todo', label: 'To do', cls: 'todo' }, { id: 'na', label: 'Does not apply', cls: 'na' }];
const words = (s: CtrlState) => s.status === 'rated' ? `rated ${s.effective}${s.short ? ', below the level needed' : ''}` : s.status === 'notprovided' ? 'nothing provided' : s.status === 'scope' ? 'not tested' : s.status === 'na' ? 'does not apply' : s.status === 'out' ? 'not part of this assessment' : 'to do';
const Chip = ({ s }: { s: CtrlState }) => <span className={'rate ' + (s.status === 'rated' ? `r${s.effective}` : boardGroup(s) === 'none' ? 'none' : 'r0')} aria-hidden="true">{s.status === 'rated' ? s.effective : boardGroup(s) === 'none' ? '?' : s.status === 'na' || s.status === 'out' ? '×' : ''}</span>;
const Mark = ({ s }: { s: CtrlState }) => !isKey(s) ? null : <span className="gkey" title={s.ctrl.tier === 'floor' ? 'Floor control: must hold on its own' : 'Critical control: a failure decides the topic'}><span aria-hidden="true">{s.ctrl.tier === 'floor' ? '★' : '◆'}</span><span className="sr">{s.ctrl.tier} control</span></span>;
const Trend = ({ now, was }: { now: number | null; was: number | null | undefined }) => !now || !was || now === was ? null : <span className={'small nowrap ' + (now > was ? 'up' : 'down')} title={`Last time ${was}`}><span aria-hidden="true">{now > was ? '▲' : '▼'}</span><span className="sr">{now > was ? 'better' : 'worse'} than last time, {was}</span></span>;
const PROOF: Record<string, string> = { verified: 'Read and tested', partly: 'Partly seen', asserted: 'Only told' };

export const SubRow = ({ a, c, go, note }: Pick<ViewProps, 'c' | 'go'> & { a: DeepArea; note?: string }) => { const s = deepState(c, a);
  return <button className="sub" onClick={() => go('deep', a.id)}><span><b>{a.title}</b>{(note || s.answered > 0) && <small>{note ?? `${s.answered} of ${s.total} questions answered`}</small>}</span><span className="row">{s.weak > 0 && <Pill tone="warn">{s.weak} weak</Pill>}{s.level && <span className="small soft nowrap" title={LEVELS[s.level - 1]}>Level {s.level}</span>}</span></button>; };

export function Board({ c, ev, go, up }: ViewProps) {
  if (kept.owner !== c.id) Object.assign(kept, { owner: c.id, view: 'board', group: '', key: false, sort: 'topic', from: '', flip: [] });
  const [k, setK] = useState({ ...kept }), [q, setQ] = useState('');
  const put = (p: Partial<typeof kept>) => { Object.assign(kept, p); setK({ ...kept }); };
  useEffect(() => { const id = kept.from; kept.from = ''; if (!id) return; const t = requestAnimationFrame(() => { const e = document.getElementById(`ctl-${id}`); e?.scrollIntoView({ block: 'center' }); e?.focus({ preventScroll: true }); }); return () => cancelAnimationFrame(t); }, []);
  if (!c.engagement.type) return <><h1>Rate controls</h1><Empty title="Choose the type of assessment first"><p>It decides which controls you will be asked about.</p><Btn kind="primary" onClick={() => go('engagement')}>Choose the type</Btn></Empty></>;

  const base = ev.states.filter(live), pool = k.key ? base.filter(isKey) : base, n = (g: Group) => pool.filter(s => boardGroup(s) === g).length, work = pool.filter(needsWork).length;
  const scope = base.filter(s => s.inScope), todo = scope.filter(s => s.status === 'unaddressed'), keyTodo = todo.filter(isKey), start = keyTodo[0] ?? todo[0];
  const find = q.trim().toLowerCase(), group = k.group && (k.group === 'work' ? work : n(k.group)) ? k.group : '';
  const hits = find ? ev.states.filter(s => `${s.ctrl.id} ${s.ctrl.title} ${s.ctrl.question}`.toLowerCase().includes(find)) : pool.filter(s => !group || (group === 'work' ? needsWork(s) : boardGroup(s) === group));
  const subs = find.length < 3 ? [] : areasOf(c).filter(a => [a.title, ...a.qs.flatMap(x => [x.q, ...x.points.map(y => y.q)])].join(' ').toLowerCase().includes(find));
  const open = (s: CtrlState) => { kept.from = s.ctrl.id; go('controls', s.ctrl.id, k.key && !find && isKey(s) ? 'key' : undefined); };
  const topics = ev.domains.map(d => ({ d, list: hits.filter(s => s.ctrl.domain === d.code) })).filter(t => t.list.length);
  const narrow = !!find || !!group, folded = (code: string) => !narrow && k.fold !== k.flip.includes(code);
  // The usual words hold while every control needs level 3 and none is replaced by something else.
  const usual = base.every(s => s.need === 3 && !(s.status === 'rated' && !s.short && (s.effective as number) < 3)), name = (g: typeof GROUPS[number]) => usual ? g.label : ({ weak: 'Below the level needed', fair: 'Enough here', good: 'Good, 4 or 5' } as Record<string, string>)[g.id] ?? g.label;
  const props = { c, open, topics, go };
  return <>
    <div className="spread boardtop"><div><h1>Rate controls</h1><p className="lead">{todo.length ? `${scope.length - todo.length} of ${scope.length} controls answered.${keyTodo.length ? ` ${keyTodo.length} key controls left. Take those first: one that fails decides its whole topic.` : ' The key controls are done.'}` : `All ${scope.length} controls are answered.`}</p></div>
      {start ? <Btn kind="primary" onClick={() => { kept.from = start.ctrl.id; go('controls', start.ctrl.id, keyTodo.length ? 'key' : undefined); }}>Rate the next one →</Btn> : scope.length > 0 && <Btn kind="primary" onClick={() => go('analysis')}>Open the analysis →</Btn>}</div>
    <MoveOn c={c} up={up} />
    <section className="panel dist" aria-label="How the controls are spread">
      <div className="distbar" aria-hidden="true">{GROUPS.map(g => n(g.id) > 0 && <i key={g.id} className={g.cls} style={{ flexGrow: n(g.id) }} />)}</div>
      <div className="sift" role="group" aria-label="Show">
        <button aria-pressed={!group && !find} onClick={() => { put({ group: '' }); setQ(''); }}><b>{pool.length}</b>All</button>
        {GROUPS.map(g => n(g.id) > 0 && <button key={g.id} aria-pressed={group === g.id && !find} onClick={() => { put({ group: group === g.id ? '' : g.id }); setQ(''); }}><b>{n(g.id)}</b><span><i className={g.cls} aria-hidden="true" />{name(g)}</span></button>)}
        {work > 0 && <button aria-pressed={group === 'work' && !find} onClick={() => { put({ group: group === 'work' ? '' : 'work' }); setQ(''); }}><b>{work}</b>Unfinished</button>}
      </div>
    </section>
    <div className="row toolbar"><div className="row"><Seg aria="View" value={k.view} allowClear={false} onChange={v => put({ view: String(v) })} options={[{ value: 'board', label: 'Board' }, { value: 'table', label: 'Table' }]} />{k.view === 'board' && !narrow && <Btn onClick={() => put({ fold: !k.fold, flip: [] })}>{k.fold ? 'Show all names' : 'Hide names'}</Btn>}
      <label className="row keyonly"><input type="checkbox" checked={k.key} onChange={e => { put({ key: e.target.checked }); setQ(''); }} />Key controls only (★ ◆)</label></div>
      <input type="search" placeholder="Search controls and questions" value={q} onChange={e => setQ(e.target.value)} aria-label="Search controls and questions" /></div>
    {subs.length > 0 && <><h2>Sub-topics with questions</h2><ul className="lines boxed subs">{subs.map(a => <li key={a.id}><SubRow a={a} c={c} go={go} note={DOMAIN[a.domain].name} /></li>)}</ul>{hits.length > 0 && <h2>Controls</h2>}</>}
    {!hits.length ? !subs.length && <Empty title={find ? 'Nothing matches your search' : 'No controls to show'} /> : k.view === 'table' ? <Table {...props} all={hits} sort={k.sort} setSort={x => put({ sort: x })} /> : <div className="board">{topics.map(({ d, list }) => <Card key={d.code} {...props} d={d} list={list} folded={folded(d.code)} turn={narrow ? undefined : () => put({ flip: k.flip.includes(d.code) ? k.flip.filter(x => x !== d.code) : [...k.flip, d.code] })} />)}</div>}
    {c.org?.practice && <p className="small gap"><b>{PRACTICE[c.org.practice].label} practice.</b> {PRACTICE[c.org.practice].text} <button className="link" onClick={() => go('org')}>Change</button></p>}
    <p className="small soft gap">★ floor control, must hold on its own. ◆ critical control, a failure decides the topic. ▲ ▼ better or worse than last time. A question mark means that you asked but got no evidence, or could not test it. With names hidden, key controls have a dark frame. Choose a topic to see its names.</p>
    <p className="small soft">Prefer pen and paper? <button className="link" onClick={() => go('paper')}>Print the questions, or upload a form you have filled in</button>. Have you interviewed staff? <button className="link" onClick={() => openAi(c.id, 'interviews')}>AI can draft answers from your notes</button>.</p>
  </>;
}

type Domain = ViewProps['ev']['domains'][number];
type Shared = { c: Case; open: (s: CtrlState) => void; go: ViewProps['go']; topics: { d: Domain; list: CtrlState[] }[] };
const Standing = ({ d }: { d: Domain }) => d.addressed < d.inScope ? <span className="small soft">{d.addressed} of {d.inScope} answered</span> : d.inScope ? <Pill tone={toneOf(d.conclusion)}>{CONCLUSION_LABEL[d.conclusion].split(' – ')[0]}</Pill> : null;
const linked = (c: Case, id: string) => c.findings.filter(f => f.controls.includes(id));

function Card({ c, open, go, d, list, folded, turn }: Shared & { d: Domain; list: CtrlState[]; folded: boolean; turn?: () => void }) {
  const subs = areasOf(c).filter(a => a.domain === d.code).length;
  return <section className="bgroup"><header><h2>{turn ? <button aria-expanded={!folded} onClick={turn}>{DOMAIN[d.code].name}<span className="chev" aria-hidden="true">›</span></button> : DOMAIN[d.code].name}</h2><Standing d={d} /></header>
    {folded ? <div className="minis" role="img" aria-label={list.map(s => `${s.ctrl.title}: ${words(s)}`).join('. ')} onClick={turn}>{list.map(s => <span key={s.ctrl.id} title={s.ctrl.title} className={isKey(s) ? 'k' : ''}><Chip s={s} /></span>)}</div> : <ul>{list.map(s => <li key={s.ctrl.id}><button id={`ctl-${s.ctrl.id}`} className="bctl" onClick={() => open(s)}><Chip s={s} /><span className="t">{s.ctrl.title}<span className="sr">, {words(s)}</span></span>
      <span className="e">{s.issues.length > 0 && <span className="bang" title="Unfinished"><span aria-hidden="true">!</span><span className="sr">unfinished</span></span>}<Trend now={s.effective} was={c.ratings[s.ctrl.id]?.previous} />{linked(c, s.ctrl.id).length > 0 && <span className="tag">{linked(c, s.ctrl.id)[0].id}</span>}<Mark s={s} /></span></button></li>)}</ul>}
    {!folded && subs > 0 && <button className="link" onClick={() => go('controls', d.code)}>Questions to ask ({subs} sub-topics)</button>}</section>;
}

function Table({ c, open, go, topics, all, sort, setSort }: Shared & { all: CtrlState[]; sort: string; setSort: (s: string) => void }) {
  const row = (s: CtrlState, topic: boolean) => { const r = c.ratings[s.ctrl.id], f = linked(c, s.ctrl.id), rated = s.status === 'rated';
    return <tr key={s.ctrl.id}><td className="n"><Chip s={s} /></td><td><button id={`ctl-${s.ctrl.id}`} className="link" onClick={() => open(s)}>{s.ctrl.title}</button> <Mark s={s} /><small>{s.ctrl.id}{topic && ` · ${DOMAIN[s.ctrl.domain].name}`}{s.issues.length > 0 && <b className="down"> · Unfinished</b>}</small></td>
      <td className="n">{rated ? r?.design ?? '–' : '–'}</td><td className="n">{!rated ? '–' : r?.oe === 'nt' ? <span title="Too new to test">new</span> : r?.oe ?? '–'}</td><td>{rated ? PROOF[s.evidenceUsed] ?? '–' : <span className="soft">{words(s).replace(/^./, x => x.toUpperCase())}</span>}</td>
      <td className="n nowrap">{r?.previous ?? '–'} <Trend now={s.effective} was={r?.previous} /></td><td>{f.length ? f.map(x => <button key={x.id} className="link nowrap" title={x.title} onClick={() => go('findings', x.id)}>{x.id} </button>) : <span className="soft">–</span>}</td></tr>; };
  const rank = (s: CtrlState) => s.status === 'rated' ? (s.effective as number) : ({ none: 0, todo: 6 } as Record<string, number>)[boardGroup(s)] ?? 7;
  return <>
    <div className="row sortby"><span className="small">Order</span><Seg aria="Order" value={sort} allowClear={false} onChange={v => setSort(String(v))} options={[{ value: 'topic', label: 'By topic' }, { value: 'weak', label: 'Weakest first' }]} /></div>
    <div className="tablewrap ctable"><table><thead><tr><th className="n">Counts as</th><th>Control</th><th className="n">On paper</th><th className="n">In practice</th><th>Proof</th><th className="n">Last time</th><th>Finding</th></tr></thead>
      {sort === 'weak' ? <tbody>{[...all].sort((a, b) => rank(a) - rank(b) || Number(isKey(b)) - Number(isKey(a))).map(s => row(s, true))}</tbody>
        : topics.map(({ d, list }) => <tbody key={d.code}><tr className="g"><th colSpan={7} scope="rowgroup"><span className="spread"><button className="link" onClick={() => go('controls', d.code)}>{DOMAIN[d.code].name}</button><Standing d={d} /></span></th></tr>{list.map(s => row(s, false))}</tbody>)}</table></div></>;
}
