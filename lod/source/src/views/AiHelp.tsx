import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { applyProposals, batches, cite, merge, readReply, SCHEMA, SYSTEM, taskOf, topicsOf, type Proposal, type Topic } from '../ai/ask';
import { fromText, hide, labelOf, readDoc, type Doc } from '../ai/docs';
import { nameWords, plainPlace, TALK_SCHEMA, TALK_SYSTEM, talkTitles, talkTopics, topicsFor, type Talk } from '../ai/interviews';
import { finder } from '../ai/places';
import { kindFor, label, modelFor, storage, suggest, TASKS, type AiTask } from '../ai/models';
import { AiError, ask, models, serviceOf, SERVICES, type ServiceId } from '../ai/services';
import { loadAi, saveAi, type AiSettings } from '../ai/settings';
import { unsaved } from '../ai/unsaved';
import { VERDICTS } from '../engine/deep';
import { ORG_TYPES, orgLabel, orgType } from '../engine/dac';
import { newQuestions } from '../engine/library';
import { MoveOn } from './MoveOn';
import { Area, Btn, Check, EditBtn, Empty, Field, fmtN, Fold, Meter, More, Panel, Pill, Select, Text } from '../ui/kit';

const n = (x: number, one: string, many = one + 's') => `${fmtN(x)} ${x === 1 ? one : many}`;
const wordsIn = (d: Doc) => { const w = d.parts.reduce((s, p) => s + p.text.length, 0) / 6, step = w < 300 ? 10 : 100; return Math.max(step, Math.round(w / step) * step); };
const tokens = (chars: number) => Math.ceil(chars / 4 / 1000) * 1000;

export const AiBack = ({ go }: Pick<ViewProps, 'go'>) => <button className="link back" onClick={() => go('ai')}>← AI help</button>;
export function AiHelp(p: ViewProps) {
  return newQuestions(p.c) || p.c.status === 'final' ? <Reader {...p} /> : <><AiBack go={p.go} /><h1>AI help</h1><MoveOn c={p.c} up={p.up} need="AI can draft answers only to the present questions." /></>;
}

