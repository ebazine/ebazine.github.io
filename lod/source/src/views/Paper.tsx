import { useMemo, useRef, useState } from 'react';
import { contextNeeded } from '../engine/assess';
import { nav, type ViewProps } from '../App';
import { applyForm, current, problem, type Answers } from '../form/apply';
import type { Scan } from '../form/files';
import { caseTag, deepChoices, formPages, KINDS, PAGE, type Group, type Layout, type Part, type Rect, type Write, TYPES } from '../form/layout';
import { DEEP, DEEP_AREA } from '../engine/deep';
import { CONTROL, CONTROLS, DOMAIN, DOMAINS, newQuestions } from '../engine/library';
import { MoveOn } from './MoveOn';
import { newCase } from '../engine/newCase';
import { steps } from '../engine/steps';
import { evaluate } from '../engine/decide';
import type { Case } from '../engine/types';
import { download, putCase, updateCase, useStore } from '../store';
import { Btn, Check, Field, Fold, Meter, More, Panel, Pill, Seg } from '../ui/kit';

const PARTS: { id: Part; label: string }[] = [{ id: 'basics', label: 'The basics' }, { id: 'gate', label: 'Basic requirements (appraisals)' }, { id: 'context', label: 'Context risk' }, { id: 'controls', label: 'Controls' }, { id: 'budget', label: 'Budget' }, { id: 'finance', label: 'Financial health' }];
const TITLE: Record<string, string> = { cover: 'Cover', basics: 'The basics', docs: 'Documents', gate: 'Basic requirements', context: 'Context risk', budget: 'Budget', finance: 'Financial health' };
const pageTitle = (l: Layout) => { const [id, no] = l.desc.ids; return id === TYPES ? 'The partner and the support' : l.desc.kind === 'deep' ? `${DOMAIN[DEEP_AREA[id].domain].name}: ${DEEP_AREA[id].title}${no === '1' ? '' : `, page ${no}`}` : l.desc.kind === 'controls' ? `Controls ${l.desc.ids.join(', ')}` : TITLE[l.desc.kind]; };
const pageKey = (l: Layout) => l.desc.kind + l.desc.ids.join();
/** The same order as in the printed form: topic by topic, first the controls and then the sub-topics. */
const rank = (l: Layout) => {
  const { kind, ids: [id, no] } = l.desc, topic = (code: string) => 5000 + DOMAINS.findIndex(d => d.code === code) * 10;
  return kind === 'deep' ? topic(DEEP_AREA[id].domain) + 5 + DEEP.indexOf(DEEP_AREA[id]) / 100 + Number(no) / 10000 : kind === 'controls' ? topic(CONTROL[id].domain) + CONTROLS.indexOf(CONTROL[id]) / 100 : KINDS.indexOf(kind) * 1000;
};

/** What has been read and corrected so far. It lives only in memory, so that a look at another page does not lose it. */
interface Draft { owner: string; scans: Scan[]; fixed: Record<string, string[]>; typed: Record<string, string>; foreign: boolean; keep: boolean }
const fresh = (owner: string): Draft => ({ owner, scans: [], fixed: {}, typed: {}, foreign: false, keep: false });
let saved = fresh('');

export function Paper({ c, go, up }: ViewProps) { return !newQuestions(c) ? <><h1>Paper form</h1><MoveOn c={c} up={up} need="The paper form has only the present questions." /></> : <Sheet c={c} done={() => go('overview')} />; }
export function PaperPage() { return <Sheet done={() => undefined} />; }

function Sheet({ c, done }: { c?: Case; done: () => void }) {
  const locked = c?.status === 'final';
  return <>
    <h1>Paper form</h1>
    <p className="lead">Print the questions, answer them with a pen, and let Lod read the scan. You can also fill in the PDF on a computer.</p>
    <Print c={c} />
    {locked ? <div className="notice">This assessment is final. Reopen it on the Result page before you upload a form.</div> : <Upload key={c?.id ?? ''} c={c} done={done} />}
  </>;
}

