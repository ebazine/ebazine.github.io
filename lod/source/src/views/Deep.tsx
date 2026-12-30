import { useState } from 'react';
import type { ViewProps } from '../App';
import { DEEP, DEEP_AREA, deepAdvice, deepInScope, deepOf, deepState, LEVELS, VERDICTS, weakPoints, type DeepArea } from '../engine/deep';
import { emptyRating } from '../engine/assess';
import { CONTROL, DOMAIN, DOMAINS } from '../engine/library';
import { Area, Btn, EditBtn, Empty, Meter, More, nextId, Pill, Rate, Seg } from '../ui/kit';

const asked = DEEP.reduce((n, a) => n + a.qs.length, 0);
const list = (s: string) => <ul>{s.split(/;\s*/).filter(Boolean).map((x, i) => <li key={i}>{x.replace(/^./, y => y.toUpperCase())}</li>)}</ul>;

export function Deep(p: ViewProps) {
  if (p.sub && DEEP_AREA[p.sub]) return <Sheet key={p.sub} {...p} a={DEEP_AREA[p.sub]} />;
  return p.sub && DOMAIN[p.sub] ? <Topic key={p.sub} {...p} code={p.sub} /> : <Home {...p} />;
}

function Row({ a, c, go, note }: Pick<ViewProps, 'c' | 'go'> & { a: DeepArea; note?: string }) {
  const s = deepState(c, a);
  return <li><button onClick={() => go('deep', a.id)}><span>{a.title}<small>{note ?? `${s.answered ? `${s.answered} of ` : ''}${s.total} questions`}</small></span><span className="row">{s.weak > 0 && <Pill tone="warn">{s.weak} weak</Pill>}{s.level ? <Rate v={s.level} /> : s.started && <span className="small soft">Started</span>}</span></button></li>;
}

function Home({ c, ev, go }: ViewProps) {
  const [q, setQ] = useState(''), find = q.trim().toLowerCase(), advice = deepAdvice(c, ev);
  const hits = find.length < 3 ? [] : DEEP.flatMap(a => { const x = a.qs.filter(y => `${y.q} ${y.look}`.toLowerCase().includes(find)); return x.length || a.title.toLowerCase().includes(find) ? [{ a, x }] : []; });
  return <>
    <h1>Dig deeper</h1>
    <p className="lead">{asked.toLocaleString('en-GB')} questions in {DEEP.length} areas, for when you want to know how things really work. Each area also describes what to expect of an organisation at five levels of maturity.</p>
    <p className="soft">Optional. Pick the areas that matter for this partner: going through all of them takes weeks. Nothing here changes a rating by itself, but it gives you the facts to rate with.</p>
    <div className="row toolbar"><input type="search" style={{ flex: '1 1 320px', maxWidth: 560 }} placeholder="Search all questions, such as advertisement or fuel" value={q} onChange={e => setQ(e.target.value)} aria-label="Search all questions" /></div>
    {find.length >= 3 ? !hits.length ? <Empty title="Nothing matches your search" /> : <ul className="lines boxed">{hits.slice(0, 60).map(({ a, x }) => <Row key={a.id} a={a} c={c} go={go} note={[DOMAIN[a.domain].name, ...x.slice(0, 2).map(y => y.q)].join(' · ')} />)}</ul> : <>
      {advice.length > 0 && <><h2>Worth a closer look</h2><ul className="lines boxed">{advice.map(x => <Row key={x.area.id} a={x.area} c={c} go={go} note={`${DOMAIN[x.area.domain].name} · ${x.why}`} />)}</ul></>}
      <h2>All topics</h2>
      <div className="topics">{DOMAINS.map(d => { const own = DEEP.filter(a => a.domain === d.code), st = own.map(a => deepState(c, a)), done = st.reduce((n, s) => n + s.answered, 0), all = st.reduce((n, s) => n + s.total, 0), fits = own.some(a => deepInScope(ev, a));
        return <button key={d.code} className="topic" onClick={() => go('deep', d.code)}><b>{d.name}</b><span className="small soft">{own.length} areas, {done ? `${done} of ` : ''}{all} questions</span>{done > 0 && <Meter value={done / all} />}{!fits && c.engagement.type && <span className="small soft">Less relevant here</span>}</button>; })}</div></>}
  </>;
}

function Topic({ c, ev, go, code }: ViewProps & { code: string }) {
  const own = DEEP.filter(a => a.domain === code), fits = own.filter(a => !c.engagement.type || deepInScope(ev, a)), rest = own.filter(a => !fits.includes(a));
  return <>
    <div className="crumb"><button className="link" onClick={() => go('deep')}>← All topics</button></div>
    <h1>{DOMAIN[code].name}</h1>
    <p className="lead">Choose an area. Each takes 20 to 40 minutes with the right person.</p>
    {fits.length > 0 && <ul className="lines boxed">{fits.map(a => <Row key={a.id} a={a} c={c} go={go} />)}</ul>}
    {rest.length > 0 && <More label={`Less relevant here (${rest.length})`} open={!fits.length}><ul className="lines boxed">{rest.map(a => <Row key={a.id} a={a} c={c} go={go} />)}</ul></More>}
    <p className="gap"><Btn onClick={() => go('controls', code)}>Rate the controls in this topic</Btn></p>
  </>;
}

