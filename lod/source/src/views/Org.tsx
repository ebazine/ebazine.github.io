import type { ViewProps } from '../App';
import { CAP_ANSWERS, CAP_RESULT, CAPACITY, capacity, capHint, needsWhy, orgFacts, orgIn, orgMissing, orgText, orgUsed, POSTS, PRACTICE, suggestPractice, type CapId } from '../engine/org';
import type { Practice } from '../engine/types';
import { contextNeeded } from '../engine/assess';
import { ownUsed } from '../engine/own';
import { Area, Choice, EditBtn, Empty, Field, nextId, Note, Num, Panel, Pill, Scroll, Seg } from '../ui/kit';
import { blankAction, blankFinding } from './conclude';

const VALUES = Object.entries(CAP_ANSWERS).map(([value, label]) => ({ value: value as keyof typeof CAP_ANSWERS, label }));

/** Who the partner is made of, what it can manage, and the level of practice that is fair to ask of it. */
export function Org({ c, ev, up, go }: ViewProps) {
  if (!orgUsed(c)) return <><h1>Organisation and capacity</h1><Empty title="Not used here">A spot check looks at payments, not at the organisation.</Empty></>;
  const f = orgFacts(c), k = capacity(c), sug = suggestPractice(c), o = c.org, cap = o?.cap ?? {}, need = contextNeeded(c), must = need && c.status !== 'final', miss = orgMissing(c), why = needsWhy(c);
  const post = (id: string, key: 'posts' | 'filled') => (v: number | null) => up(x => { const y = orgIn(x), now = { ...(y.posts[id] ?? { posts: null, filled: null }), [key]: v === null ? null : Math.max(0, Math.round(v)) }; if (now.posts === null && now.filled === null) delete y.posts[id]; else y.posts[id] = now; });
  const setCap = (id: CapId, p: { v?: '' | 'yes' | 'part' | 'no'; note?: string }) => up(x => { const y = orgIn(x); y.cap[id] = { ...(y.cap[id] ?? { v: '', note: '' }), ...p }; });
  const titleOf = (label: string) => `Limited capacity: ${label.toLowerCase()}`;
  const raise = (q: (typeof CAPACITY)[number]) => { const id = nextId('F-', c.findings.map(x => x.id)), a = nextId('A-', c.actions.map(x => x.id)), said = CAP_ANSWERS[cap[q.id].v as 'part' | 'no'];
    up(x => { x.findings.push(blankFinding(id, { title: titleOf(q.label), controls: [q.id === 'split' ? 'F.03' : q.id === 'cover' ? 'O.08' : 'F.16'], condition: [`${said}: ${q.label.toLowerCase()}.`, cap[q.id].note.trim()].filter(Boolean).join(' ') })); x.actions.push({ ...blankAction(id, a), text: q.help }); }, `Finding ${id} raised from the capacity assessment`); go('findings', id); };
  const needs = ev.states.filter(s => s.inScope), at = (n: number) => needs.filter(s => s.need === n).length;
  return <>
    <h1>Organisation and capacity</h1>
    <p className="lead">Who works there, what the partner can manage today, and the level of practice that is fair to ask of it.{!need && ' Optional for this type of assessment.'}</p>
    {ownUsed(c) && !f.rows.length && c.status !== 'final' && <div className="notice info">The partner can tell you this. <button className="link" onClick={() => go('own')}>Send a self-assessment form</button></div>}
    <Panel title="Posts and vacancies">
      <p className="soft">Count every post in the organisation, also those that are vacant. Leave a line empty if you do not know.</p>
      <Scroll label="Posts and vacancies"><table className="posts"><thead><tr><th>Function</th><th className="n">Posts</th><th className="n">In post</th><th className="n">Vacant</th></tr></thead>
        <tbody>{POSTS.map(p => { const x = o?.posts[p.id], r = f.rows.find(y => y.id === p.id), wrong = f.wrong.includes(p.name), ask = must && (p.id === 'lead' || p.id === 'finance') && (typeof x?.posts !== 'number' || typeof x.filled !== 'number');
          return <tr key={p.id}><th scope="row">{p.name}<small>{p.about}</small>{wrong && <small role="alert" className="needs">More people than posts</small>}{ask && !wrong && <small className="needs">Needs an answer</small>}</th>
            <td className="n"><Num aria={`${p.name}: posts`} value={x?.posts} onChange={post(p.id, 'posts')} /></td><td className="n"><Num aria={`${p.name}: people in post`} value={x?.filled} onChange={post(p.id, 'filled')} /></td><td className="n">{r?.vacant ? <b>{r.vacant}</b> : r?.vacant === 0 ? '0' : '–'}</td></tr>; })}</tbody>
        {f.rows.length > 0 && <tfoot><tr><th scope="row">All</th><td className="n">{f.posts}</td><td className="n">{f.filled}</td><td className="n">{f.vacant}</td></tr></tfoot>}</table></Scroll>
      {(f.vacant > 0 || o?.vacant) && <div className="gap"><Field label="Which posts are vacant?" hint="Since when, and who does the work now. Write functions, not names."><Area rows={3} value={o?.vacant ?? ''} onChange={v => up(x => { orgIn(x).vacant = v; })} /></Field></div>}
    </Panel>
    <Panel title="Administrative capacity" right={k.result && <Pill tone={CAP_RESULT[k.result].tone}>{CAP_RESULT[k.result].label}</Pill>}>
      <p className="soft">Judge the capacity against this grant, not against a perfect organisation.</p>
      {CAPACITY.map(q => { const a = cap[q.id], said = o?.said?.[q.id], hint = capHint(c, q.id), weak = a?.v === 'no' || a?.v === 'part', has = c.findings.find(x => x.title === titleOf(q.label));
        return <div key={q.id} className="capq"><div className="qrow"><span><b>{q.q}</b>{hint && <small>{hint}</small>}{said && <small>The partner says: {CAP_ANSWERS[said].toLowerCase()}.</small>}</span><Seg aria={q.q} value={a?.v ?? ''} options={VALUES} onChange={v => setCap(q.id, { v: v ?? '' })} /></div>
          {weak && <div className="caphelp"><b>What can help:</b> {q.help} {has ? <button className="link" onClick={() => go('findings', has.id)}>See finding {has.id}</button> : <EditBtn small onClick={() => raise(q)}>Make it a finding</EditBtn>}</div>}
          <Note aria={q.label} value={a?.note ?? ''} onChange={v => setCap(q.id, { note: v })} placeholder="What do you base it on?" /></div>; })}
      {k.result && <p className="gap"><b>{CAP_RESULT[k.result].label}.</b> {CAP_RESULT[k.result].text}</p>}
    </Panel>
    <Panel title="Level of practice that fits">
      <p className="soft">It decides what a control needs to be good enough. Too little capacity for the grant never lowers the level. It calls for support, smaller steps or conditions.</p>
      <Choice aria="Level of practice" value={o?.practice ?? ''} onChange={v => up(x => { orgIn(x).practice = (v ?? '') as Practice | ''; }, `Level of practice set to ${v ? PRACTICE[v as Practice].label : 'none'}`)} options={(Object.keys(PRACTICE) as Practice[]).map(id => ({ value: id, ...PRACTICE[id], mark: sug.level === id }))} />
      <p className="small soft gap" role="status">{sug.level ? <>{PRACTICE[sug.level].label} fits your figures: {sug.reasons.join(', ')}.</> : sug.reasons.length ? <>To suggest a level, Lod needs {sug.reasons.join(' and ')}.</> : <>Lod cannot compare amounts in this currency. Choose the level yourself.</>}</p>
      {(why || o?.why) && <Field label="Why a lower level than the figures suggest?" hint="Shown in your report"><Area rows={2} value={o?.why ?? ''} bad={why && !o?.why.trim()} onChange={v => up(x => { orgIn(x).why = v; })} /></Field>}
      {needs.length > 0 && <p className="small">In this assessment, {[2, 3, 4].filter(at).map((l, i) => `${at(l)} ${i ? '' : 'controls '}need level ${l}`).join(', ')}.</p>}
    </Panel>
    {must && miss.length > 0 && o && <p className="small soft">Still missing: {miss.join(', ')}.</p>}
  </>;
}