// ── Print ─────────────────────────────────────────────────────────────
function Print({ c }: { c?: Case }) {
  const open = useMemo(() => { if (!c) return null; const st = steps(c, evaluate(c)); return st[0].status === 'done' ? ['controls'] : null; }, [c]);
  const [parts, setParts] = useState<Part[]>((open as Part[]) ?? PARTS.map(p => p.id).filter(p => !['context', 'gate'].includes(p) || !c || contextNeeded(c))), [subs, setSubs] = useState<string[]>([]), [skip, setSkip] = useState(!!c), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const n = useMemo(() => formPages(parts, c, skip, subs).length, [parts, c, skip, subs]);
  const make = async () => { setBusy(true); setErr(''); try { const { makeCaseForm } = await import('../form/pdf'); const b = await makeCaseForm(parts, c, skip, subs); download(new Blob([b as BlobPart], { type: 'application/pdf' }), `Lod_paper_form${c ? '_' + (c.partner.acronym || c.partner.name).replace(/[^\w-]+/g, '_').slice(0, 40) : ''}.pdf`); } catch { setErr('The PDF could not be made. Reload the page and try again.'); } setBusy(false); };
  return <Panel title="1. Print">
    <p className="soft">{c ? 'Only the questions that belong to this assessment.' : 'All questions, for any partner. Start or open an assessment first if you want only the questions it needs.'}</p>
    <div className="checks-col two">{PARTS.map(p => <Check key={p.id} checked={parts.includes(p.id)} onChange={v => setParts(PARTS.map(x => x.id).filter(x => x === p.id ? v : parts.includes(x)))} label={p.label} />)}</div>
    <h3 className="gap">Questions, by topic</h3>
    <p className="soft small">Tick a whole topic, or open it and tick single sub-topics. Most take one page.</p>
    <SubTopics subs={subs} set={setSubs} c={c} skip={skip} />
    {c && <div className="gap"><Check checked={skip} onChange={setSkip} label="Leave out what is already answered" /></div>}
    <div className="row gap"><Btn kind="primary" disabled={busy || n < 2} onClick={make}>{busy ? 'Making the PDF…' : 'Download the PDF'}</Btn><span className="small soft">{n} {n === 1 ? 'page' : 'pages'}, A4</span></div>
    {err && <div className="notice bad gap" role="alert">{err}</div>}
  </Panel>;
}

/** A tick box for each main topic, with its sub-topics under it. */
function SubTopics({ subs, set, c, skip }: { subs: string[]; set: (s: string[]) => void; c?: Case; skip: boolean }) {
  const can = useMemo(() => deepChoices(c, skip), [c, skip]), [open, setOpen] = useState<string[]>([]), all = can.length > 0 && can.every(a => subs.includes(a.id));
  const tick = (ids: string[], on: boolean) => set(on ? [...new Set([...subs, ...ids])] : subs.filter(x => !ids.includes(x)));
  if (!can.length) return <p className="small soft">Every sub-topic in this assessment is already answered.</p>;
  return <><Check checked={all} onChange={v => tick(can.map(a => a.id), v)} label="All topics" />
    <ul className="pick">{DOMAINS.map(d => { const own = can.filter(a => a.domain === d.code), n = own.filter(a => subs.includes(a.id)).length, shown = open.includes(d.code); if (!own.length) return null;
      return <li key={d.code}><div className="pick-head"><label><input type="checkbox" checked={n === own.length} ref={e => { if (e) e.indeterminate = n > 0 && n < own.length; }} onChange={() => tick(own.map(a => a.id), n < own.length)} /> <b>{d.name}</b></label>
        <button type="button" className="link small" aria-expanded={shown} aria-label={`${n ? `${n} of ${own.length}` : own.length} sub-topics in ${d.name}`} onClick={() => setOpen(shown ? open.filter(x => x !== d.code) : [...open, d.code])}>{n ? `${n} of ${own.length}` : own.length} sub-topics {shown ? '▴' : '▾'}</button></div>
        {shown && <div className="checks-col two">{own.map(a => <Check key={a.id} checked={subs.includes(a.id)} onChange={v => tick([a.id], v)} label={a.title} />)}</div>}</li>; })}</ul></>;
}

