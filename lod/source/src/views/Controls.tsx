import { useState } from 'react';
import { OWN_LABEL, ownOf } from '../engine/own';
import type { ViewProps } from '../App';
import { applies, CONCLUSION_LABEL, emptyRating, contextResult, isExtendedDepth, moduleOn, sampleFor, testText, weakParts, type CtrlState } from '../engine/assess';
import { engType } from '../engine/defaults';
import { held, inPractice, practiceText } from '../engine/spot';
import { areasOf, deepFor, deepInScope, deepState, homeOf, LEVELS, type DeepArea } from '../engine/deep';
import { BEAST, DOMAIN, DOMAINS } from '../engine/library';
import type { ControlPart, Method, PartAnswer, Rating } from '../engine/types';
import { MoveOn } from './MoveOn';
import { Area, Btn, Choice, EditBtn, Empty, Field, Meter, More, nextId, Num, Pill, Rate, Seg, Select, Text, TierTag } from '../ui/kit';
import { toneOf } from './Overview';

const MODULE_LABEL: Record<string, string> = { fwd: 'forwarding of funds', mfi: 'a licensed financial institution', overlay: 'the Rwanda country rules', procurement: 'substantial procurement', mobile: 'cash transfers or mobile money', delivery: 'distributions or works' };
const LINKS: Record<string, [string, string]> = {
  C: ['https://ebazine.github.io/varde/', 'Screen names in Varde'],
  F: ['https://ebazine.github.io/crookbook/', 'Test the books in Crookbook (QuickBooks partners)'],
  H: ['https://ebazine.github.io/crookbook/', 'Payroll and time tests in Crookbook'],
  P: ['https://ebazine.github.io/crookbook/', 'Procurement and payee tests in Crookbook'],
};
const isKey = (s: CtrlState) => s.ctrl.tier !== 'standard';
const live = (s: CtrlState) => s.inScope || s.status === 'na' || s.issues.length > 0;

function Status({ s }: { s: CtrlState }) {
  switch (s.status) {
    case 'rated': return <>{s.issues.length > 0 && <Pill tone="warn">Unfinished</Pill>}<Rate v={s.effective} /></>;
    case 'notprovided': return <Pill tone="warn">Nothing provided</Pill>;
    case 'scope': return <Pill tone="info">Not tested</Pill>;
    case 'na': return <Pill tone="neutral">Does not apply</Pill>;
    case 'out': return <span className="small soft">Not part of this assessment</span>;
    default: return s.issues.length ? <Pill tone="warn">Unfinished</Pill> : <span className="small soft">To do</span>;
  }
}

export function Controls(p: ViewProps) {
  const { ev, sub, mode } = p;
  if (sub && DOMAIN[sub]) return <Topic key={sub} {...p} code={sub} />;
  const s = sub ? ev.states.find(x => x.ctrl.id === sub) : undefined;
  return s ? <Detail key={s.ctrl.id} {...p} s={s} mode={mode} /> : <Topics {...p} />;
}

const SubRow = ({ a, c, go, note }: Pick<ViewProps, 'c' | 'go'> & { a: DeepArea; note?: string }) => { const s = deepState(c, a);
  return <button className="sub" onClick={() => go('deep', a.id)}><span><b>{a.title}</b>{(note || s.answered > 0) && <small>{note ?? `${s.answered} of ${s.total} questions answered`}</small>}</span><span className="row">{s.weak > 0 && <Pill tone="warn">{s.weak} weak</Pill>}{s.level && <span className="small soft nowrap" title={LEVELS[s.level - 1]}>Level {s.level}</span>}</span></button>; };
const mark = (s: CtrlState) => s.ctrl.tier === 'floor' ? ' · ★ floor control' : s.ctrl.tier === 'critical' ? ' · ◆ critical control' : '';

