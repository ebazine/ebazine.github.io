import { useEffect } from 'react';
import type { ViewProps } from '../App';
import { answerOf, areaOf, areasOf, deepOf, deepState, homeOf, LEVELS, VERDICTS, weakPoints, type DeepArea } from '../engine/deep';
import { emptyRating } from '../engine/assess';
import { CONTROL, DOMAIN } from '../engine/library';
import type { DeepAnswer } from '../engine/types';
import { AiLine } from './AiStart';
import { Area, Btn, EditBtn, Meter, nextId, Rate, Seg } from '../ui/kit';

const list = (s: string) => <ul>{s.split(/;\s*/).filter(Boolean).map((x, i) => <li key={i}>{x.replace(/^./, y => y.toUpperCase())}</li>)}</ul>;

/** One sub-topic. The topics and their sub-topics are listed under Rate controls. */
export function Deep(p: ViewProps) {
  const a = p.sub ? areaOf(p.c, p.sub) : undefined, { go, sub } = p;
  useEffect(() => { if (!a) go('controls', sub && DOMAIN[sub] ? sub : undefined); }, [a, go, sub]);
  return a ? <Sheet key={a.id} {...p} a={a} /> : <></>;
}

function Sheet({ c, ev, up, go, a }: ViewProps & { a: DeepArea }) {
  const s = deepState(c, a), locked = c.status === 'final', own = areasOf(c).filter(x => x.domain === a.domain), at = own.indexOf(a), points = weakPoints(c, a);
  const answer = (q: DeepArea['qs'][number], p: Partial<DeepAnswer>) => up(x => { const now = answerOf(x, a, q); deepOf(x, a.id).a[q.key] = { ...now, ...p }; });
  const setLevel = (n: number | null) => up(x => { deepOf(x, a.id).level = n; });
  const text = `${a.title}${s.level ? ` (level ${s.level}, ${LEVELS[s.level - 1].toLowerCase()})` : ''}:\n${points.map(x => `- ${x}`).join('\n')}`;
  const finding = c.findings.find(f => f.title === `${a.title}: weak points`);
  const raise = () => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [...a.controls], title: `${a.title}: weak points`, criteria: a.levels[2], condition: points.join('\n'), cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); }, `Finding ${id} raised from ${a.title}`); go('findings', id); };
  const next = own[at + 1], mine = a.controls.filter(id => homeOf(CONTROL[id], areasOf(c)) === a), other = a.controls.filter(id => !mine.includes(id));
  const row = (id: string) => { const st = ev.states.find(x => x.ctrl.id === id), has = !!c.ratings[id]?.observation.includes(text);
    return <li key={id} className="use"><button className="link" onClick={() => go('controls', id)}>{id} {CONTROL[id].title}</button><span className="row">{st?.effective ? <Rate v={st.effective} /> : !st?.inScope ? <span className="small soft">Not part of this assessment</span> : <span className="small soft">To do</span>}{points.length > 0 && <EditBtn small disabled={has} onClick={() => up(x => { const r = x.ratings[id] ??= emptyRating(); r.observation = [r.observation.trim(), text].filter(Boolean).join('\n\n'); }, undefined, `Weak points added to ${id}`)}>{has ? 'Added' : 'Add weak points'}</EditBtn>}</span></li>; };
  return <>
    <div className="crumb"><button className="link" onClick={() => go('controls', a.domain)}>← {DOMAIN[a.domain].name}</button><span className="soft">Sub-topic {at + 1} of {own.length}</span></div>
    <div className="one">
      <article>
        <h1>{a.title}</h1>
        <p className="lead">{a.why}</p>
        <p className="soft small">Ask each question openly, and use the points under it to follow up. The grey text says what a good answer looks like.</p>
        {s.answered < s.total && <AiLine c={c} topic={a.domain} />}
        <section className="part"><h2>Questions</h2>
          <ol className="deepq">{a.qs.map(q => { const r = answerOf(c, a, q); return <li key={q.key}><h3>{q.q}</h3>
            <ul className="guide">{q.points.map(x => <li key={x.key}>{x.q} <span>{x.look}</span>{x.from && <small> {x.from}</small>}</li>)}</ul>
            <Seg aria={q.q} value={r.v} onChange={v => answer(q, { v: v ?? '' })} options={VERDICTS} />
            <Area rows={2} aria={`Notes: ${q.q}`} placeholder="What they said and what you saw" value={r.note} onChange={v => answer(q, { note: v })} /></li>; })}</ol></section>
        <section className="part"><h2>Which level fits?</h2>
          <p className="soft small">What to expect of an organisation at each level of maturity.</p>
          <div className="mature" role="group" aria-label="Level of maturity">{a.levels.map((l, i) => { const n = i + 1; return <button key={n} type="button" aria-pressed={s.level === n} disabled={locked} onClick={() => setLevel(s.level === n ? null : n)}><Rate v={n} /><span><b>{LEVELS[i]}</b>{l}</span></button>; })}</div>
          {s.suggest !== null && <p className="small gap">Your answers so far point to level <b>{s.suggest}, {LEVELS[s.suggest - 1].toLowerCase()}</b>.{s.level !== null && Math.abs(s.level - s.suggest) > 1 && <> You marked {s.level}. Say why in the summary below.</>}</p>}
          {s.previous !== null && <p className="small soft">Last time: level {s.previous}.</p>}
          <div className="notice info gap"><b>In a small organisation:</b> {a.small}</div></section>
        <section className="part"><h2>Summary</h2>
          <Area aria="Summary" rows={2} placeholder="What stands out? What would take them to the next level?" value={s.note} onChange={v => up(x => { deepOf(x, a.id).note = v; })} />
          {s.level !== null && s.level < 5 && <p className="small gap"><b>The next step for them, {LEVELS[s.level].toLowerCase()}:</b> {a.levels[s.level]}</p>}</section>
        <section className="part"><h2>Rate the controls</h2>
          <p className="soft small">Your answers do not rate the controls for you. If they are weak and a control still counts as 4 or 5, Lod asks you to say why.{points.length > 0 && ' Add the weak points to “What you saw”, or make them a finding.'}</p>
          {mine.length > 0 && <ul className="lines">{mine.map(row)}</ul>}
          {other.length > 0 && <><p className="small soft gap">{mine.length ? 'Also relevant for' : 'These questions help you rate'}</p><ul className="lines">{other.map(row)}</ul></>}
          {finding ? <Btn onClick={() => go('findings', finding.id)}>See finding {finding.id}</Btn> : points.length > 0 && <EditBtn onClick={raise}>Make a finding</EditBtn>}</section>
        <div className="onward"><Btn kind="primary" onClick={() => next ? go('deep', next.id) : go('controls', a.domain)}>{next ? `Next: ${next.title} →` : 'Back to the topic'}</Btn></div>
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