// ── Upload and check ──────────────────────────────────────────────────
interface Read { l: Layout; scan: Scan }
function Upload({ c: given, done }: { c?: Case; done: () => void }) {
  const store = useStore(), owner = given?.id ?? '';
  const [d, setD] = useState<Draft>(() => saved.owner === owner ? saved : fresh(owner)), [busy, setBusy] = useState(''), [share, setShare] = useState(0), [err, setErr] = useState('');
  const stop = useRef(false), pick = useRef<HTMLInputElement>(null);
  const set = (f: (d: Draft) => Draft) => setD(x => { saved = f(x); return saved; });

  const all: Read[] = d.scans.filter(s => s.page).map(s => ({ l: s.page!.layout, scan: s }));
  const failed = d.scans.filter(s => !s.page);
  // Without an open assessment, a form printed for one on this computer finds its own way home.
  const c = given ?? Object.values(store.cases).find(x => x.status !== 'final' && newQuestions(x) && all.some(r => r.scan.page!.tag && r.scan.page!.tag === caseTag(x.id)));
  const strange = (r: Read) => { const t = r.scan.page!.tag; return !!t && t !== caseTag(c?.id) && !!(given || c); };
  const foreign = all.filter(strange), used = [...new Map(all.filter(r => d.foreign || !strange(r)).map(r => [pageKey(r.l), r])).values()].sort((a, b) => rank(a.l) - rank(b.l));
  const twice = all.length - (d.foreign ? 0 : foreign.length) - used.length;

  const start = async (list: FileList | null) => {
    const files = [...(list ?? [])]; if (!files.length) return;
    stop.current = false; setErr(''); setBusy('Opening the scan…'); setShare(0);
    try { const { readFiles } = await import('../form/files'); await readFiles(files, (s, n, total) => { set(x => ({ ...x, scans: [...x.scans, s] })); setBusy(`Read ${n} of ${total} pages`); setShare(n / total); }, () => stop.current); }
    catch { setErr('The reader could not start. Reload the page and try again.'); }
    setBusy(''); if (pick.current) pick.current.value = '';
  };

  // An answer is what the person decided, else what was ticked in the PDF, else what the pen shows.
  const values = (r: Read, g: Group): string[] => { if (d.fixed[g.id]) return d.fixed[g.id]; const t = g.options.map(o => o.value).filter(v => r.scan.ticked.has(`${g.id}=${v}`)); return t.length ? t : r.scan.page!.groups.find(x => x.group.id === g.id)!.values; };
  const doubt = (r: Read, g: Group): string => { if (d.fixed[g.id]) return ''; const t = g.options.filter(o => r.scan.ticked.has(`${g.id}=${o.value}`)).length; return t ? !g.multi && t > 1 ? 'More than one box is ticked.' : '' : r.scan.page!.groups.find(x => x.group.id === g.id)!.unsure; };
  const fix = (g: Group, v: string[]) => set(x => ({ ...x, fixed: { ...x.fixed, [g.id]: v } }));
  const flip = (r: Read, g: Group, v: string) => { const now = values(r, g); fix(g, now.includes(v) ? now.filter(x => x !== v) : g.multi ? [...now, v] : [v]); };
  const text = (r: Read, w: Write) => d.typed[w.id] ?? r.scan.typed[w.id] ?? '';

  const start0 = (r: Read, g: Group) => d.fixed[g.id] ?? (g.multi ? values(r, g) : []);
  // Questions stay on the list after an answer, so nothing jumps while the person works.
  const doubts = used.flatMap(r => r.scan.page!.groups.filter(x => (d.fixed[x.group.id] ? x.unsure : doubt(r, x.group))).map(x => ({ r, g: x.group, why: doubt(r, x.group) })));
  const open = doubts.filter(x => x.why).length;
  const toType = used.map(r => ({ r, w: r.l.writes.filter(w => (r.scan.page!.written.includes(w.id) && !r.scan.typed[w.id]) || (r.scan.typed[w.id] && problem(w.kind, r.scan.typed[w.id]))) })).filter(x => x.w.length);
  const left = toType.reduce((n, x) => n + x.w.filter(w => !text(x.r, w).trim()).length, 0), wrong = toType.reduce((n, x) => n + x.w.filter(w => problem(w.kind, text(x.r, w))).length, 0);

  const answers: Answers = { checks: {}, texts: {} };
  for (const r of used) { for (const g of r.l.groups) { const v = values(r, g); if (v.length && !doubt(r, g)) answers.checks[g.id] = v; } for (const w of r.l.writes) { const t = text(r, w); if (t.trim() && !problem(w.kind, t)) answers.texts[w.id] = t; } }
  const label = (id: string, v: string) => { for (const r of used) { const g = r.l.groups.find(x => x.id === id); if (g) return { q: g.label, a: g.options.find(o => o.value === v)?.label ?? v }; } return { q: id, a: v }; };
  const changes = c ? Object.entries(answers.checks).filter(([id, v]) => { const now = current(c, id); return now && now !== v[0]; }) : [];
  if (d.keep) for (const [id] of changes) delete answers.checks[id];
  const count = Object.keys(answers.checks).length + Object.keys(answers.texts).length;

  const sheet = (r: Read) => <Fold key={pageKey(r.l)} head={<><b>{pageTitle(r.l)}</b><span className="small soft">{r.l.groups.filter(g => values(r, g).length).length} answers · {r.scan.from}</span></>}>
          <div className="sheet"><img src={r.scan.image} alt={`Scan of ${pageTitle(r.l)}`} />{r.l.groups.flatMap(g => { const v = values(r, g), q = !!doubt(r, g); return g.options.map(o => <button key={g.id + o.value} type="button" className={q ? 'q' : ''} aria-pressed={v.includes(o.value)} aria-label={`${g.label}: ${o.label}`} title={`${g.label}: ${o.label}`} onClick={() => flip(r, g, o.value)} style={{ left: pc(o.x - 2.5, PAGE.w), top: pc(o.y - 2.5, PAGE.h), width: pc(16, PAGE.w), height: pc(16, PAGE.h) }} />); })}</div></Fold>;
  const answered = (r: Read) => r.l.groups.some(g => values(r, g).length || doubt(r, g)), withBoxes = used.filter(r => r.l.groups.length), filled = withBoxes.filter(answered), bare = withBoxes.filter(r => !answered(r));

  const apply = () => {
    const log = `${count} answers added from a paper form (${used.length} pages)`;
    if (c) updateCase(c.id, x => applyForm(x, answers), log, `${count} answers added from the paper form`);
    else { const n = newCase(); applyForm(n, answers); n.log.push({ at: n.createdAt, who: n.engagement.controller, what: log }); putCase(n); nav('c', n.id, 'overview'); }
    saved = fresh(owner); setD(saved); if (given) done(); else if (c) nav('c', c.id, 'overview');
  };

  return <>
    <Panel title="2. Upload">
      <p className="soft">Scan the pages to a PDF, or take a sharp photo of each page with all four corner marks visible. The order does not matter.</p>
      <div className="row"><input ref={pick} type="file" className="file" accept="application/pdf,image/*" multiple disabled={!!busy} aria-label="Scanned pages" onChange={e => start(e.target.files)} />{busy && <Btn onClick={() => { stop.current = true; }}>Stop</Btn>}</div>
      {busy && <div className="gap" role="status"><p className="small">{busy}</p><Meter value={share} /></div>}
      {err && <div className="notice bad gap" role="alert">{err}</div>}
      <p className="small soft gap">The scan is read here in your browser. It is not sent anywhere, and Lod does not keep it.</p>
    </Panel>

    {d.scans.length > 0 && !busy && <>
      <div className="spread sec"><h2>3. Check what Lod has read</h2><Btn small onClick={() => { saved = fresh(owner); setD(saved); }}>Start over</Btn></div>
      {!given && used.length > 0 && <div className="notice info">{c ? <>This form was printed for <b>{c.partner.name || 'an unnamed partner'}</b>. The answers go into that assessment.</> : 'The answers will become a new assessment.'}</div>}
      <div className="facts"><div className="fact"><span>Pages read</span><b>{used.length}</b></div><div className="fact"><span>Answers found</span><b>{count}</b></div><div className="fact"><span>To check</span><b>{open}</b></div><div className="fact"><span>Handwriting to type in</span><b>{left}</b></div></div>
      {twice > 0 && <div className="notice">{twice === 1 ? 'One page was' : `${twice} pages were`} uploaded more than once. The latest copy is used.</div>}
      {foreign.length > 0 && <div className="notice bad"><p><b>{foreign.length} {foreign.length === 1 ? 'page was' : 'pages were'} printed for another assessment.</b> {foreign.length === 1 ? 'It is' : 'They are'} left out.</p><Check checked={d.foreign} onChange={v => set(x => ({ ...x, foreign: v }))} label="Use them here anyway" /></div>}
      {failed.length > 0 && <Panel title={`Could not be read (${failed.length})`}><ul className="unread">{failed.map((s, i) => <li key={i}>{s.image && <img src={s.image} alt="" />}<span><b>{s.from}</b><br />{s.why}</span></li>)}</ul></Panel>}

      {doubts.length > 0 && <Panel title="Which answer is right?" right={open ? <Pill tone="warn">{open} left</Pill> : <Pill tone="good">Done</Pill>}>
        {doubts.map(({ r, g, why }) => <div key={g.id} className="doubt"><p><b>{g.label}</b>{why && <span className="soft"> {why}</span>}</p><Crop scan={r.scan} rect={around(g)} />
          <div className="choice" role="group" aria-label={g.label} style={{ ['--cols' as string]: g.options.length > 6 ? 6 : 3 }}>{g.options.map(o => <button key={o.value} type="button" aria-pressed={start0(r, g).includes(o.value)} onClick={() => flipFrom(start0(r, g), g, o.value, fix)}><span className="dot" aria-hidden="true" /><span><b>{o.label}</b></span></button>)}
            <button type="button" aria-pressed={d.fixed[g.id]?.length === 0} onClick={() => fix(g, [])}><span className="dot" aria-hidden="true" /><span><b>No answer</b></span></button></div></div>)}
      </Panel>}

      {toType.length > 0 && <><h2>Type in the handwriting</h2><p className="soft">Lod cannot read handwriting reliably, so it shows you each note. What you leave empty is left out.</p>
        {toType.map(({ r, w }, i) => { const n = w.filter(x => !text(r, x).trim()).length; return <Fold key={pageKey(r.l)} start={i === 0} head={<><b>{pageTitle(r.l)}</b>{n ? <span className="small soft">{n} to type</span> : <Pill tone="good">Done</Pill>}</>}>
          <div className="stack">{w.map(x => <div key={x.id} className="hand"><Crop scan={r.scan} rect={x.rect} /><Field label={x.label} hint={problem(x.kind, text(r, x)) || undefined}>
            {x.kind === 'long' ? <textarea rows={2} value={text(r, x)} onChange={e => { const v = e.target.value; set(y => ({ ...y, typed: { ...y.typed, [x.id]: v } })); }} /> : <input type="text" inputMode={x.kind === 'number' ? 'decimal' : undefined} value={text(r, x)} onChange={e => { const v = e.target.value; set(y => ({ ...y, typed: { ...y.typed, [x.id]: v } })); }} />}</Field></div>)}</div></Fold>; })}</>}

      {used.some(r => r.l.groups.length) && <><h2>Compare with the pages</h2><p className="soft">Optional. Green boxes are the answers Lod read. Click a box to change an answer.</p>
        {filled.map(sheet)}
        {bare.length > 0 && <More label={`Pages without an answer (${bare.length})`}>{bare.map(sheet)}</More>}</>}

      {changes.length > 0 && <Panel title="Some answers are already in Lod"><p>{changes.length === 1 ? 'One answer on the form differs' : `${changes.length} answers on the form differ`} from what is there now. Which should count?</p>
        <Seg aria="Which answers count" value={d.keep ? 'lod' : 'form'} allowClear={false} onChange={v => set(x => ({ ...x, keep: v === 'lod' }))} options={[{ value: 'form', label: 'The form' }, { value: 'lod', label: 'What is in Lod' }]} />
        <Fold head={<b>Show the differences</b>}><ul className="lines">{changes.map(([id, v]) => <li key={id}><div><span>{label(id, v[0]).q}</span><span>{label(id, current(c!, id)).a} → <b>{label(id, v[0]).a}</b></span></div></li>)}</ul></Fold></Panel>}

      {used.length > 0 && <div className="finish"><Btn kind="primary" disabled={!count} onClick={apply}>{c ? `Add ${count} answers to the assessment` : `Start an assessment with ${count} answers`}</Btn>
        {(open > 0 || left > 0 || wrong > 0) && <span className="small soft">{[open && `${open} unclear ${open === 1 ? 'answer' : 'answers'}`, left && `${left} handwritten ${left === 1 ? 'note' : 'notes'}`, wrong && `${wrong} ${wrong === 1 ? 'field' : 'fields'} with a mistake`].filter(Boolean).join(', ')} will be left out.</span>}</div>}
    </>}
  </>;
}

const flipFrom = (now: string[], g: Group, v: string, fix: (g: Group, v: string[]) => void) => fix(g, g.multi ? now.includes(v) ? now.filter(x => x !== v) : [...now, v] : [v]);
const pc = (a: number, b: number) => `${a / b * 100}%`;
const around = (g: Group): Rect => { const y = g.options.map(o => o.y), top = Math.min(...y) - 5; return { x: 46, y: top, w: 503, h: Math.max(...y) + 17 - top }; };
function Crop({ scan, rect: r }: { scan: Scan; rect: Rect }) {
  return <div className="crop" style={{ aspectRatio: `${r.w} / ${r.h}`, maxWidth: r.w * 1.7 }}><img src={scan.image} alt="What is written on the paper" style={{ width: pc(PAGE.w, r.w), left: pc(-r.x, r.w), top: pc(-r.y, r.h) }} /></div>;
}