// ── One topic: its sub-topics, each with its questions and controls ───
function Topic({ c, ev, go, code }: ViewProps & { code: string }) {
  const areas = areasOf(c), own = areas.filter(a => a.domain === code), states = ev.states.filter(s => s.ctrl.domain === code && live(s)), of = (a: DeepArea) => states.filter(s => homeOf(s.ctrl, areas)?.id === a.id);
  const fits = own.filter(a => !c.engagement.type || of(a).length || deepInScope(ev, a)), rest = own.filter(a => !fits.includes(a)), todo = states.filter(s => s.inScope && s.status === 'unaddressed'), scope = states.filter(s => s.inScope);
  return <>
    <div className="crumb"><button className="link" onClick={() => go('controls')}>← All topics</button><span className="soft">{scope.length - todo.length} of {scope.length} controls rated</span></div>
    <h1>{DOMAIN[code].name}</h1>
    <p className="lead">Open a sub-topic in bold for its questions. Rate the controls listed under it.</p>
    {todo[0] && <p><Btn kind="primary" onClick={() => go('controls', todo[0].ctrl.id)}>Go straight to rating →</Btn></p>}
    <ul className="lines boxed subs">{fits.map(a => <li key={a.id}><SubRow a={a} c={c} go={go} />
      {of(a).map(s => <button key={s.ctrl.id} className="ctl" onClick={() => go('controls', s.ctrl.id)}><span>{s.ctrl.title}<small>{s.ctrl.id}{mark(s)}</small></span><span className="row"><Status s={s} /></span></button>)}</li>)}</ul>
    {rest.length > 0 && <More label={`Less relevant here (${rest.length})`}><ul className="lines boxed subs">{rest.map(a => <li key={a.id}><SubRow a={a} c={c} go={go} /></li>)}</ul></More>}
  </>;
}

// ── The list of topics ────────────────────────────────────────────────
function Topics({ c, ev, go, up }: ViewProps) {
  const [show, setShow] = useState('topics'), [q, setQ] = useState('');
  const scope = ev.states.filter(s => s.inScope), todo = scope.filter(s => s.status === 'unaddressed'), key = scope.filter(isKey), keyTodo = key.filter(s => s.status === 'unaddressed');
  if (!c.engagement.type) return <><h1>Rate controls</h1><Empty title="Choose the type of assessment first"><p>It decides which controls you will be asked about.</p><Btn kind="primary" onClick={() => go('engagement')}>Choose the type</Btn></Empty></>;
  const start = keyTodo[0] ?? todo[0];
  const list = q.trim() ? ev.states.filter(s => `${s.ctrl.id} ${s.ctrl.title} ${s.ctrl.question}`.toLowerCase().includes(q.trim().toLowerCase()))
    : show === 'key' ? ev.states.filter(s => live(s) && isKey(s)) : show === 'todo' ? ev.states.filter(s => s.inScope && (s.status === 'unaddressed' || s.issues.length)) : show === 'weak' ? ev.states.filter(s => s.status === 'rated' && (s.effective as number) <= 2) : null;
  const find = q.trim().toLowerCase(), subs = find.length < 3 ? [] : areasOf(c).filter(a => [a.title, ...a.qs.flatMap(x => [x.q, ...x.points.map(y => y.q)])].join(' ').toLowerCase().includes(find));
  return <>
    <h1>Rate controls</h1>
    <p className="lead">Choose a topic. Its sub-topics hold the questions to ask, and the controls you rate from the answers.</p>
    <MoveOn c={c} up={up} />
    {start && <section className="next"><div><span className="k">{scope.length - todo.length} of {scope.length} answered</span><h2>{keyTodo.length ? 'Start with the key controls' : 'The key controls are done'}</h2>
      <p>{keyTodo.length ? `${keyTodo.length} left. One key control that fails decides its whole topic, so you learn the most here.` : `${todo.length} standard controls left.`}</p></div>
      <Btn kind="accent" onClick={() => go('controls', start.ctrl.id, keyTodo.length ? 'key' : undefined)}>Rate the next one →</Btn></section>}
    {!start && scope.length > 0 && <section className="next"><div><span className="k">All {scope.length} answered</span><h2>See the analysis</h2><p>What the review scored, and which areas it focused on.</p></div><Btn kind="accent" onClick={() => go('analysis')}>Open the analysis →</Btn></section>}
    <p className="small soft">Prefer pen and paper? <button className="link" onClick={() => go('paper')}>Print the questions, or upload a form you have filled in</button>.</p>
    <div className="row toolbar"><Seg aria="Show" value={show} allowClear={false} onChange={v => { setShow(String(v)); setQ(''); }} options={[{ value: 'topics', label: 'By topic' }, { value: 'key', label: `Key controls (${key.length})` }, { value: 'todo', label: `To do (${todo.length})` }, { value: 'weak', label: 'Weak' }]} />
      <input type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search questions and controls" /></div>
    {subs.length > 0 && <><h2>Sub-topics</h2><ul className="lines boxed subs">{subs.map(a => <li key={a.id}><SubRow a={a} c={c} go={go} note={DOMAIN[a.domain].name} /></li>)}</ul>{list && list.length > 0 && <h2>Controls</h2>}</>}
    {list ? !list.length ? !subs.length && <Empty title={q ? 'Nothing matches your search' : show === 'todo' ? 'Nothing left to do here' : 'No weak controls'} /> :
      <ul className="lines boxed">{list.map(s => <li key={s.ctrl.id}><button onClick={() => go('controls', s.ctrl.id, show === 'key' && !q && isKey(s) ? 'key' : undefined)}><span>{s.ctrl.title}<small>{s.ctrl.id} · {DOMAIN[s.ctrl.domain].name}{mark(s)}</small></span><span className="row"><Status s={s} /></span></button></li>)}</ul>
      : <div className="topics">{ev.domains.filter(d => d.inScope).map(d => <button key={d.code} className="topic" onClick={() => go('controls', d.code)}>
        <b>{DOMAIN[d.code].name}</b><span className="small soft">{areasOf(c).filter(a => a.domain === d.code).length} sub-topics · {d.addressed} of {d.inScope} controls rated</span><Meter value={d.addressed / d.inScope} />
        {d.conclusion !== 'notStarted' && d.conclusion !== 'incomplete' && <Pill tone={toneOf(d.conclusion)}>{CONCLUSION_LABEL[d.conclusion].split(' – ')[0]}</Pill>}</button>)}</div>}
  </>;
}

