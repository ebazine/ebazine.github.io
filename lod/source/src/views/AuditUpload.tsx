import { useEffect, useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { already, applyReport, finFigures, yearOf, YEAR_FIELDS, type FinId, type YearField } from '../audit/apply';
import type { AuditRead, Found, Note } from '../audit/extract';
import { ACTION_STATUS, FIN_INPUTS, ML_CATEGORIES } from '../engine/defaults';
import { uid } from '../engine/newCase';
import type { Case } from '../engine/types';
import { Area, Btn, Check, EditBtn, Field, Fold, fmtN, Meter, Num, Panel, Pill, Select, Text } from '../ui/kit';

/** One report under review. It lives only in memory; the file itself is never kept. */
interface Card { id: string; name: string; read: AuditRead | null; why: string; fy?: number | null; year: Partial<Record<YearField, string>>; notes: Record<number, Partial<Note> & { on?: boolean }>; figs: Partial<Record<FinId, { on?: boolean; value?: number | null }>>; doc: boolean }
let saved: { owner: string; cards: Card[] } = { owner: '', cards: [] };

const LABEL: Record<YearField, string> = { opinion: "Auditor's opinion", firm: 'Audit firm', signer: 'Signing auditor', standard: 'Standard', period: 'Period', letter: 'Is there a management letter?', response: 'Did management respond to it?' };
const OPINIONS = ['Unmodified', 'Qualified', 'Adverse', 'Disclaimer', 'Not yet issued'], YES = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const day = (iso: string) => new Date(iso + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const said = (v: string) => v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v;

export function AuditUpload({ c, up }: Pick<ViewProps, 'c' | 'up'>) {
  const [cards, setCards] = useState<Card[]>(() => saved.owner === c.id ? saved.cards : []), [busy, setBusy] = useState(''), [share, setShare] = useState(0), [err, setErr] = useState('');
  const stop = useRef(false), pick = useRef<HTMLInputElement>(null), set = (f: (x: Card[]) => Card[]) => setCards(x => { const cards = f(x); saved = { owner: c.id, cards }; return cards; });
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);

  const start = async (list: FileList | null) => {
    const files = [...(list ?? [])]; if (!files.length) return; stop.current = false; setErr(''); setShare(0); setBusy('Opening the report…');
    try {
      const { readReport, closeRecogniser, Unreadable } = await import('../audit/open');
      for (const f of files) {
        if (stop.current) break; const card: Card = { id: uid('r'), name: f.name, read: null, why: '', year: {}, notes: {}, figs: {}, doc: true };
        try { card.read = await readReport(f, (t, s) => { setBusy(files.length > 1 ? `${f.name}: ${t}` : t); setShare(s); }, () => stop.current); if (!card.read) break; }
        catch (e) { card.why = e instanceof Unreadable ? e.message : 'This file could not be read. If it is a scan, use an up-to-date browser and check the connection: the text recognition has to be loaded the first time.'; }
        set(x => [...x, card]);
      }
      await closeRecogniser();
    } catch { setErr('The reader could not start. Reload the page and try again.'); }
    setBusy(''); if (pick.current) pick.current.value = '';
  };
  const drop = (id: string) => set(x => x.filter(y => y.id !== id));

  return <>
    <Panel title="Upload a report">
      <p className="soft">Choose an audit report or a management letter in English. Lod looks for the opinion, the auditor, the observations and the key figures, and shows you where it found them. You check before anything is added.</p>
      <div className="row"><input ref={pick} type="file" className="file" accept="application/pdf,image/*" multiple disabled={!!busy || c.status === 'final'} aria-label="Audit reports" onChange={e => start(e.target.files)} />{busy && <Btn onClick={() => { stop.current = true; setBusy('Stopping after this page…'); }}>Stop</Btn>}</div>
      {busy && <div className="gap" role="status"><p className="small">{busy}</p><Meter value={share} /></div>}
      {err && <div className="notice bad gap" role="alert">{err}</div>}
      <p className="small soft gap">The report is read here in your browser. It is not sent anywhere, and Lod does not keep it. Scanned reports take a few seconds per page.</p>
    </Panel>
    {cards.map(k => k.read ? <Review key={k.id} c={c} up={up} k={k} r={k.read} edit={f => set(x => x.map(y => y.id === k.id ? f(y) : y))} drop={() => drop(k.id)} />
      : <div key={k.id} className="notice bad"><b>{k.name}</b><br />{k.why} <Btn small onClick={() => drop(k.id)}>OK</Btn></div>)}
  </>;
}

const Source = ({ f }: { f: { page: number; quote: string } }) => <span className="source">Page {f.page}: “{f.quote}”</span>;

function Review({ c, up, k, r, edit, drop }: { c: Case; up: ViewProps['up']; k: Card; r: AuditRead; edit: (f: (k: Card) => Card) => void; drop: () => void }) {
  const fy = k.fy !== undefined ? k.fy : r.fy ? Number(r.fy.value) : null, okYear = !!fy && fy > 1990 && fy < 2100, old = yearOf(c, fy);
  const read = (f: YearField): Found | null => r[f];
  // What the person typed counts first, then what is already in Lod, then what the report says.
  const value = (f: YearField) => k.year[f] ?? (old?.[f] || read(f)?.value || ''), put = (f: YearField) => (v: string) => edit(x => ({ ...x, year: { ...x.year, [f]: v } }));
  const notes = r.notes.map((n, i) => { const e = k.notes[i] ?? {}, year = fy ? fy - (n.earlier ? 1 : 0) : 0, m = { ...n, ...e, fy: year }; return { i, m, dup: !!year && already(c, year, m.text), on: e.on ?? !/^Emphasis of matter.*basis of (accounting|preparation)/i.test(n.text) }; });
  const setNote = (i: number, p: Partial<Note> & { on?: boolean }) => edit(x => ({ ...x, notes: { ...x.notes, [i]: { ...x.notes[i], ...p } } }));
  const figs = finFigures(c, r, okYear ? fy : null).map(f => { const now = c.finHealth[f.id] ?? null, e = k.figs[f.id] ?? {}, v = e.value !== undefined ? e.value : f.value; return { ...f, now, v, on: e.on ?? (now === null && f.sure), label: FIN_INPUTS.find(x => x.id === f.id)!.label }; });
  const setFig = (id: FinId, p: { on?: boolean; value?: number | null }) => edit(x => ({ ...x, figs: { ...x.figs, [id]: { ...x.figs[id], ...p } } }));
  const takeN = notes.filter(n => n.on && !n.dup && n.m.text.trim()), takeF = figs.filter(f => f.on && f.v !== null), names = [c.partner.name, c.partner.acronym].filter(n => n.trim()), stranger = names.length > 0 && !names.some(r.mentions);
  const kind = r.opinion ? 'Audit report' : r.letter ? 'Management letter' : 'Audit document', title = `${kind}${fy ? ` ${fy}` : ''}`, got = YEAR_FIELDS.filter(read).length, empty = !got && !r.fy && !r.notes.length;

  const apply = () => { if (!okYear) return; const year = Object.fromEntries(YEAR_FIELDS.map(f => [f, value(f)])) as Record<YearField, string>;
    up(x => applyReport(x, { fy, year, notes: takeN.map(n => n.m), figures: takeF.map(f => ({ id: f.id, value: f.v! })), document: k.doc ? { title, type: kind, date: r.date?.value ?? '' } : null }), `Audit ${fy} filled in from ${k.name}: ${takeN.length} observations, ${takeF.length} figures`, `Audit ${fy} added from the report`); drop(); };
  const field = (f: YearField) => { const s = read(f), v = value(f), differs = !!s && v !== s.value, missing = !s && !v, props = { value: v, onChange: put(f), aria: LABEL[f] };
    return <div key={f} className="from"><Field label={LABEL[f]}>{f === 'opinion' ? <Select {...props} options={OPINIONS} blank="Choose…" /> : f === 'letter' || f === 'response' ? <Select {...props} options={YES} /> : <Text {...props} />}</Field>
      <div className="small">{s ? <>{!s.sure && !k.year[f] && !old?.[f] && <Pill tone="warn">Check this</Pill>} <Source f={s} />{differs && <p>{f === 'opinion' && <Pill tone="warn">Not the same</Pill>} The report says <b>{said(s.value)}</b>. <Btn small onClick={() => put(f)(s.value)}>Use it</Btn></p>}</> : missing && <span className="soft">Not found in this document</span>}</div></div>; };

  return <section className="panel read">
    <div className="spread"><h3>{title}</h3><Btn small onClick={drop}>Discard</Btn></div>
    <p className="small soft">{k.name}, {r.pages} {r.pages === 1 ? 'page' : 'pages'}{r.date && `, dated ${day(r.date.value)}`}</p>
    {stranger && <div className="notice bad"><b>{c.partner.name || c.partner.acronym} is not mentioned in this document.</b> Is it the right report?</div>}
    {!r.english && <div className="notice">This does not look like an English report. Lod reads English only, so expect most of it to be missing.</div>}
    {r.scanned > 0 && <div className="notice">{r.scanned === r.pages ? 'This report is a scan.' : `${r.scanned} of ${r.pages} pages are scans.`} Text recognition makes mistakes, so compare names and numbers with the report.</div>}
    {empty && <div className="notice">Lod found nothing it recognises. You can still type in the details below.</div>}

    <h4>The audit</h4>
    {old && <p className="small soft">Lod already has an audit for {fy}. What is there stays, and the gaps are filled.</p>}
    <div className="from"><Field label="Year"><Num value={fy} aria="Year" onChange={v => edit(x => ({ ...x, fy: v }))} /></Field><div className="small">{r.fy ? <>{!r.fy.sure && k.fy === undefined && <Pill tone="warn">Check this</Pill>} <Source f={r.fy} /></> : <span className="soft">Not found in this document. The year is needed.</span>}</div></div>
    {YEAR_FIELDS.map(field)}

    <h4>Observations{notes.length > 0 && ` (${takeN.length} of ${notes.length})`}</h4>
    {!notes.length && <p className="soft">None found. {r.opinion ? 'They are usually in the management letter.' : 'If the document has some, add them by hand under “What the management letters say”.'}</p>}
    {notes.map(({ i, m, dup, on }) => <div key={i} className={'pickline' + (on && !dup ? '' : ' off')}><input type="checkbox" aria-label={`Add: ${m.text}`} checked={on && !dup} disabled={dup || c.status === 'final'} onChange={e => setNote(i, { on: e.target.checked })} />
      <Fold head={<><b>{m.text}</b>{m.earlier && <Pill tone="info">From the year before</Pill>}{dup && <Pill tone="neutral">Already in Lod</Pill>}<span className="small soft">{[m.category, m.priority, m.status].filter(Boolean).join(' · ')}</span></>}><div className="stack">
        <Source f={m} /><Field label="What did the auditor note?"><Area rows={3} value={m.text} onChange={v => setNote(i, { text: v })} /></Field>
        <div className="grid3"><Field label="Kind of problem"><Select value={m.category} onChange={v => setNote(i, { category: v })} options={ML_CATEGORIES} /></Field><Field label="Priority"><Select value={m.priority} onChange={v => setNote(i, { priority: v })} options={['High', 'Medium', 'Low']} /></Field><Field label="Status"><Select value={m.status} onChange={v => setNote(i, { status: v })} options={ACTION_STATUS} /></Field></div>
        <Field label="What did management answer?"><Area rows={2} value={m.response} onChange={v => setNote(i, { response: v })} /></Field></div></Fold></div>)}

    {figs.length > 0 && <><h4>Figures for Financial health</h4><p className="small soft">In the currency of the report. Use one currency for all figures in Financial health.</p>
      {figs.map(f => <div key={f.id} className={'pickline' + (f.on ? '' : ' off')}><input type="checkbox" aria-label={`Add: ${f.label}`} checked={f.on} disabled={c.status === 'final'} onChange={e => setFig(f.id, { on: e.target.checked })} />
        <div className="from"><Field label={f.label}><Num value={f.v} aria={f.label} onChange={v => setFig(f.id, { value: v })} /></Field><div className="small">{!f.sure && <Pill tone="warn">Check this</Pill>} <Source f={f} />{f.now !== null && f.now !== f.v && <p>Lod now has <b>{fmtN(f.now)}</b>. Tick the box to replace it.</p>}</div></div></div>)}</>}
    {r.project && r.figures.length > 0 && <p className="small soft gap">The figures are for one project, not the whole organisation, so they are not used in Financial health.</p>}

    <div className="gap"><Check checked={k.doc} onChange={v => edit(x => ({ ...x, doc: v }))} label={`Add “${title}” to the list of documents`} /></div>
    <div className="finish"><EditBtn kind="primary" disabled={!okYear} onClick={apply}>Add to the assessment</EditBtn><span className="small soft">{okYear ? `The audit, ${takeN.length} ${takeN.length === 1 ? 'observation' : 'observations'} and ${takeF.length} ${takeF.length === 1 ? 'figure' : 'figures'}.` : 'Enter the year first.'}</span></div>
  </section>;
}
