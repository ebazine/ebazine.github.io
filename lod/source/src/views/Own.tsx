import { useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { OWN_LABEL, ownCount, ownGaps, ownQuestions, ownUsed, topicsOf, OWN } from '../engine/own';
import { uid } from '../engine/newCase';
import type { Case, OwnAnswer } from '../engine/types';
import { useLogo } from '../logo';
import { dateOf, norm } from '../respond/form';
import { applySelf, factRows, given, preset, type FactKey, type SelfReply } from '../respond/self';
import { download } from '../store';
import { Btn, Check, EditBtn, Empty, Field, More, Panel, Pill, Text } from '../ui/kit';

/** A returned form under review. It lives only in memory; the file itself is never kept. */
interface Card { id: string; name: string; reply: SelfReply | null; why: string; on: Partial<Record<FactKey, boolean>>; by: string; date: string; doc: boolean; sure: boolean }
let saved: { owner: string; cards: Card[] } = { owner: '', cards: [] };
const TONE = { yes: 'good', part: 'warn', no: 'bad', na: 'neutral', '': 'neutral' } as const;
const TITLE = Object.fromEntries(OWN.map(q => [q.id, q.q]));
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The partner answers basic questions itself, before the review. */
export function Own({ c, ev, up, go }: ViewProps) {
  const logo = useLogo(), [until, setUntil] = useState(''), [making, setMaking] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), pick = useRef<HTMLInputElement>(null);
  const [cards, setCards] = useState<Card[]>(() => saved.owner === c.id ? saved.cards : []), set = (f: (x: Card[]) => Card[]) => setCards(x => { const y = f(x); saved = { owner: c.id, cards: y }; return y; });
  if (!ownUsed(c)) return <><h1>Self-assessment</h1><Empty title="Not used here">The self-assessment is for full appraisals and amendments.{c.own && ' The answers you added are kept, and come back if you change the type of assessment.'}</Empty></>;
  const n = ownQuestions(c).length;
  const make = async (kind: 'docx' | 'pdf') => { setMaking(kind); setErr('');
    try { const b = kind === 'docx' ? await (await import('../word/make')).selfDocx(c, logo, { until }) : await (await import('../respond/pdf')).selfPdf(c, logo, { until });
      download(new Blob([b as BlobPart], { type: kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `Self-assessment_${(c.partner.acronym || c.partner.name || 'partner').replace(/[^\w-]+/g, '_').slice(0, 40)}.${kind}`);
    } catch { setErr('The file could not be made. Reload the page and try again.'); } setMaking(''); };
  const read = async (list: FileList | null) => { const files = [...(list ?? [])]; if (!files.length) return; setBusy(true); setErr('');
    try { const { readSelf, Unreadable } = await import('../respond/open');
      for (const f of files) { const k: Card = { id: uid('o'), name: f.name, reply: null, why: '', on: {}, by: '', date: '', doc: true, sure: false };
        try { k.reply = await readSelf(f); k.by = k.reply.by; k.date = dateOf(k.reply.on)?.iso ?? ''; } catch (e) { k.why = e instanceof Unreadable ? e.message : 'This file could not be read.'; }
        set(x => [...x, k]); }
    } catch { setErr('The reader could not start. Reload the page and try again.'); } setBusy(false); if (pick.current) pick.current.value = ''; };
  return <>
    <h1>Self-assessment</h1>
    <p className="lead">The partner answers basic questions about itself. You see where to start, and where its picture differs from yours.</p>
    <Panel title="1. Send the form to the partner">
      <p>It asks for facts about the organisation, its posts, vacancies and capacity, and {many(n, 'question')} to answer with yes, partly or no. For each one the partner says how it works and names a document that shows it.</p>
      <div className="grid2"><Field label="Answer needed by (optional)" hint="Printed in the form"><Text type="date" value={until} onChange={setUntil} /></Field></div>
      <div className="row gap"><Btn kind="primary" disabled={!!making} onClick={() => make('docx')}>{making === 'docx' ? 'Making the file…' : 'Self-assessment form (Word)'}</Btn><Btn kind="primary" disabled={!!making} onClick={() => make('pdf')}>{making === 'pdf' ? 'Making the file…' : 'Self-assessment form (PDF)'}</Btn></div>
      <p className="small soft gap">The name, type, legal form, country and registration number are filled in if you have entered them. Your own notes and ratings are never in the form.</p>
    </Panel>
    <Panel title="2. Upload what comes back">
      <p className="soft">Choose the form as Word or PDF. You see the answers before anything is added.</p>
      <input ref={pick} type="file" className="file" accept=".docx,.pdf,application/pdf" multiple disabled={busy || c.status === 'final'} aria-label="Returned self-assessment forms" onChange={e => read(e.target.files)} />
      {busy && <p className="small gap" role="status">Reading the answers…</p>}{err && <div className="notice bad gap" role="alert">{err}</div>}
      <p className="small soft gap">The file is read here in your browser. It is not sent anywhere, and Lod does not keep it.</p>
    </Panel>
    {cards.map(k => { const drop = () => set(x => x.filter(y => y.id !== k.id)); return k.reply ? <Review key={k.id} c={c} up={up} k={k} r={k.reply} edit={p => set(x => x.map(y => y.id === k.id ? { ...y, ...p } : y))} drop={drop} /> : <div key={k.id} className="notice bad" role="alert"><b>{k.name}</b><br />{k.why} <Btn small onClick={drop}>OK</Btn></div>; })}
    {c.own && <Result c={c} ev={ev} go={go} up={up} />}
  </>;
}

function Review({ c, up, k, r, edit, drop }: { c: Case; up: ViewProps['up']; k: Card; r: SelfReply; edit: (p: Partial<Card>) => void; drop: () => void }) {
  const other = r.ref && r.ref !== c.id ? 'This form was made from another assessment.' : r.facts.name && c.partner.name && norm(r.facts.name) !== norm(c.partner.name) && !norm(r.facts.name).includes(norm(c.partner.name)) && !norm(c.partner.name).includes(norm(r.facts.name)) ? `The form is from “${r.facts.name}”, but this assessment is about “${c.partner.name}”.` : '';
  const rows = factRows(c, r), list = given(r), blank = r.answers.length - list.length, on = (x: typeof rows[number]) => !!x.put && !x.same && (k.on[x.key] ?? (preset(x) && !other)), take = rows.filter(on), ok = (!other || k.sure) && (list.length > 0 || take.length > 0 || !!r.facts.improve || !!r.facts.stopped);
  const title = `Self-assessment by the partner${k.date ? ` ${k.date}` : ''}`, replaces = list.filter(a => c.own?.answers[a.id]).length;
  const apply = () => { const run = (x: Case) => applySelf(x, r, take.map(t => t.key), { by: k.by, on: k.date }, k.doc ? title : ''); const said = run(structuredClone(c)); up(run, `Self-assessment read from ${k.name}: ${said}`, 'Self-assessment added'); drop(); };
  return <section className="panel read">
    <div className="spread"><h3>Self-assessment from {r.facts.name || c.partner.name || 'the partner'}</h3><Btn small onClick={drop}>Discard</Btn></div>
    <p className="small soft">{k.name}</p>
    {other && <div className="notice bad"><b>{other}</b> Nothing is ticked.<div className="gap"><Check checked={k.sure} onChange={v => edit({ sure: v })} label="It is the right partner" /></div></div>}
    <div className="grid2"><Field label="Answered by"><Text value={k.by} placeholder="Name and function" onChange={v => edit({ by: v })} /></Field><Field label="Date of the answer" hint={r.on && !dateOf(r.on)?.sure ? `Written as “${r.on}”` : undefined}><Text type="date" value={k.date} onChange={v => edit({ date: v })} /></Field></div>
    {rows.length > 0 && <><h4>Facts about the partner</h4><p className="small soft">Tick what you want to take over. What you have entered already is replaced only if you tick it.</p>
      {rows.map(x => <div key={x.key} className="ownfact"><Check checked={on(x)} onChange={v => x.put && !x.same && edit({ on: { ...k.on, [x.key]: v } })} label={<><b>{x.label}:</b> {x.said}</>} />
        <div className="small soft">{[x.same ? 'Already in Lod.' : x.now && `You have: ${x.now}.`, !x.same && x.note].filter(Boolean).join(' ')}</div></div>)}</>}
    <h4>{many(list.length, 'answer')}</h4>
    <p className="small soft">{[blank > 0 && `${many(blank, 'question')} not answered.`, replaces > 0 && `${replaces} of the answers ${replaces === 1 ? 'replaces an earlier one' : 'replace earlier ones'}.`, 'They are shown beside the controls. They never set a rating.'].filter(Boolean).join(' ')}</p>
    <Answers list={Object.fromEntries(list.map(a => [a.id, a]))} />
    {(r.facts.stopped || r.facts.improve) && <Finally stopped={r.facts.stopped ?? ''} improve={r.facts.improve ?? ''} />}
    <div className="gap"><Check checked={k.doc} onChange={v => edit({ doc: v })} label={`Add “${title}” to the list of documents`} /></div>
    <div className="finish"><EditBtn kind="primary" disabled={!ok} onClick={apply}>Add the self-assessment</EditBtn></div>
  </section>;
}

const Finally = ({ stopped, improve }: { stopped: string; improve: string }) => <dl className="reply">{stopped && <div><dt>Money claimed back by a donor</dt><dd>{stopped}</dd></div>}{improve && <div><dt>What to improve</dt><dd>{improve}</dd></div>}</dl>;

function Answers({ list, go }: { list: Record<string, OwnAnswer>; go?: ViewProps['go'] }) {
  return <>{topicsOf(OWN.filter(q => list[q.id])).map(t => { const v = t.list.map(q => list[q.id].v), short = (['yes', 'part', 'no', 'na', ''] as const).map(x => [v.filter(y => y === x).length, OWN_LABEL[x].toLowerCase()] as const).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ');
    return <More key={t.code} label={`${t.name}: ${short}`}><ul className="ownlist">{t.list.map(q => { const a = list[q.id]; return <li key={q.id}><div><span className="mono soft">{q.id}</span> {go ? <button className="link" onClick={() => go('controls', q.id)}>{q.q}</button> : q.q}{(a.text || a.doc) && <p className="small">{a.text}{a.text && a.doc && <br />}{a.doc && <span className="soft">Document: {a.doc}</span>}</p>}</div><Pill tone={TONE[a.v]}>{OWN_LABEL[a.v]}</Pill></li>; })}</ul></More>; })}</>;
}

function Result({ c, ev, go, up }: Pick<ViewProps, 'c' | 'ev' | 'go' | 'up'>) {
  const own = c.own!, n = ownCount(c), gaps = ownGaps(c, ev), docs = Object.entries(own.answers).filter(([, a]) => a.doc), [copied, setCopied] = useState(false);
  const say = [n.yes && `${n.yes} yes`, n.part && `${n.part} partly`, n.no && `${n.no} no`, n.na && `${n.na} not applicable`].filter(Boolean).join(', ');
  return <Panel title="3. What the partner says" right={<EditBtn small onClick={() => up(x => { delete x.own; }, 'Self-assessment removed', 'Self-assessment removed')}>Remove</EditBtn>}>
    <p>{[own.by && `Answered by ${own.by}`, own.on].filter(Boolean).join(', ')}{(own.by || own.on) && '. '}{say && `${say}.`}</p>
    {gaps.length > 0 ? <><h3>Where to look</h3>{gaps.map(g => <div key={g.text}><p className="gap"><b>{g.text}:</b></p><ul className="lines boxed">{g.ids.map(id => <li key={id}><button onClick={() => go('controls', id)}><span>{id} {TITLE[id]}</span><span className="soft nowrap">Go →</span></button></li>)}</ul></div>)}</> : <p>Nothing in the answers points to a gap, and nothing differs from your ratings so far.</p>}
    <Finally stopped={own.stopped} improve={own.improve} />
    <h3>All answers</h3><Answers list={own.answers} go={go} />
    {docs.length > 0 && <More label={`Documents to ask for (${docs.length})`}><ul>{docs.map(([id, a]) => <li key={id}>{a.doc} <span className="soft small">({id})</span></li>)}</ul><Btn small onClick={() => { navigator.clipboard?.writeText(docs.map(([id, a]) => `${id}: ${a.doc}`).join('\n')).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy the list'}</Btn></More>}
  </Panel>;
}