// ── One control ───────────────────────────────────────────────────────
const evidenceOptions = (m: Method) => [
  { value: 'verified', label: 'I read the documents and tested them', text: 'Verified, counts up to 5' },
  { value: 'partly', label: 'I saw some of the evidence', text: `Partly verified, counts up to ${m.capPartly}` },
  { value: 'asserted', label: 'The partner told me', text: `Asserted only, counts up to ${m.capAsserted}` },
  { value: 'notprovided', label: 'I asked, but got nothing', text: 'Not provided, goes on the request list' },
  { value: 'scope', label: 'I could not test it', text: 'Not tested, needs a reason' },
  { value: 'na', label: 'It does not apply to this partner', text: 'Not applicable, needs a reason' },
];

/** Says in words which of the three limits set the rating. */
function because(s: CtrlState, r: Rating, m: Method): string {
  if (s.status !== 'rated') return '';
  const oe = r.oe === 'nt' ? m.capNotTestable : (r.oe as number), cap = s.evidenceUsed === 'partly' ? m.capPartly : s.evidenceUsed === 'asserted' ? m.capAsserted : 5;
  if (s.partCap && s.effective === s.partCap && s.partCap < Math.min(r.design as number, oe, cap)) return s.partCap === 2 ? 'Held down because a part that must hold is missing' : 'Held down because a part that must hold is only partly there';
  if (cap < Math.min(r.design as number, oe)) return s.evidenceUsed === 'asserted' ? 'Held down because there is no proof yet' : 'Held down because the evidence is only partial';
  if (oe < (r.design as number)) return r.oe === 'nt' ? 'Held down because it is too early to test in practice' : 'Practice is weaker than the paper';
  if ((r.design as number) < oe) return 'The design is the weaker part';
  return 'Paper and practice agree';
}

