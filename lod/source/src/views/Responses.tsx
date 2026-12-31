import { useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { dueOf } from '../engine/decide';
import { ACTION_TYPES, CLOSED } from '../engine/defaults';
import { uid } from '../engine/newCase';
import { partnerPlan, RESPONSES, responseLabel } from '../engine/plan';
import type { Action, Case } from '../engine/types';
import { useLogo } from '../logo';
import { already, applyAnswers, blank, dateOf, FIELDS, formRows, given, remarks, viewOf, type Answer, type Reply } from '../respond/form';
import { download } from '../store';
import { Btn, Check, EditBtn, Field, Fold, Panel, Pill, Seg, Text } from '../ui/kit';

/** A returned form under review. It lives only in memory; the file itself is never kept. */
interface Card { id: string; name: string; reply: Reply | null; why: string; on: Record<string, boolean>; edits: Record<string, Partial<Answer>>; by: string; date: string; doc: boolean }
let saved: { owner: string; cards: Card[] } = { owner: '', cards: [] };
const listed = (x: string[]) => x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0];
const TONE = { agree: 'good', part: 'warn', no: 'bad' } as const;

/** Ask the partner, and take in the answers. */
export function Responses({ c, up }: Pick<ViewProps, 'c' | 'up'>) {
  const logo = useLogo(), [until, setUntil] = useState(''), [onlyNew, setOnlyNew] = useState(false), [making, setMaking] = useState(''), [err, setErr] = useState('');
  const [cards, setCards] = useState<Card[]>(() => saved.owner === c.id ? saved.cards : []), [busy, setBusy] = useState(false), pick = useRef<HTMLInputElement>(null);
  const set = (f: (x: Card[]) => Card[]) => setCards(x => { const cards = f(x); saved = { owner: c.id, cards }; return cards; });
  const p = partnerPlan(c), all = formRows(c), answered = all.filter(x => x.a.response?.view).length, some = answered > 0 && answered < all.length, unanswered = onlyNew && some, count = unanswered ? all.length - answered : all.length;
  const open = p.own.filter(a => !CLOSED(a.status)), untyped = open.filter(a => !a.type), own = open.filter(a => a.type), empty = c.findings.filter(f => !p.secret.includes(f) && !c.actions.some(a => a.findingId === f.id));
  const left = [p.secret.length && `${listed(p.secret.map(f => f.id))}, because a suspicion is being reported.`, own.length && `${listed(own.map(a => a.id))}, because ${own.length === 1 ? 'it is the donor’s own measure' : 'they are the donor’s own measures'}.`, untyped.length && `${listed(untyped.map(a => a.id))}, because you have not chosen the kind of action under Findings.`, empty.length && `${listed(empty.map(f => f.id))}, because there is no recommendation yet.`].filter(Boolean) as string[];

  const make = async (kind: 'docx' | 'pdf') => { setMaking(kind); setErr('');
    try { const o = { until, unanswered }, b = kind === 'docx' ? await (await import('../word/make')).responseDocx(c, logo, o) : await (await import('../respond/pdf')).responsePdf(c, logo, o);
      download(new Blob([b as BlobPart], { type: kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `Management_response_${(c.partner.acronym || c.partner.name || 'partner').replace(/[^\w-]+/g, '_').slice(0, 40)}.${kind}`);
    } catch { setErr('The file could not be made. Reload the page and try again.'); } setMaking(''); };
  const read = async (list: FileList | null) => { const files = [...(list ?? [])]; if (!files.length) return; setBusy(true); setErr('');
    try { const { readReply, Unreadable } = await import('../respond/open');
      for (const f of files) { const card: Card = { id: uid('m'), name: f.name, reply: null, why: '', on: {}, edits: {}, by: '', date: '', doc: true };
        try { card.reply = await readReply(f); card.by = card.reply.by; card.date = dateOf(card.reply.on)?.iso ?? ''; } catch (e) { card.why = e instanceof Unreadable ? e.message : 'This file could not be read.'; }
        set(x => [...x, card]); }
    } catch { setErr('The reader could not start. Reload the page and try again.'); } setBusy(false); if (pick.current) pick.current.value = ''; };

  return <>
    <Panel title="1. Ask the partner for a response">
      <p>The form shows each finding and recommendation. The partner fills in whether they agree, what they will do, who is responsible, by when, and what will show that it is done.</p>
      {left.length > 0 && <div className="notice"><b>Not in the form:</b> {left.join(' ')}</div>}
      {count > 0 ? <><div className="grid2"><Field label="Answer needed by (optional)" hint="Printed in the form"><Text type="date" value={until} onChange={setUntil} /></Field></div>
        {some && <div className="gap"><Check checked={onlyNew} onChange={setOnlyNew} label={`Only the ${all.length - answered} not answered yet`} /></div>}
        <div className="row gap"><Btn kind="primary" disabled={!!making} onClick={() => make('docx')}>{making === 'docx' ? 'Making the file…' : 'Response form (Word)'}</Btn><Btn kind="primary" disabled={!!making} onClick={() => make('pdf')}>{making === 'pdf' ? 'Making the file…' : 'Response form (PDF)'}</Btn><span className="small soft">{count} {count === 1 ? 'recommendation' : 'recommendations'}</span></div>
        <p className="small soft gap">Read the file before you send it. Take out anything that could identify a whistleblower or a survivor, or warn someone under suspicion.</p></> : <p className="small soft">There is no open recommendation for the partner.</p>}
    </Panel>
    <Panel title="2. Upload the partner's answers">
      <p className="soft">Choose the form that came back, as Word or PDF. You check every answer before it goes into the action plan.</p>
      <input ref={pick} type="file" className="file" accept=".docx,.pdf,application/pdf" multiple disabled={busy || c.status === 'final'} aria-label="Returned response forms" onChange={e => read(e.target.files)} />
      {busy && <p className="small gap" role="status">Reading the answers…</p>}{err && <div className="notice bad gap" role="alert">{err}</div>}
      <p className="small soft gap">The file is read here in your browser. It is not sent anywhere, and Lod does not keep it.</p>
    </Panel>
    {cards.map(k => k.reply ? <Review key={k.id} c={c} up={up} k={k} r={k.reply} edit={f => set(x => x.map(y => y.id === k.id ? f(y) : y))} drop={() => set(x => x.filter(y => y.id !== k.id))} />
      : <div key={k.id} className="notice bad" role="alert"><b>{k.name}</b><br />{k.why} <Btn small onClick={() => set(x => x.filter(y => y.id !== k.id))}>OK</Btn></div>)}
  </>;
}

function Review({ c, up, k, r, edit, drop }: { c: Case; up: ViewProps['up']; k: Card; r: Reply; edit: (f: (k: Card) => Card) => void; drop: () => void }) {
  const today = new Date().toISOString().slice(0, 10), mine = partnerPlan(c).rows.map(x => x.a), foreign = !!r.ref && r.ref !== c.id;
  const rows = r.answers.filter(x => !blank(x)).flatMap(x => { const a = mine.find(y => y.id === x.id); if (!a) return []; const m: Answer = { ...x, ...k.edits[x.id] }, dup = already(a, m), notes = remarks(c, a, m, today), clash = !!a.response?.view && !dup;
    // A second answer, or an answer to something else than what Lod now recommends, is not taken over without a decision.
    return [{ a, m, dup, notes, clash, on: !dup && (k.on[x.id] ?? !(clash || foreign || notes[0]?.startsWith('You have changed'))) }]; });
  const none = r.answers.filter(x => blank(x) && mine.some(a => a.id === x.id)).map(x => x.id), strange = r.answers.filter(x => !blank(x) && !mine.some(a => a.id === x.id)).map(x => x.id), take = rows.filter(x => x.on), title = `Management response${k.date ? ` ${k.date}` : ''}`;
  const put = (id: string, p: Partial<Answer>) => edit(x => ({ ...x, edits: { ...x.edits, [id]: { ...x.edits[id], ...p } } }));
  const apply = () => { let said = ''; const run = (x: Case) => { said = applyAnswers(x, take.map(t => t.m), { by: k.by, on: k.date }, k.doc ? title : ''); }; run(structuredClone(c)); up(run, `Management response read from ${k.name}: ${said}`, `${take.length} ${take.length === 1 ? 'answer' : 'answers'} added to the action plan`); drop(); };
  return <section className="panel read">
    <div className="spread"><h3>Answers from {c.partner.name || 'the partner'}</h3><Btn small onClick={drop}>Discard</Btn></div>
    <p className="small soft">{k.name}</p>
    {foreign && <div className="notice bad"><b>This form was made from another assessment.</b> Nothing is ticked. Check that it is the right partner and the right review.</div>}
    {strange.length > 0 && <div className="notice">{listed(strange)} {strange.length === 1 ? 'is not a recommendation' : 'are not recommendations'} to the partner in this assessment, so {strange.length === 1 ? 'the answer is' : 'the answers are'} left out.</div>}
    {none.length > 0 && <div className="notice"><b>Not answered:</b> {listed(none)}.</div>}
    <div className="grid2"><Field label="Answered by"><Text value={k.by} placeholder="Name and function" onChange={v => edit(x => ({ ...x, by: v }))} /></Field><Field label="Date of the answer" hint={r.on && !dateOf(r.on)?.sure ? `Written as “${r.on}”` : undefined}><Text type="date" value={k.date} onChange={v => edit(x => ({ ...x, date: v }))} /></Field></div>
    {rows.length > 0 && <h4>Answers ({take.length} of {rows.length})</h4>}
    {rows.map(({ a, m, dup, notes, clash, on }) => <Line key={a.id} a={a} m={m} dup={dup} notes={notes} clash={clash} on={on} locked={c.status === 'final'} tick={v => edit(x => ({ ...x, on: { ...x.on, [a.id]: v } }))} put={p => put(a.id, p)} />)}
    {rows.length > 0 && <><div className="gap"><Check checked={k.doc} onChange={v => edit(x => ({ ...x, doc: v }))} label={`Add “${title}” to the list of documents`} /></div>
      <div className="finish"><EditBtn kind="primary" disabled={!take.length} onClick={apply}>{`Add ${take.length} ${take.length === 1 ? 'answer' : 'answers'} to the action plan`}</EditBtn></div></>}
  </section>;
}

function Line({ a, m, dup, notes, clash, on, locked, tick, put }: { a: Action; m: Answer; dup: boolean; notes: string[]; clash: boolean; on: boolean; locked: boolean; tick: (v: boolean) => void; put: (p: Partial<Answer>) => void }) {
  const v = viewOf(m.view), was = given(a), before = (key: typeof FIELDS[number]['key']) => { const old = key === 'owner' ? a.owner : key === 'due' ? dueOf(a) : key === 'proof' ? a.proof ?? '' : was[key]; const now = key === 'due' ? dateOf(m.due)?.iso ?? '' : m[key]; return old && now && old !== now ? `${a.response?.view ? 'Before' : 'You proposed'}: ${old}` : ''; };
  return <div className={'pickline' + (dup ? ' off' : '')}><input type="checkbox" aria-label={`Add the answer to ${a.id}`} checked={on} disabled={dup || locked} onChange={e => tick(e.target.checked)} />
    <Fold start={!dup && notes.length > 0} head={<><span className="mono soft">{a.id}</span><b>{a.text}</b>{v ? <Pill tone={TONE[v]}>{RESPONSES.find(x => x.value === v)!.label}</Pill> : <Pill tone="warn">No response</Pill>}{dup && <Pill tone="neutral">Already in Lod</Pill>}{clash && <Pill tone="info">Replaces an answer</Pill>}{!dup && notes.length > 0 && <Pill tone="warn">Check</Pill>}<span className="small soft">{[m.owner, dateOf(m.due)?.iso].filter(Boolean).join(' · ')}</span></>}><div className="stack">
      {!dup && notes.length > 0 && <ul className="small">{notes.map(n => <li key={n}>{n}</li>)}</ul>}
      {clash && <p className="small soft">Lod already has an answer: {responseLabel(a)}{a.response!.date && `, ${a.response!.date}`}. Tick the box to replace it.</p>}
      <div className="field"><span>Response</span><Seg aria={`Response to ${a.id}`} value={v} onChange={x => put({ view: RESPONSES.find(y => y.value === x)?.label ?? '' })} options={RESPONSES} /></div>
      <dl className="reply">{FIELDS.filter(f => f.key !== 'view' && f.key !== 'due' && m[f.key]).map(f => <div key={f.key}><dt>{f.label}</dt><dd>{m[f.key]}{before(f.key) && <small>{before(f.key)}</small>}</dd></div>)}</dl>
      <div className="grid2"><Field label="Deadline" hint={before('due') || undefined}><Text type="date" value={dateOf(m.due)?.iso ?? ''} onChange={x => put({ due: x })} /></Field></div></div></Fold></div>;
}
