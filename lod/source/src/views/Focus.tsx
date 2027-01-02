// The focus quiz, and the advice that comes out of it: where to look, how many items to pick, and what to ask.
import { useContext, useEffect, useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { areaOf } from '../engine/deep';
import { engType } from '../engine/defaults';
import { answered, blankFocus, checksFor, DEPTH, firstOpen, hasFocus, pick, plan, QUIZ, QUIZ_MINUTES, suggestion, type Depth, type PlanRow, type ThemeResult } from '../engine/focus';
import { uid } from '../engine/newCase';
import { adopt, blankItem, spotItems } from '../engine/spot';
import { SPOT } from '../engine/spotAreas';
import type { Case } from '../engine/types';
import { Btn, Check, EditBtn, Locked, Meter, More, Num, Panel, Pill } from '../ui/kit';

const TONE: Record<Depth, 'info' | 'neutral'> = { high: 'info', some: 'neutral', light: 'neutral' };
const focusOf = (c: Case) => c.testing.focus ??= blankFocus();
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function FocusPage(p: ViewProps) {
  const { c, go } = p, n = answered(c);
  if (hasFocus(c)) return <Advice {...p} />;
  return <>
    <Panel title="Find out where to look">
      <p>What you should check depends on what the partner does. One that buys a lot needs a close look at its purchases. One that recruits many needs a look at how people are chosen. One that works in a sensitive setting needs a look at IT security and safety.</p>
      <p>Answer {QUIZ.length} short questions about the partner. Lod then suggests what to focus on, how many items to pick of each kind, and which questions to ask. You can change all of it.</p>
      <div className="row gap"><EditBtn kind="primary" onClick={() => go('testing', 'quiz')}>{n ? `Continue (${n} of ${QUIZ.length} answered)` : 'Start the quiz'}</EditBtn><Btn onClick={() => go('testing', 'pick')}>Choose without the quiz</Btn><span className="small soft">About {QUIZ_MINUTES} minutes</span></div>
    </Panel>
  </>;
}

// ── The questions, one at a time ──────────────────────────────────────
export function QuizPage({ c, up, go }: ViewProps) {
  const [i, setI] = useState(() => firstOpen(c)), q = QUIZ[i], a = c.testing.focus?.a[q.id] ?? [], sug = suggestion(c, q.id), locked = useContext(Locked), head = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  useEffect(() => { if (moved.current) head.current?.focus(); moved.current = true; }, [i]);
  const last = i === QUIZ.length - 1, others = QUIZ.filter(x => x.id !== q.id && !(c.testing.focus?.a[x.id] ?? []).length);
  const on = () => { if (!last) setI(i + 1); else if (others.length) setI(QUIZ.indexOf(others[0])); else go('testing', 'focus'); };
  const tap = (id: string) => { up(x => { const f = focusOf(x); f.a[q.id] = pick(q, f.a[q.id] ?? [], id); }); if (!q.max) on(); };
  return <div className="quiz">
    <div className="crumb"><button className="link" onClick={() => go('testing', 'focus')}>← Spot check</button><span className="soft">Question {i + 1} of {QUIZ.length}</span></div>
    <Meter value={i / QUIZ.length} />
    <p className="soft quizpart">{q.part}</p>
    <h1 ref={head} tabIndex={-1}>{q.q}</h1>
    {q.help && <p className="soft">{q.help}</p>}
    <div className="choice" role="group" aria-label={q.q}>{q.options.map(x => <button type="button" key={x.id} disabled={locked || !!q.max && !a.includes(x.id) && x.id !== 'none' && a.filter(y => y !== 'none').length >= q.max} aria-pressed={a.includes(x.id)} onClick={() => tap(x.id)}>
      <span className="dot" aria-hidden="true" /><span><b>{x.label}</b>{x.text && <span className="tx">{x.text}</span>}{sug === x.id && <span className="hintmark">Fits what you have entered</span>}</span></button>)}</div>
    <div className="row gap">{i > 0 && <Btn onClick={() => setI(i - 1)}>Back</Btn>}{a.length > 0 && <Btn kind="primary" onClick={on}>{last && !others.length ? 'See the advice' : 'Next'}</Btn>}</div>
  </div>;
}

// ── The advice ────────────────────────────────────────────────────────
function Theme({ t, c, go }: { t: ThemeResult; c: Case; go: ViewProps['go'] }) {
  const deep = t.theme.deep.map(id => areaOf(c, id)).filter(a => !!a), rated = c.engagement.type !== 'spot' && !!engType(c.engagement.type);
  return <li><h3>{t.theme.title}</h3><p><b>Why:</b> {t.why.join('; ')}.</p><p className="soft">{t.theme.risk}</p>
    <More label="Questions to ask the partner">{deep.map(a => <div key={a.id}><p><b>{a.title}</b>{rated && <> <button className="link small" onClick={() => go('deep', a.id)}>Open with guidance</button></>}</p><ul>{a.qs.slice(0, 3).map(q => <li key={q.key}>{q.q}</li>)}</ul></div>)}</More></li>;
}
function Row({ r, up }: { r: PlanRow; up: ViewProps['up'] }) {
  const a = SPOT[r.area], set = (keys: string[]) => up(x => { const k = focusOf(x).keys ??= {}; if (keys.length === r.advisedKeys.length && keys.every(y => r.advisedKeys.includes(y))) delete k[r.area]; else k[r.area] = keys; });
  return <li className="plankind"><div><span><b>{a.title}</b> <Pill tone={TONE[r.depth]}>{DEPTH[r.depth].label}</Pill></span>
    <label className="count"><Num aria={`How many to pick: ${a.title}`} value={r.n} onChange={v => up(x => { const k = focusOf(x).n ??= {}, n = Math.max(0, Math.min(200, Math.round(v ?? 0))); if (n === r.advised) delete k[r.area]; else k[r.area] = n; })} /><span className={`soft small${r.n === r.advised ? ' nowrap' : ''}`}>{r.n === r.advised ? 'to pick' : `to pick (advice: ${r.advised})`}</span></label></div>
    <More label={`${r.keys.length} of ${a.qs.length} questions`}><div className="stack">{a.qs.map(q => <Check key={q.key} checked={r.keys.includes(q.key)} onChange={v => { const next = a.qs.map(y => y.key).filter(k => k === q.key ? v : r.keys.includes(k)); if (next.length) set(next); }} label={<span>{q.q}{r.advisedKeys.includes(q.key) ? '' : <span className="soft small"> Not needed here, according to the quiz</span>}</span>} />)}</div></More></li>;
}
function Advice({ c, up, go }: ViewProps) {
  const pl = plan(c), at = (d: Depth) => pl.themes.filter(t => t.depth === d), high = at('high'), some = at('some'), rows = pl.rows.filter(r => r.n > 0 || r.depth !== 'light'), rest = pl.rows.filter(r => !rows.includes(r));
  const pay = rows.filter(r => SPOT[r.area].money), other = rows.filter(r => !SPOT[r.area].money), sum = pay.reduce((n, r) => n + r.n, 0), items = spotItems(c);
  const missing = other.map(r => ({ r, n: Math.max(0, r.n - items.filter(x => x.area === r.area).length) })).filter(x => x.n), add = missing.reduce((n, x) => n + x.n, 0), own = !!Object.keys(c.testing.focus?.n ?? {}).length || !!Object.keys(c.testing.focus?.keys ?? {}).length;
  const names = (l: ThemeResult[]) => l.map(t => t.theme.title.toLowerCase().replace(/^it /, 'IT ')).join(', ');
  const order = (l: PlanRow[]) => [...l].sort((a, b) => b.n - a.n);
  return <>
    <Panel title={high.length ? 'Focus on this' : 'No area stands out'} right={<EditBtn small onClick={() => go('testing', 'quiz')}>Change the answers</EditBtn>}>
      {high.length ? <ol className="themes">{high.map(t => <Theme key={t.theme.id} t={t} c={c} go={go} />)}</ol> : <p>Your answers do not point to any area more than the others. Let the large payments, the warning signs and chance decide what to check.</p>}
      {some.length > 0 && <p><b>Look at some of this too:</b> {names(some)}.</p>}
      {at('light').length > 0 && <p className="small soft">Little points to these: {names(at('light'))}. The random picks can still land there.</p>}
    </Panel>
    <Panel title="What to pick, and what to ask">
      <p className="soft">Every question is asked where you focus. For the rest, Lod keeps the most important ones. Open a kind to change them.</p>
      {pay.length > 0 && <><h3>Payments</h3><ul className="plankinds">{order(pay).map(r => <Row key={r.area} r={r} up={up} />)}</ul></>}
      <p>{sum > pl.need ? `That is ${many(sum, 'payment')}, more than the ${pl.need} suggested for this partner. It takes longer, but is not wrong.` : <><b>{sum}</b> by kind and <b>{pl.random}</b> from everything, {pl.need} in all. The last part is left to warning signs and chance, so that no area is safe from a look.</>}</p>
      {other.length > 0 && <><h3>Besides the payments</h3><ul className="plankinds">{order(other).map(r => <Row key={r.area} r={r} up={up} />)}</ul></>}
      {rest.length > 0 && <More label={`Not picked on purpose (${rest.length} kinds)`}><ul className="plankinds">{rest.map(r => <Row key={r.area} r={r} up={up} />)}</ul></More>}
      {own && <p className="small"><EditBtn small onClick={() => up(x => { const f = focusOf(x); delete f.n; delete f.keys; }, undefined, 'Changes to the plan removed')}>Go back to the advice</EditBtn></p>}
    </Panel>
    <Panel title="Use the plan">
      <ol className="planuse"><li><b>Payments.</b> Upload the ledger, and Lod picks by this plan.<div className="gap"><Btn kind="primary" onClick={() => go('testing', 'pick')}>Pick from the ledger</Btn></div></li>
        {other.some(r => r.n > 0) && <li><b>The rest.</b> {add ? 'Add empty pages to your list, and fill in who and what when you know.' : 'They are in your list.'}<div className="gap">{add ? <EditBtn onClick={() => { up(x => { const l = adopt(x); for (const { r, n } of missing) for (let k = 0; k < n; k++) l.push(blankItem(uid('s-'), r.area, { basis: 'From the focus quiz', ...checksFor(x, r.area) })); }, `${add} items added from the focus quiz`); go('testing', 'items'); }}>{`Add ${many(add, 'item')} to check`}</EditBtn> : <Btn onClick={() => go('testing', 'items')}>See your items</Btn>}</div></li>}</ol>
      {items.length > 0 && <p className="small soft">Items you already have keep their questions.</p>}
    </Panel>
    <p className="small soft">This is advice. It rests on your answers, and it does not change any rating or the result.</p>
  </>;
}