function Ladder({ levels, r, set, m, locked }: { levels: string[]; r: Rating; set: (p: Partial<Rating>) => void; m: Method; locked: boolean }) {
  const cell = (on: boolean, label: string, click: () => void, n: number) => <button type="button" className={'lad r' + n} aria-pressed={on} aria-label={label} disabled={locked} onClick={click}>{on ? '✓' : ''}</button>;
  return <div className="ladder" role="group" aria-label="Rating">
    <div className="lh"><span /><span>Which description fits?</span><span>On paper</span><span>In practice</span></div>
    {levels.map((l, i) => { const n = i + 1; return <div key={n} className={'lr' + (r.design === n || r.oe === n ? ' on' : '')}><Rate v={n} /><span>{l}</span>
      {cell(r.design === n, `On paper: ${n}, ${l}`, () => set({ design: r.design === n ? null : n }), n)}{cell(r.oe === n, `In practice: ${n}, ${l}`, () => set({ oe: r.oe === n ? null : n }), n)}</div>; })}
    <div className={'lr' + (r.oe === 'nt' ? ' on' : '')}><span /><span className="soft">Too new to test in practice (counts as {m.capNotTestable} at most)</span><span />{cell(r.oe === 'nt', 'In practice: too new to test', () => set({ oe: r.oe === 'nt' ? null : 'nt' }), 0)}</div>
  </div>;
}

const SAID: { value: PartAnswer; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'part', label: 'Partly' }, { value: 'no', label: 'No' }, { value: 'na', label: 'Not relevant' }];
function Parts({ parts, r, set, need }: { parts: ControlPart[]; r: Rating; set: (p: Partial<Rating>) => void; need: boolean }) {
  return <section className="part"><h2>Is each part in place?</h2>
    <p className="soft small">{parts.some(p => p.must) ? 'If a part marked “must hold” is missing, the control counts as 2 at most. If it is only partly there, 3 at most.' : 'So that the report shows what is missing.'}{!need && ' Optional here.'}</p>
    <ul className="parts">{parts.map(p => <li key={p.key}><span>{p.text}{p.must && <small>Must hold</small>}</span><Seg aria={p.text} value={r.parts?.[p.key] ?? ''} options={SAID} onChange={v => { const x = { ...r.parts }; if (v) x[p.key] = v; else delete x[p.key]; set({ parts: x }); }} /></li>)}</ul></section>;
}
function OneScale({ title, about, levels, value, pick, locked, extra }: { title: string; about: string; levels: string[]; value: number | 'nt' | null; pick: (n: number | 'nt' | null) => void; locked: boolean; extra?: string }) {
  const row = (n: number | 'nt', l: string) => <button key={n} type="button" aria-pressed={value === n} disabled={locked} onClick={() => pick(value === n ? null : n)}>{n === 'nt' ? <span className="rate r0" aria-hidden="true">–</span> : <Rate v={n} />}<span>{l}</span></button>;
  return <section className="part"><h2>{title}</h2><p className="soft small">{about}</p><div className="mature" role="group" aria-label={title}>{levels.map((l, i) => row(i + 1, l))}{extra && row('nt', extra)}</div></section>;
}