function Sheet({ c, ev, up, go, a }: ViewProps & { a: DeepArea }) {
  const s = deepState(c, a), d = c.deep?.[a.id], locked = c.status === 'final', own = DEEP.filter(x => x.domain === a.domain), at = own.indexOf(a), points = weakPoints(c, a);
  const answer = (key: string, p: { v?: '' | 'good' | 'part' | 'weak' | 'na'; note?: string }) => up(x => { const r = deepOf(x, a.id); r.a[key] = { ...(r.a[key] ?? { v: '', note: '' }), ...p }; });
  const setLevel = (n: number | null) => up(x => { deepOf(x, a.id).level = n; });
  const text = `${a.title}${s.level ? ` (level ${s.level}, ${LEVELS[s.level - 1].toLowerCase()})` : ''}:\n${points.map(x => `- ${x}`).join('\n')}`;
  const finding = c.findings.find(f => f.title === `${a.title}: weak points`);
  const raise = () => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [...a.controls], title: `${a.title}: weak points`, criteria: a.levels[2], condition: points.join('\n'), cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); }, `Finding ${id} raised from ${a.title}`); go('findings', id); };
  const next = own[at + 1];
  return <>
    <div className="crumb"><button className="link" onClick={() => go('deep', a.domain)}>← {DOMAIN[a.domain].name}</button><span className="soft">{at + 1} of {own.length}</span></div>
    <div className="one">
      <article>
        <h1>{a.title}</h1>
        <p className="lead">{a.why}</p>
        <section className="part"><h2>What to expect</h2>
          <p className="soft small">Read this first. Mark the level that fits when you have asked your questions.</p>
          <div className="mature" role="group" aria-label="Level of maturity">{a.levels.map((l, i) => { const n = i + 1; return <button key={n} type="button" aria-pressed={s.level === n} disabled={locked} onClick={() => setLevel(s.level === n ? null : n)}><Rate v={n} /><span><b>{LEVELS[i]}</b>{l}</span></button>; })}</div>
          {s.suggest !== null && <p className="small gap">Your answers so far point to level <b>{s.suggest}, {LEVELS[s.suggest - 1].toLowerCase()}</b>.{s.level !== null && Math.abs(s.level - s.suggest) > 1 && <> You marked {s.level}. Say why in the summary below.</>}</p>}
          {s.previous !== null && <p className="small soft">Last time: level {s.previous}.</p>}
          <div className="notice info gap"><b>In a small organisation:</b> {a.small}</div></section>
        <section className="part"><h2>Questions</h2>
          <p className="soft small">Ask openly and let them talk. Then ask to see it. The line under each question says what a good answer looks like.</p>
          <ol className="deepq">{a.qs.map(q => { const r = d?.a[q.key]; return <li key={q.key}><p><b>{q.q}</b></p><p className="small soft">Good answer: {q.look}</p>
            <Seg aria={q.q} value={r?.v ?? ''} onChange={v => answer(q.key, { v: v ?? '' })} options={VERDICTS} />
            <Area rows={1} aria={`Notes: ${q.q}`} placeholder="What they said and what you saw" value={r?.note ?? ''} onChange={v => answer(q.key, { note: v })} /></li>; })}</ol></section>
        <section className="part"><h2>Summary</h2>
          <Area aria="Summary" rows={3} placeholder="What stands out? What would take them to the next level?" value={s.note} onChange={v => up(x => { deepOf(x, a.id).note = v; })} />
          {s.level !== null && s.level < 5 && <p className="small gap"><b>The next step for them, {LEVELS[s.level].toLowerCase()}:</b> {a.levels[s.level]}</p>}</section>
        <section className="part"><h2>Use it in the ratings</h2>
          <p className="soft small">{points.length ? 'Add the weak points to “What you saw” on a control, or make them a finding.' : 'Answers marked weak or partly can be added to these controls.'}</p>
          <ul className="lines">{a.controls.map(id => { const st = ev.states.find(x => x.ctrl.id === id), has = !!c.ratings[id]?.observation.includes(text);
            return <li key={id} className="use"><button className="link" onClick={() => go('controls', id)}>{id} {CONTROL[id].title}</button><span className="row">{st?.effective ? <Rate v={st.effective} /> : null}{points.length > 0 && <EditBtn small disabled={has} onClick={() => up(x => { const r = x.ratings[id] ??= emptyRating(); r.observation = [r.observation.trim(), text].filter(Boolean).join('\n\n'); }, undefined, `Weak points added to ${id}`)}>{has ? 'Added' : 'Add weak points'}</EditBtn>}</span></li>; })}</ul>
          {finding ? <Btn onClick={() => go('findings', finding.id)}>See finding {finding.id}</Btn> : points.length > 0 && <EditBtn onClick={raise}>Make a finding</EditBtn>}</section>
        <div className="onward"><Btn kind="primary" onClick={() => next ? go('deep', next.id) : go('deep', a.domain)}>{next ? `Next: ${next.title} →` : 'Done with this topic'}</Btn></div>
      </article>
      <aside className="help">
        <h2>{s.answered} of {s.total} answered</h2><Meter value={s.answered / s.total} />
        <h3>Talk to</h3>{list(a.who)}
        <h3>Ask to see</h3>{list(a.see)}
        <h3>Warning signs</h3>{list(a.red)}
      </aside>
    </div>
  </>;
}