function Reader({ c, ev, up, go, sub, mode }: ViewProps) {
  // The same page reads manuals, which show the rules, and interview notes, which show what people say they do.
  const talk = sub === 'interviews', task: AiTask = talk ? 'interviews' : 'manuals', system = talk ? TALK_SYSTEM : SYSTEM, schema = talk ? TALK_SCHEMA : SCHEMA;
  const [files, setFiles] = useState<Doc[]>([]), [talks, setTalks] = useState<Record<string, Talk>>({}), [paste, setPaste] = useState('');
  const who = (d: Doc): Talk => talks[d.name] ?? { role: '', date: '', name: '' };
  const docs = useMemo(() => { if (!talk) return files; const t = talkTitles(files.map(who)); return files.map((d, i) => ({ ...d, title: t[i] })); }, [files, talks, talk]), setDocs = setFiles;
  const [ai, setAi] = useState<AiSettings | null>(loadAi), [bad, setBad] = useState<string[]>([]);
  const [busy, setBusy] = useState(''), [share, setShare] = useState(0), [running, setRunning] = useState(false);
  const [words, setWords] = useState(''), [numbers, setNumbers] = useState(true), [all, setAll] = useState(talk), [off, setOff] = useState<Record<string, boolean>>({}), [ok, setOk] = useState(false);
  const [found, setFound] = useState<Proposal[]>([]), [on, setOn] = useState<Record<string, boolean>>({}), [failed, setFailed] = useState<{ name: string; ids: string[]; why: string }[]>([]), [sum, setSum] = useState(''), [added, setAdded] = useState('');
  const stop = useRef<AbortController | null>(null), halt = useRef(false), pick = useRef<HTMLInputElement>(null);
  useEffect(() => { halt.current = false; return () => { halt.current = true; stop.current?.abort(); }; }, []);
  // The documents and drafts live on this page only, so ask before they are lost.
  const open = running || found.length > 0;
  useEffect(() => { unsaved.open = open; const f = (e: BeforeUnloadEvent) => { if (unsaved.open) e.preventDefault(); }; if (open) addEventListener('beforeunload', f); return () => { unsaved.open = false; removeEventListener('beforeunload', f); }; }, [open]);

  const model = ai ? modelFor(ai, task) : '';
  const topics = useMemo(() => (talk ? talkTopics : topicsOf)(c, ev, all), [c, ev, all, talk]);
  // Until the person chooses, interviews go only to the topics that the role usually knows about.
  // Opened from a topic, only that topic is ticked.
  const from = topics.find(t => t.id === mode), guess = talk && !from ? topicsFor(files.map(d => who(d).role)) : null, skip = (t: Topic) => off[t.id] ?? (from ? t !== from : !!guess?.size && !guess.has(t.id)), chosen = topics.filter(t => !skip(t));
  const unnamed = talk && files.some(d => !who(d).role.trim() || !who(d).date), fixed = running || talk && found.length > 0;
  const sent = useMemo(() => { const w = [...words.split(/[\n,;]+/), ...(talk ? nameWords(files.map(who)) : [])]; return docs.map(d => ({ ...d, title: hide(d.title, w, numbers), parts: d.parts.map(p => ({ ...p, text: hide(p.text, w, numbers) })) })); }, [docs, words, numbers, talk]);
  const parts = useMemo(() => batches(sent), [sent]), service = ai && serviceOf(ai.service);
  const size = parts.reduce((s, p) => s + p.text.length, 0) * chosen.length + parts.length * chosen.reduce((s, t) => s + taskOf(t).text.length + system.length, 0);

  const read = async (list: FileList | null) => {
    setAdded(''); setBad([]);
    for (const f of [...(list ?? [])]) { setBusy(`Opening ${f.name}…`); setShare(0);
      try { const d = await readDoc(f, (t, s) => { setBusy(`${f.name}: ${t}`); setShare(s); }, () => halt.current); if (!d) break; setDocs(x => [...x.filter(y => y.name !== d.name), d]); setOk(false); }
      catch (e) { setBad(x => [...x, `${f.name}: ${(e as Error)?.constructor?.name && /password|Lod reads|No text|cannot be opened/.test((e as Error).message) ? (e as Error).message : 'This file could not be read.'}`]); } }
    await import('../audit/open').then(m => m.closeRecogniser()).catch(() => undefined); setBusy(''); halt.current = false; if (pick.current) pick.current.value = '';
  };

  const run = async (which: Topic[]) => {
    if (!ai || !service) return; const ctl = stop.current = new AbortController(), look = finder(sent, docs.map(d => d.title)), find = talk ? plainPlace(look) : look, jobs = parts.flatMap((p, i) => which.map(t => ({ p, i, t })));
    let done = 0, lost = 0, got = 0, inTok = 0, outTok = 0; const errors = new Map<string, { name: string; ids: string[]; why: string }>(); let dead = '';
    setRunning(true); setFailed([]); setSum(''); setAdded(''); setShare(0); setBusy(`Asking ${label(model)} about ${which[0].name.toLowerCase()}…`);
    const one = async ({ p, t }: typeof jobs[number]) => { if (dead || ctl.signal.aborted) return; const { text, ids } = taskOf(t);
      try { const r = await ask(ai.service, ai.key, model, { system, documents: p.text, task: text, schema }, ctl.signal); inTok += r.sent; outTok += r.received;
        let x; try { x = readReply(r.text, ids, find); } catch { throw new AiError('The answer did not have the right form. Try this topic again.'); }
        lost += x.lost; got += x.found.length; const fresh = x.found.map(p => talk && (p.item.now || p.item.fixed) ? { ...p, keep: true } : p); setFound(old => merge(old, fresh, talk)); }
      catch (e) { if (ctl.signal.aborted) return; const why = e instanceof AiError ? e.message : 'Something went wrong. Try this topic again.'; if (e instanceof AiError && e.stop) dead = why; else errors.set(t.id, { name: t.name, ids: [t.id], why }); }
      done++; setShare(done / jobs.length); setBusy(`${done} of ${n(jobs.length, 'request')} answered`); };
    // The first request of each part goes alone, so that the service can store the documents and reuse them for the rest.
    for (let i = 0; i < parts.length; i++) { const mine = jobs.filter(j => j.i === i); await one(mine[0]); const rest = mine.slice(1); await Promise.all([0, 1].map(async () => { for (let j; (j = rest.shift());) await one(j); })); }
    setFailed([...(dead ? [{ name: 'Stopped', ids: [], why: dead }] : []), ...errors.values()]); setBusy(''); setRunning(false);
    setSum(`${ctl.signal.aborted ? 'Stopped. ' : ''}${service.name} drafted ${n(got, 'answer')}.${lost ? ` Lod left out ${n(lost, 'more', 'more')}, because the quote is not in the ${talk ? 'notes' : 'documents'}.` : ''}${inTok ? ` Used ${fmtN(inTok)} tokens in and ${fmtN(outTok)} out.` : ''}`);
  };

  const rename = (d: Doc, title: string) => { setDocs(x => x.map(y => y === d ? { ...y, title } : y)); setFound(x => x.map(p => ({ ...p, sources: p.sources.map(s => s.doc === d.title ? { ...s, doc: title } : s) }))); setOk(false); };
  const edit = (id: string, p: Partial<Proposal>) => setFound(x => x.map(y => y.item.id === id ? { ...y, ...p } : y));
  const take = found.filter(p => on[p.item.id] && p.answer.trim());
  const apply = () => { const count = take.length; up(x => applyProposals(x, take, { service: service!.name, model: model }, talk ? Object.fromEntries(docs.map(d => [d.title, { role: who(d).role.trim(), date: who(d).date }])) : undefined), `${n(count, 'answer')} drafted by AI (${service!.name}, ${model})${talk ? ' from interview notes' : ''} and accepted by the controller`, `${n(count, 'answer')} added`);
    setFound(x => x.filter(p => !take.includes(p))); setOn({}); setAdded(`${n(count, 'answer')} added. ${talk ? 'Controls are marked “The partner told me”, which limits the rating until you have seen proof. What the rules say still needs your answer, or a manual.' : 'For each control, still say what you saw and whether people follow the rule.'}`); };

  if (c.status === 'final') return <><h1>AI help</h1><Empty title="This assessment is final">AI help cannot change it.</Empty></>;
  const stopBtn = <Btn onClick={() => { halt.current = true; stop.current?.abort(); setBusy('Stopping…'); }}>Stop</Btn>, groups = [...new Set(found.map(p => p.item.topic))].map(id => ({ id, list: found.filter(p => p.item.topic === id) })), names = Object.fromEntries((talk ? talkTopics : topicsOf)(c, ev, true).map(t => [t.id, t.name]));
  return <div className="ai">
    <AiBack go={go} />
    <h1>{talk ? 'Read interview notes' : 'Read manuals and policies'}</h1>
    <p className="lead">{talk ? 'AI drafts answers to the control questions from your notes. You check every draft before it is added.' : "AI drafts answers from the partner's manuals and guidelines. You check every draft before it is added."}</p>
    <div className="notice"><b>Only AI help sends anything.</b> The text of the documents you choose goes to the service you choose, under your own account with it. {talk ? 'Nothing else from the assessment is sent. Never use notes that could identify a whistleblower or a survivor. Report suspected fraud or abuse through your own channels, not here.' : 'Your own answers and notes are not sent. Never use documents that could identify a whistleblower or a survivor.'}</div>

    <Connect task={task} ai={ai} disabled={running} set={s => { saveAi(s); setAi(s); setOk(false); }} />

    <Panel title={talk ? '2. Add your interview notes' : '2. Choose the documents'}>
      <p className="soft">{talk ? 'One file for each interview, as Word (.docx), PDF or text. Notes or a transcript both work. They must be typed, because Lod cannot read handwriting.' : 'Manuals, policies, guidelines or statutes, as PDF, Word (.docx), text or scans. They are read here first. Scans must be in English.'}</p>
      <div className="row"><input ref={pick} type="file" className="file" multiple disabled={!!busy || fixed} aria-label={talk ? 'Interview notes' : 'Manuals and guidelines'} accept=".pdf,.docx,.txt,.md,application/pdf,image/*" onChange={e => read(e.target.files)} />{busy && !running && stopBtn}</div>
      {busy && !running && <div className="gap" role="status"><p className="small">{busy}</p><Meter value={share} /></div>}
      {talk && <More label="Paste notes instead"><div className="stack"><Field label="Notes from one interview"><Area rows={6} value={paste} onChange={setPaste} /></Field><div className="row"><Btn disabled={paste.trim().length < 60 || fixed} onClick={() => { let k = 1; while (files.some(d => d.name === `Pasted notes ${k}`)) k++; setFiles(x => [...x, { name: `Pasted notes ${k}`, title: '', scanned: 0, parts: fromText(paste).map((p, i) => ({ id: String(i + 1), ...p })) }]); setPaste(''); setOk(false); setAdded(''); }}>Add these notes</Btn></div></div></More>}
      {bad.map(b => <div key={b} className="notice bad gap" role="alert">{b}</div>)}
      {docs.map((d, i) => <div key={d.name} className="ai-doc"><div className="stack">{talk ? <TalkFields t={who(d)} disabled={fixed} set={p => { setTalks(x => ({ ...x, [d.name]: { ...who(d), ...p } })); setOk(false); }} /> : <Field label="Title of the document" hint="The notes and reports quote this title. Correct it if needed."><Text value={d.title} bad={!d.title.trim()} onChange={v => rename(d, v)} /></Field>}<Fold head={<><b>{d.name}</b><span className="small soft">{n(d.parts.length, talk && !/\.pdf$/i.test(d.name) ? 'part' : /\.docx$/i.test(d.name) ? 'section' : /\.(txt|md|csv)$/i.test(d.name) ? 'part' : 'page')}, about {n(wordsIn(d), 'word')}{d.scanned > 0 && ', scanned'}</span></>}>
        <p className="small soft">This is exactly the text that is sent.</p><pre className="ai-text" tabIndex={0}>{sent[i].parts.map(p => `[${labelOf(p)}]\n${p.text}`).join('\n\n')}</pre></Fold></div><Btn small disabled={fixed} onClick={() => { setDocs(x => x.filter(y => y.name !== d.name)); setOk(false); }}>Remove</Btn></div>)}
      {docs.length > 0 && <More label={talk ? 'Hide more names and numbers' : 'Hide names and numbers before sending'}><div className="stack">
        <Check checked={numbers} onChange={v => { setNumbers(v); setOk(false); }} label={<span>Hide e-mail addresses, phone numbers, account numbers and other long numbers</span>} />
        <Field label="Words to hide" hint="Such as people's names. One on each line, or with commas between them. Open a document above to see the result."><Area rows={3} value={words} onChange={v => { setWords(v); setOk(false); }} /></Field></div></More>}
    </Panel>

    <Panel title="3. Choose what to fill in">
      {from && <p className="soft">You came from <b>{from.name}</b>, so only that topic is ticked. Tick more if the {talk ? 'notes' : 'documents'} cover them.</p>}
      {talk && !from && <p className="soft">{guess?.size ? 'Lod has ticked the topics that these people usually know about. Change them as you like.' : 'When you have written who you spoke to, Lod ticks the topics they usually know about.'}</p>}
      <div className="checks-col two">{topics.map(t => <Check key={t.id} checked={!skip(t)} onChange={v => { setOff(x => ({ ...x, [t.id]: !v })); setOk(false); }} label={<span>{t.name} <span className="small soft">({t.items.length})</span></span>} />)}</div>
      {!topics.length && <p className="soft">Everything has an answer already.</p>}
      <div className="row gap"><Btn small onClick={() => { setOff(Object.fromEntries(topics.map(t => [t.id, false]))); setOk(false); }}>Tick all</Btn><Btn small onClick={() => { setOff(Object.fromEntries(topics.map(t => [t.id, true]))); setOk(false); }}>Tick none</Btn></div>
      <div className="gap"><Check checked={all} onChange={v => { setAll(v); setOk(false); }} label={<span>{talk ? 'Include questions that already have an answer, so that you can compare what people say with the manuals. Your answer stays unless you choose to replace it.' : 'Include questions that already have an answer. Nothing changes unless you accept it.'}</span>} /></div>
    </Panel>

    <Panel title="4. Send and wait for the drafts">
      {!ai || !docs.length || unnamed || !chosen.length ? <p className="soft">{!ai ? 'Connect to a service first.' : !docs.length ? talk ? 'Add notes from at least one interview first.' : 'Choose at least one document first.' : unnamed ? 'Write the role and the date for each interview first.' : 'Tick at least one topic first.'}</p> : <>
        <p>{talk ? `Notes from ${n(docs.length, 'interview')}` : n(docs.length, 'document')} and {n(chosen.reduce((s, t) => s + t.items.length, 0), 'question')} go to <b>{service!.company}</b> ({service!.host}), to be read by <b>{label(model)}</b>, in {n(parts.length * chosen.length, 'request')}, one for each topic{parts.length > 1 ? ` and each of ${parts.length} parts of the ${talk ? 'notes' : 'documents'}` : ''}. That is about {fmtN(tokens(size))} tokens in all, which {service!.company} charges to your account. Fewer topics{talk ? '' : ' or documents'} cost less.</p>
        <Check checked={ok} onChange={setOk} label={<span>{talk ? <>I may send these notes to {service!.company}. My employer's rules, the data protection rules and what I told the people I interviewed allow it.</> : <>I may send these documents to {service!.company}. The partner, my employer's rules and the data protection rules allow it.</>}</span>} />
        <div className="row gap"><Btn kind="primary" disabled={!ok || !model || running || !!busy || docs.some(d => !d.title.trim())} onClick={() => run(chosen)}>Send to {service!.name}</Btn>{running && stopBtn}</div></>}
      {running && <div className="gap" role="status"><p className="small">{busy}{share === 0 && ' The first answer can take a few minutes.'}</p><Meter value={share} /></div>}
      {sum && <p className="gap" role="status">{sum}</p>}
      {failed.map(f => <div key={f.name} className="notice bad gap" role="alert"><b>{f.name}</b><br />{f.why}{f.ids.length > 0 && <> <Btn small disabled={running || !ok} onClick={() => run(chosen.filter(t => f.ids.includes(t.id)))}>Try again</Btn></>}</div>)}
      {added && <div className="notice info gap" role="status">{added} <Btn small onClick={() => go('controls', from?.id === 'basics' ? undefined : mode)}>Go to the questions</Btn></div>}
    </Panel>

    {found.length > 0 && <section className="panel read"><h2>5. Check the drafts</h2>
      <p className="soft">Read the quote, change the answer if you disagree, and tick what you accept. {talk ? 'Lod has checked that each quote is in your notes, but not that it is true. What someone says is not proof, so ask to see an example.' : 'Lod has checked that each quote is in the document, but not that it proves the answer. A manual shows the rule, not whether people follow it.'}</p>
      {groups.map(g => { const every = g.list.every(p => on[p.item.id]); return <div key={g.id}><div className="spread"><h4>{names[g.id]} ({g.list.length})</h4><Btn small onClick={() => setOn(x => ({ ...x, ...Object.fromEntries(g.list.map(p => [p.item.id, !every])) }))}>{every ? 'Tick none' : 'Tick all'}</Btn></div>
        {g.list.map(p => { const { item } = p, id = item.id, say = item.kind === 'q' ? VERDICTS.find(v => v.value === p.answer)?.label : item.kind === 'c' ? `Level ${p.answer}` : item.field === 'type' ? orgLabel(p.answer) : p.answer;
          return <div key={id} className={'pickline' + (on[id] ? '' : ' off')}><input type="checkbox" aria-label={`Accept: ${item.title}`} checked={!!on[id]} onChange={e => setOn(x => ({ ...x, [id]: e.target.checked }))} />
            <Fold head={<><b>{item.title}</b><span className="small"><Pill tone={item.kind === 'f' ? 'neutral' : p.answer === 'good' || Number(p.answer) >= 3 ? 'good' : p.answer === 'part' || p.answer === '2' ? 'warn' : 'bad'}>{say}</Pill>{p.people === 'different' && <> <Pill tone="warn">They disagree</Pill></>}{p.people === 'same' && <> <Pill tone="info">They agree</Pill></>} <span className="soft">{item.practice ? 'What people do. ' : item.kind === 'c' ? 'What the rules say. ' : ''}{p.note}</span></span></>}><div className="stack">
              {p.sources.map((s, i) => <span key={i} className="source">{cite(s)}</span>)}
              {talk && item.fixed ? <p className="small">You have already said what you saw{item.now ? <> and chosen <b>{item.now}</b></> : ''}. That stays. Accepting adds only what was said.</p> : talk && item.now ? <Check checked={!!p.keep} onChange={v => edit(id, { keep: v })} label={<span>Keep the present answer, <b>{item.now}</b>, and add only what was said</span>} /> : item.now && <p className="small">Lod now has <b>{item.field === 'type' ? orgLabel(item.now) : item.now}</b>. Accepting replaces it. Your notes stay.</p>}
              {item.field === 'type' ? <Field label={item.title} hint={orgType(p.answer)?.about}><Select blank={null} value={p.answer} onChange={v => edit(id, { answer: v })} options={ORG_TYPES.map(o => ({ value: o.code, label: `${o.name} (${o.code})`, group: o.group }))} /></Field> : item.kind === 'f' ? <Field label={item.title}><Text value={p.answer} onChange={v => edit(id, { answer: v })} /></Field> : <>
                {!(talk && (item.fixed || p.keep)) && <Field label={item.practice ? 'Level for what people do' : item.kind === 'c' ? 'Level for what the rules say' : 'Answer'}><Select blank={null} value={p.answer} onChange={v => edit(id, { answer: v })} options={item.kind === 'c' ? item.levels!.map((l, i) => ({ value: String(i + 1), label: `${i + 1}. ${l}` })) : VERDICTS.filter(v => v.value !== 'na')} /></Field>}
                <Field label="Note" hint="The sources above are added below your note."><Area rows={3} value={p.note} onChange={v => edit(id, { note: v })} /></Field></>}
            </div></Fold></div>; })}</div>; })}
      <div className="finish"><EditBtn kind="primary" disabled={!take.length || running} onClick={apply}>Add {n(take.length, 'answer')} to the assessment</EditBtn><Btn disabled={running} onClick={() => { if (confirm('Discard all drafts that you have not added?')) { setFound([]); setOn({}); setSum(''); } }}>Discard the rest</Btn></div>
    </section>}
  </div>;
}