function Detail({ s, c, ev, up, go, mode }: ViewProps & { s: CtrlState }) {
  const ctrl = s.ctrl, m = c.method, locked = c.status === 'final';
  const r: Rating = c.ratings[ctrl.id] ?? emptyRating();
  const set = (patch: Partial<Rating>) => up(x => { x.ratings[ctrl.id] = { ...(x.ratings[ctrl.id] ?? emptyRating()), ...patch }; });
  const [doc, setDoc] = useState('');
  const keyMode = mode === 'key' && isKey(s);
  const list = ev.states.filter(x => x.ctrl.id === ctrl.id || (live(x) && (keyMode ? isKey(x) : x.ctrl.domain === ctrl.domain)));
  const idx = list.findIndex(x => x.ctrl.id === ctrl.id);
  const after = list[idx + 1], before = list[idx - 1];
  // At the end of a list: the next topic that still has something to rate.
  const codes = DOMAINS.map(d => d.code), later = [...codes.slice(codes.indexOf(ctrl.domain) + 1), ...codes.slice(0, codes.indexOf(ctrl.domain))];
  const nextTopic = after ? undefined : later.find(d => ev.states.some(x => x.ctrl.domain === d && x.inScope && x.status === 'unaddressed'));
  const stage = engType(c.engagement.type);
  const why = !applies(ctrl, c) ? [
    !stage ? 'no type of assessment is chosen' : !ctrl.stages.includes(stage.stage) && `it is not used in a ${stage.label.toLowerCase()}`,
    ctrl.depth === 'extended' && !isExtendedDepth(c) && 'it is only asked when the context risk is high',
    ctrl.appliesIf && !moduleOn(c, ctrl.appliesIf) && `it only matters with ${MODULE_LABEL[ctrl.appliesIf]}`,
  ].filter(Boolean) as string[] : [];
  const rateable = ['verified', 'partly', 'asserted'].includes(r.evidence) || (!r.evidence && (r.design !== null || r.oe !== null));
  const seen = inPractice(c).find(p => p.id === ctrl.id);
  const done = s.status !== 'unaddressed', link = LINKS[ctrl.domain], strict = isKey(s);
  const addDoc = () => { const id = nextId('D', c.evidence.map(d => d.id)), title = doc.trim(); if (!title) return;
    up(x => { x.evidence.push({ id, title, type: '', date: '', source: 'Partner', received: new Date().toISOString().slice(0, 10), classification: 'Normal', note: '' }); const cur = x.ratings[ctrl.id] ?? emptyRating(); x.ratings[ctrl.id] = { ...cur, refs: [...cur.refs, { doc: id, location: '' }] }; }); setDoc(''); };
  const raise = () => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [ctrl.id], title: ctrl.title, criteria: '', condition: [r.observation.trim(), ctrl.unit ? testText(r, ctrl) : '', ...weakParts(r, ctrl)].filter(Boolean).join('\n'), cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); }, `Finding ${id} raised on ${ctrl.id}`); go('findings', id); };
  const t = r.tested ?? { of: null, n: null, bad: null, what: '' }, asked = r.asked ?? { a: '', b: '', same: '' as const }, setT = (p: Partial<typeof t>) => set({ tested: { ...t, ...p } }), setA = (p: Partial<typeof asked>) => set({ asked: { ...asked, ...p } });
  const high = ['High', 'Very high'].includes(contextResult(c).level ?? ''), advise = ctrl.whole ? t.of : sampleFor(t.of, high), two = !!ctrl.paper && !!ctrl.practice;
  const said = ownOf(c)?.answers[ctrl.id];
  const raised = c.findings.filter(f => f.controls.includes(ctrl.id));
  const forward = () => after ? go('controls', after.ctrl.id, keyMode ? 'key' : undefined) : nextTopic ? go('controls', nextTopic) : go('controls');
  return <>
    <div className="crumb"><button className="link" onClick={() => keyMode ? go('controls') : go('controls', ctrl.domain)}>← {keyMode ? 'All topics' : DOMAIN[ctrl.domain].name}</button><span className="soft">{keyMode ? 'Key controls' : DOMAIN[ctrl.domain].name}, {idx + 1} of {list.length}</span></div>
    <div className="strip" role="group" aria-label="Controls in this list">{list.map((x, i) => <button key={x.ctrl.id} className={`sq r${x.effective ?? 0}${x.status !== 'unaddressed' ? ' did' : ''}`} aria-current={x.ctrl.id === ctrl.id ? 'true' : undefined} title={`${i + 1}. ${x.ctrl.title}`} aria-label={`${i + 1}. ${x.ctrl.title}${x.effective ? `, rated ${x.effective}` : x.status === 'unaddressed' ? ', to do' : ''}`} onClick={() => go('controls', x.ctrl.id, keyMode ? 'key' : undefined)} />)}</div>
    <div className="one">
      <article className="ask" aria-labelledby="ctrl-title">
        <p className="soft small" style={{ margin: '0 0 6px' }}>{ctrl.id} · {ctrl.title}</p>
        <h1 id="ctrl-title" className="q">{ctrl.question}</h1>
        {strict && <p className="small"><TierTag tier={ctrl.tier} /> <span className="soft">{ctrl.tier === 'floor' ? 'This must hold on its own. Strengths elsewhere cannot make up for it.' : 'Essential for protecting the money. If it fails, the whole topic fails.'}</span></p>}
        {why.length > 0 ? <div className="notice info">Not part of this assessment: {why.join('; ')}.</div> : <>
          {ctrl.last && <p className="lastcase"><b>Ask for the last real case:</b> {ctrl.last}</p>}
          {said && <div className="lastcase"><b>The partner says: {OWN_LABEL[said.v].toLowerCase()}.</b> {said.text}{said.doc && <> <span className="soft">Names this document: {said.doc}.</span></>} <span className="soft">This is their own answer, not proof.</span></div>}
          <section className="part"><h2>What did you see?</h2>
            <Choice aria="Evidence" cols={2} value={r.evidence} onChange={v => set({ evidence: (v ?? '') as Rating['evidence'] })} options={evidenceOptions(m)} />
            {r.evidence === 'notprovided' && <p className="small soft gap">Added to the information request list: {ctrl.evidence}.</p>}
            {r.evidence === 'scope' && <div className="gap"><Field label="Why could you not test it?" hint={ctrl.tier === 'floor' ? 'Without this floor control, no conclusion is possible for the topic.' : 'The report will show this, and the topic can be no better than adequate subject to conditions.'}><Area value={r.scopeReason} bad={!r.scopeReason.trim()} rows={2} onChange={v => set({ scopeReason: v })} /></Field></div>}
            {r.evidence === 'na' && <div className="gap stack"><Field label="Why does it not apply?"><Area value={r.naReason} bad={!r.naReason.trim()} rows={2} onChange={v => set({ naReason: v })} /></Field>
              {strict && <><p className="small soft" style={{ margin: 0 }}>A floor or critical control can only be set aside if someone with authority approves it.</p><div className="grid2"><Field label="Approved by"><Text value={r.naApprover} bad={!r.naApprover.trim()} onChange={v => set({ naApprover: v })} /></Field><Field label="Date"><Text type="date" value={r.naDate} bad={!r.naDate} onChange={v => set({ naDate: v })} /></Field></div></>}</div>}
          </section>
          {rateable && <>
            {ctrl.parts && <Parts parts={ctrl.parts} r={r} set={set} need={strict} />}
            {ctrl.unit && r.evidence !== 'asserted' && r.oe !== 'nt' && <section className="part"><h2>What did your test show?</h2>
              <p className="soft small">{strict && r.evidence === 'verified' ? 'Needed before this can count as verified.' : 'Fill in if you tested.'} Count: {ctrl.unit}.</p>
              <div className="grid3"><Field label="How many in all"><Num aria="How many in all" value={t.of} onChange={v => setT({ of: v })} /></Field><Field label="Tested"><Num aria="Tested" value={t.n} onChange={v => setT({ n: v })} /></Field><Field label="Failed"><Num aria="Failed" value={t.bad} onChange={v => setT({ bad: v })} /></Field></div>
              {advise !== null && <p className="small" role="status">{ctrl.whole ? 'Test all of them.' : <>Test at least <b>{advise}</b>{high ? ', because the context risk is high' : ''}.</>}{t.n !== null && t.n < advise && ' You have tested fewer. Say why in “What you saw”.'}</p>}
              {t.n !== null && t.bad !== null && t.bad > t.n && <p className="small" role="alert">More failed than were tested. Check the figures.</p>}
              {!!t.bad && <Field label="What failed, and how?"><Area aria="What failed" rows={2} value={t.what} bad={!t.what.trim()} onChange={v => setT({ what: v })} /></Field>}</section>}
            {strict && two && <section className="part"><h2>Did two people say the same?</h2><p className="soft small">Ask two people separately, such as the finance lead and a field officer. Write their roles, not their names.</p>
              <div className="grid2"><Field label="First person's role"><Text value={asked.a} onChange={v => setA({ a: v })} /></Field><Field label="Second person's role"><Text value={asked.b} onChange={v => setA({ b: v })} /></Field></div>
              <Seg aria="Did they give the same answer?" value={asked.same} options={[{ value: 'yes', label: 'Same answer' }, { value: 'no', label: 'Different answers' }]} onChange={v => setA({ same: (v ?? '') as 'yes' | 'no' | '' })} /></section>}
            {two ? <><OneScale title="What do the rules say?" about="Judge only what is written and decided." levels={ctrl.paper!} value={r.design} locked={locked} pick={n => set({ design: n as number | null })} />
              <OneScale title="What do people actually do?" about="Judge from your test and interviews. The weaker of the two counts." levels={ctrl.practice!} value={r.oe} locked={locked} pick={n => set({ oe: n })} extra={`Too new to test (counts as ${m.capNotTestable} at most)`} /></>
              : <section className="part"><h2>How good is it?</h2><p className="soft small">Mark one level for what the rules say and one for what people actually do. The weaker one counts.</p>
              <Ladder levels={ctrl.levels} r={r} set={set} m={m} locked={locked} /></section>}
            {!!s.against?.length && <section className="part"><h2>Why does the rating stand?</h2><ul>{s.against.map(x => <li key={x}>{x.replace(/^./, y => y.toUpperCase())}.</li>)}</ul>
              <Area aria="Why the rating stands" rows={2} value={r.why ?? ''} bad={!r.why?.trim()} placeholder="Explain, or change the rating" onChange={v => set({ why: v })} /></section>}
            <section className="part"><h2>What is it based on?</h2>
              <Field label="What you saw" hint="A fact, such as “3 of 15 vouchers lacked a second signature”"><Area aria="What you saw" value={r.observation} rows={3} bad={r.evidence === 'verified' && !r.observation.trim()} onChange={v => set({ observation: v })} /></Field>
              {r.evidence !== 'asserted' && <div className="docs">
                <span className="lbl">Documents</span>
                {r.refs.map((ref, i) => <div key={i} className="docrow">
                  <Select aria="Document" value={ref.doc} onChange={v => set({ refs: r.refs.map((x, k) => k === i ? { ...x, doc: v } : x) })} options={c.evidence.map(d => ({ value: d.id, label: `${d.id} ${d.title || 'untitled'}` }))} />
                  <Text aria="Where in the document" value={ref.location} placeholder="Page, section or line" bad={r.evidence === 'verified' && !ref.location.trim()} onChange={v => set({ refs: r.refs.map((x, k) => k === i ? { ...x, location: v } : x) })} />
                  <EditBtn small onClick={() => up(x => { x.ratings[ctrl.id].refs.splice(i, 1); }, undefined, 'Document removed from this control')}>Remove</EditBtn></div>)}
                {!locked && <form className="docrow add" onSubmit={e => { e.preventDefault(); addDoc(); }}>
                  {c.evidence.length > 0 && <Select aria="Add a registered document" value="" blank="Choose a document…" onChange={v => v && set({ refs: [...r.refs, { doc: v, location: '' }] })} options={c.evidence.map(d => ({ value: d.id, label: `${d.id} ${d.title || 'untitled'}` }))} />}
                  <Text aria="Name of a new document" value={doc} placeholder={c.evidence.length ? '…or name a new one' : 'Name of the document'} onChange={setDoc} /><Btn small type="submit" disabled={!doc.trim()}>Add</Btn></form>}
              </div>}
              <More label="More to record"><div className="grid2"><Field label="Test reference" hint="Such as “Testing: vouchers 1–25”"><Text value={r.testRef} onChange={v => set({ testRef: v })} /></Field>
                <Field label="How the partner rates itself"><Seg aria="Partner's own rating" value={r.self} onChange={v => set({ self: v as number | null })} options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))} /></Field></div></More>
            </section></>}
        </>}
      </article>
      <aside className="help">
        <h2>How to check</h2>
        <h3>Ask for</h3><ul>{ctrl.evidence.split(/;\s*/).filter(Boolean).map((x, i) => <li key={i}>{x.replace(/^./, y => y.toUpperCase())}</li>)}</ul>
        <h3>Test</h3><p>{ctrl.test}</p>
        {ctrl.redFlags && <><h3>Watch out for</h3><p>{ctrl.redFlags}</p></>}
        {seen && <><h3>Seen in the spot check</h3><p>{held(seen).replace(/^./, x => x.toUpperCase())}. <button className="link" onClick={() => go('testing', 'shows')}>See the items</button></p>{why.length === 0 && rateable && !r.observation.includes(practiceText(seen)) && <EditBtn small onClick={() => set({ observation: [r.observation.trim(), practiceText(seen)].filter(Boolean).join(' ') })}>Add to what you saw</EditBtn>}</>}
        {deepFor(ctrl.id, areasOf(c)).length > 0 && <><h3>Questions that help</h3><ul className="digs">{deepFor(ctrl.id, areasOf(c)).map(a => { const d = deepState(c, a); return <li key={a.id}><button className="link" onClick={() => go('deep', a.id)}>{a.title}</button> <span className="small soft">{d.level ? `level ${d.level}, ${LEVELS[d.level - 1].toLowerCase()}${d.weak ? `, ${d.weak} weak` : ''}` : d.answered ? `${d.answered} of ${d.total} answered` : `${d.total} questions`}</span></li>; })}</ul></>}
        {link && <p><a href={link[0]} target="_blank" rel="noreferrer">{link[1]} ↗</a></p>}
        <More label="Where this rule comes from"><dl className="src"><dt>Authority</dt><dd>{ctrl.authority}</dd><dt>Source</dt><dd>{ctrl.source}</dd><dt>COSO 2013</dt><dd>{ctrl.coso || '–'}</dd><dt>Other frameworks</dt><dd>{ctrl.frameworks || '–'}</dd>{ctrl.country && <><dt>Country</dt><dd>{ctrl.country}</dd></>}<dt>Who leads</dt><dd>{ctrl.lead}</dd><dt>Typical donor response</dt><dd>{ctrl.response || '–'}</dd></dl></More>
        {ctrl.beasts.length > 0 && <More label="Frauds that thrive here"><div className="beasts">{ctrl.beasts.map(id => { const b = BEAST[id]; return b && <a key={id} className="beast" style={{ ['--c' as string]: b.colour }} href="https://ebazine.github.io/bestiary/" target="_blank" rel="noreferrer">
          <BeastImg file={b.portrait} /><div><b>{b.name}</b><span className="m">{b.method}</span><div style={{ marginTop: 4 }}>First test: {b.firstTest}</div></div></a>; })}</div>
          {ctrl.beasts.some(id => BEAST[id]?.safeguarding) && <p className="small">Pass safeguarding concerns to the safeguarding channel. Do not investigate them yourself.</p>}</More>}
      </aside>
    </div>
    <div className="dock">
      <div className="dock-in">
        <div className="sum" role="status">{s.status === 'rated' ? <><Rate v={s.effective} /><span><b>Counts as {s.effective}</b><small>{s.issues[0] ?? because(s, r, m)}{r.previous ? `. Last time: ${r.previous}` : ''}</small></span></>
          : <span><b>{why.length ? 'Not part of this assessment' : { notprovided: 'On the request list', scope: 'Not tested', na: 'Does not apply', unaddressed: 'Not rated yet', out: '' }[s.status]}</b>{(s.issues[0] || r.previous) && <small>{s.issues[0] ?? `Last time: ${r.previous}`}</small>}</span>}</div>
        {raised.length ? <button className="btn" onClick={() => go('findings', raised[0].id)}>See finding {raised[0].id}</button> : done && !why.length && s.status !== 'na' && <EditBtn onClick={raise}>Raise a finding</EditBtn>}
        <span className="grow" />
        <Btn disabled={!before} onClick={() => before && go('controls', before.ctrl.id, keyMode ? 'key' : undefined)}>Back</Btn>
        <Btn kind={done || why.length ? 'primary' : undefined} onClick={forward}>{after ? done || why.length ? 'Next →' : 'Skip for now →' : nextTopic ? 'Next topic →' : 'Finish'}</Btn>
      </div>
    </div>
  </>;
}

export function BeastImg({ file }: { file: string }) {
  const [bad, setBad] = useState(false);
  return bad ? <span className="ph" aria-hidden="true" /> : <img src={`../bestiary/art/${file}`} alt="" loading="lazy" onError={() => setBad(true)} />;
}