/** The same overview for the report on screen. */
export function OrgReport({ c }: Pick<ViewProps, 'c'>) {
  const f = orgFacts(c), k = capacity(c), o = c.org!;
  return <>
    {f.rows.length > 0 && <><p>{orgText(c)}</p><table><thead><tr><th>Function</th><th>Posts</th><th>In post</th><th>Vacant</th></tr></thead><tbody>{f.rows.map(r => <tr key={r.id}><td>{r.name}</td><td>{r.posts}</td><td>{r.filled ?? '–'}</td><td>{r.vacant ?? '–'}</td></tr>)}</tbody></table></>}
    {o.vacant.trim() && <p><b>Vacant posts:</b> {o.vacant}</p>}
    {k.answered > 0 && <><h3>Administrative capacity{k.result ? `: ${CAP_RESULT[k.result].label.toLowerCase()}` : ''}</h3><table><thead><tr><th>Area</th><th>Assessment</th><th>Basis</th><th>What can help</th></tr></thead><tbody>{CAPACITY.filter(q => o.cap[q.id]?.v).map(q => { const a = o.cap[q.id]; return <tr key={q.id}><td>{q.label}</td><td>{CAP_ANSWERS[a.v as 'yes']}</td><td>{a.note || '–'}</td><td>{a.v === 'yes' ? '–' : q.help}</td></tr>; })}</tbody></table></>}
    {o.practice && <p><b>Level of practice: {PRACTICE[o.practice].label.toLowerCase()}.</b> {PRACTICE[o.practice].text}{o.why.trim() && ` Why this level: ${o.why}`}</p>}
  </>;
}