function TalkFields({ t, set, disabled }: { t: Talk; set: (p: Partial<Talk>) => void; disabled: boolean }) {
  return <fieldset className="plain" disabled={disabled}><div className="grid2"><Field label="Role of the person" hint="Such as HR officer. Your notes and reports quote it. If the role gives away who it is, use a wider one, such as staff member."><Text value={t.role} bad={!t.role.trim()} onChange={v => set({ role: v })} /></Field>
    <Field label="Date of the interview"><Text type="date" value={t.date} bad={!t.date} onChange={v => set({ date: v })} /></Field></div>
    <Field label="Name, to hide it" hint="Optional. Lod takes the name out of the text before it is sent. The name itself is not sent or saved."><Text value={t.name} onChange={v => set({ name: v })} /></Field></fieldset>;
}

/** The key, and which model does this task. When connected, it takes one line. Without a task it stands alone, on the first page. */
export function Connect({ ai, set, disabled, task }: { ai: AiSettings | null; set: (s: AiSettings | null) => void; disabled: boolean; task?: AiTask }) {
  const [id, setId] = useState<ServiceId>(ai?.service ?? 'claude'), [key, setKey] = useState(''), [keep, setKeep] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const s = serviceOf(ai?.service ?? id);
  const test = async (service: ServiceId, k: string, then: (m: string[]) => void) => { setErr(''); setBusy(true);
    try { const m = await models(service, k, AbortSignal.timeout(60000)); if (!m.length) throw new AiError('This key gives no access to any suitable model.'); then(m); }
    catch (e) { setErr(e instanceof AiError ? e.message : `${serviceOf(service).company} did not answer in time. Try again.`); } setBusy(false); };
  const connect = () => { const k = key.trim(); test(id, k, list => { set({ service: id, key: k, keep, list, picked: {} }); setKey(''); }); };
  const t = task && TASKS[task], options = ai && task ? suggest(ai.service, task, ai.list) : [], model = ai && task ? modelFor(ai, task) : '', other = !!model && !options.some(o => o.id === model), choose = (m: string) => ai && task && set({ ...ai, picked: { ...ai.picked, [task]: m } });
  const inner = <>
    {ai ? <>
      <p><span className="soft">{ai.keep ? 'Your key is saved in this browser until you disconnect.' : 'Your key is forgotten when you close this tab.'}</span></p>
      <div className="row gap"><Btn small disabled={disabled} onClick={() => { setId(ai.service); setErr(''); set(null); }}>Disconnect and forget the key</Btn></div>
    </> : <div className="stack">
      <p className="soft">You do this once. AI help uses your own account with the service.</p>
      <Field label="Service" hint={t ? `For ${t.name}, Lod suggests ${kindFor(id, task!)} here. You can choose another model when you are connected.` : undefined}><Select blank={null} value={id} onChange={v => { setId(v as ServiceId); setErr(''); }} options={SERVICES.map(x => ({ value: x.id, label: `${x.name} (${x.company})` }))} /></Field>
      <p className="small"><b>No key yet?</b> Sign in at <a href={`https://${s.keys}`} target="_blank" rel="noopener noreferrer">{s.keys} ↗</a>, create an API key there, and paste it here. It is not the same as a subscription to the {s.name} app, and {s.company} charges for what you use.</p>
      <Field label="Your API key"><input type="password" autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} /></Field>
      <Check checked={keep} onChange={setKeep} label={<span>Remember the key in this browser. Do not tick this on a shared computer.</span>} />
      <div className="row"><Btn kind="primary" disabled={!key.trim() || busy} onClick={connect}>{busy ? 'Connecting…' : 'Connect'}</Btn></div>
      <p className="small soft">The key goes only to {s.company}. It is never part of an assessment, a saved file or a report.</p>
    </div>}
    {s.note && <div className="notice gap">{s.note}</div>}
    {err && <div className="notice bad gap" role="alert">{err}</div>}
  </>, pick = ai && t && <>
    <h3>Model for this task</h3>
    <p className="soft">For {t.name}. Each task has its own choice. Using <b>{label(model) || 'no model yet'}</b>.</p>
    {options.length > 0 && <div className="choice models" role="group" aria-label="Model">{options.map(o => <button key={o.id} type="button" disabled={disabled} aria-pressed={o.id === model} onClick={() => choose(o.id)}><span className="dot" aria-hidden="true" /><span><span className={'tag' + (o.role === 'best' ? ' best' : '')}>{o.title}</span><b>{label(o.id)}</b><span className="tx">{o.text}</span></span></button>)}</div>}
    {ai.list.length > 0 && !options.length && <p>Lod knows none of the models that your account offers, so it cannot suggest one. Choose from the list.</p>}
    {ai.list.length > 0 ? <More label="Choose another model" open={other}><Field label="All models your account offers" hint="Lod cannot tell whether each of them suits this task. Some may refuse the request."><Select blank={null} value={model} onChange={choose} options={[...new Set([model, ...ai.list])].filter(Boolean).map(m => ({ value: m, label: `${label(m)}${label(m).toLowerCase().replace(/[ .]/g, '-') === m ? '' : ` · ${m}`}` }))} /></Field></More> : <p className="small soft">Lod has not fetched the list of models for your key yet.</p>}
    <div className="row gap"><Btn small disabled={busy || disabled} onClick={() => test(ai.service, ai.key, list => set({ ...ai, list }))}>{busy ? 'Loading…' : ai.list.length ? 'Update the list' : 'Show models and suggestions'}</Btn></div>
    {storage(model) && <p className="small gap">{storage(model)}</p>}
    <p className="small soft gap">The suggestions are Lod's judgement of what the task needs. They are not based on a test of the models against each other.</p>
  </>;
  return ai ? <section className="panel conn"><More label={<><b>Connected to {s.name}</b>{model && <>, using {label(model)}</>}. <span className="chg">Change</span></>} open={!!t && !model}>{pick}<h3>Your key</h3>{inner}</More></section> : <Panel title={`${t ? '1. ' : ''}Connect to an AI service`}>{inner}</Panel>;
}
