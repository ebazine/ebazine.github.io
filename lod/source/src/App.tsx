import { DEEP_AREA } from './engine/deep';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { evaluate, overdueDays, VERDICT, type Evaluation } from './engine/decide';
import { ENG_TYPES, engType } from './engine/defaults';
import { demoCase } from './engine/demo';
import { newCase } from './engine/newCase';
import { nextStep, steps, tools, type Step } from './engine/steps';
import type { Case } from './engine/types';
import { clearUndo, deleteCase, download, exportCase, fileName, load, putCase, readFile, undoLast, updateCase, useStore, flush } from './store';
import { Btn, Choice, Empty, Field, Locked, Menu, Meter, Modal, More, Pill, PlumbMark, Text } from './ui/kit';
import { ActionPlan, WordBtn } from './views/Plan';
import { LogoBtn, LogoDialog } from './views/Brand';
import { Analysis } from './views/Analysis';
import { Controls } from './views/Controls';
import { Deep } from './views/Deep';
import { Own } from './views/Own';
import { Overview } from './views/Overview';
import { Context, Engagement, Evidence, Gate } from './views/prepare';
import { Audits, Budget, Checks, CorruptionMap, Delivery, Finance, Forwarding } from './views/assess';
import { Conclusions, Disbursement, Exceptions, Findings, Outputs, Risks } from './views/conclude';
import { Report } from './views/Report';
import { SpotCheck } from './views/SpotCheck';
import { unsaved } from './ai/unsaved';
import { AiHelp } from './views/AiHelp';
import { AiLedger } from './views/AiLedger';
import { Paper, PaperPage } from './views/Paper';
import { Library, Method, Trail } from './views/admin';

export interface ViewProps {
  c: Case; ev: Evaluation; sub?: string; mode?: string;
  /** Change the case. `undo` names the change and offers to take it back. */
  up: (fn: (c: Case) => void, log?: string, undo?: string) => void;
  go: (view: string, sub?: string, mode?: string) => void;
}

const VIEWS: Record<string, { label: string; C: (p: ViewProps) => React.JSX.Element }> = {
  overview: { label: 'Overview', C: Overview },
  engagement: { label: 'The basics', C: Engagement }, gate: { label: 'Basic requirements', C: Gate }, context: { label: 'Context risk', C: Context },
  own: { label: 'Self-assessment', C: Own },
  controls: { label: 'Rate controls', C: Controls }, deep: { label: 'Rate controls', C: Deep },
  checks: { label: 'Extra checks', C: Checks }, forwarding: { label: 'Forwarding of funds', C: Forwarding }, audits: { label: 'Audits', C: Audits }, budget: { label: 'Budget', C: Budget },
  finance: { label: 'Financial health', C: Finance }, delivery: { label: 'Delivery', C: Delivery }, map: { label: 'Corruption map', C: CorruptionMap }, testing: { label: 'Spot check', C: SpotCheck },
  exceptions: { label: 'Red flags', C: Exceptions }, findings: { label: 'Findings', C: Findings }, plan: { label: 'Action plan', C: ActionPlan }, risks: { label: 'Risks', C: Risks }, disbursement: { label: 'Disbursement', C: Disbursement },
  conclusions: { label: 'Result', C: Conclusions }, analysis: { label: 'Analysis', C: Analysis }, outputs: { label: 'Lists to copy', C: Outputs }, report: { label: 'Report', C: Report },
  evidence: { label: 'Documents', C: Evidence }, method: { label: 'Method settings', C: Method }, trail: { label: 'Audit trail', C: Trail }, paper: { label: 'Paper form', C: Paper }, ai: { label: 'AI help', C: p => p.sub === 'ledger' ? <AiLedger {...p} /> : <AiHelp {...p} /> },
};
const toneOfVerdict = (t: string) => t === 'good' || t === 'bad' || t === 'warn' ? t : 'neutral';

function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { let last = location.hash; const f = () => {
    if (unsaved.open) { if (!confirm('Leave AI help? The drafts you have not added will be lost.')) { history.replaceState(null, '', last); return; } unsaved.open = false; }
    last = location.hash; setH(last); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\/?/, '').split('/');
}
export const nav = (...parts: string[]) => { location.hash = '/' + parts.filter(Boolean).join('/'); };

/** AI help stands on a page of its own, ai.html. The browser lets only that page connect to the AI services, so the rest of Lod cannot send anything. */
const AI_PAGE = /\/ai\.html$/.test(location.pathname);
export async function openAi(id: string, part = '') { await flush(); location.assign(`ai.html#/c/${id}/ai${part && `/${part}`}`); }

function useTheme() {
  const [t, setT] = useState(() => { try { return localStorage.getItem('lod-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch { return 'light'; } });
  useEffect(() => { document.documentElement.dataset.theme = t; }, [t]);
  return [t, () => { const n = t === 'dark' ? 'light' : 'dark'; setT(n); try { localStorage.setItem('lod-theme', n); } catch { /* ignore */ } }] as const;
}

export default function App() {
  const s = useStore();
  const [theme, toggle] = useTheme();
  useEffect(() => { load(); }, []);
  const [route, id, view = 'overview', sub, mode] = useHash();
  const wrong = s.ready && AI_PAGE !== (route === 'c' && !!s.cases[id] && view === 'ai');
  useEffect(() => { if (wrong) flush().then(() => location.replace((AI_PAGE ? './' : 'ai.html') + location.hash)); }, [wrong]);
  if (!s.ready || wrong) return <Empty title="Opening…" />;
  if (route === 'library') return <><header className="top"><a className="brand" href="#/"><PlumbMark size={26} /><b>LOD</b></a><span className="grow" /><button onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button></header><main className="page wide"><Library /></main></>;
  if (route === 'paper') return <><header className="top"><a className="brand" href="#/"><PlumbMark size={26} /><b>LOD</b></a><span className="grow" /><button onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button></header><main className="page"><a className="link back" href="#/">← All assessments</a><PaperPage /></main></>;
  const c = route === 'c' ? s.cases[id] : undefined;
  if (!c) return <Home theme={theme} toggle={toggle} />;
  return <CaseShell key={c.id} c={c} view={VIEWS[view] ? view : 'overview'} sub={sub} mode={mode} theme={theme} toggle={toggle} />;
}

const mark = (s: Step) => s.status === 'done' ? '✓' : String(s.n);

function CaseShell({ c, view, sub, mode, theme, toggle }: { c: Case; view: string; sub?: string; mode?: string; theme: string; toggle: () => void }) {
  const ev = useMemo(() => evaluate(c), [c]);
  const st = useMemo(() => steps(c, ev), [c, ev]);
  const { storageError } = useStore();
  const up: ViewProps['up'] = (fn, log, undo) => updateCase(c.id, fn, log, undo);
  const go: ViewProps['go'] = (v, s, m) => nav('c', c.id, v, s ?? '', s && m ? m : '');
  const [exp, setExp] = useState(false), [logoOpen, setLogoOpen] = useState(false);
  const main = useRef<HTMLElement>(null), first = useRef(true);
  useEffect(() => { document.title = `${VIEWS[view].label} · ${c.partner.acronym || c.partner.name || 'Assessment'} · Lod`; }, [view, c.partner.name, c.partner.acronym]);
  useEffect(() => { if (first.current) { first.current = false; return; } scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }, [view, sub]);
  const own = c.engagement.type === 'spot' && view === 'testing', tool = !own && tools(c).some(t => t.view === view);
  const step = st.find(s => s.sections.some(x => x.view === view)) ?? (tool ? st.find(s => s.id === 'checks') : undefined);
  const V = VIEWS[view].C;
  // The page order, for the Continue button at the foot of each page.
  const order = st.flatMap(s => s.sections).filter(x => x.view !== 'deep' && (!x.optional || x.view === view));
  const at = order.findIndex(x => x.view === view), after = at >= 0 ? order[at + 1] : undefined;
  const wide = view === 'method' || view === 'testing' && sub === 'counts';
  return <Locked.Provider value={c.status === 'final'}>
    <header className="top">
      <a className="brand" href="#/" title="All assessments"><PlumbMark size={26} /><b>LOD</b></a>
      <button className="who" onClick={() => go('overview')}><strong>{c.partner.name || 'Unnamed partner'}</strong><span>{engType(c.engagement.type)?.label ?? 'Type not chosen'}{c.demo && ' · demo'}</span></button>
      <span className="grow" />
      <span className="saved">{storageError ? 'Not saved' : c.status === 'final' ? 'Final, locked' : 'Saved on this computer'}</span>
      <button aria-current={view === 'evidence' ? 'page' : undefined} onClick={() => go('evidence')}>Documents</button>
      <Menu label="More">
        <button onClick={() => setExp(true)}>Save a copy to a file</button>
        <button onClick={() => setLogoOpen(true)}>Your logo</button>
        <button onClick={() => go('paper')}>Paper form</button>
        <button onClick={() => openAi(c.id)}>AI help (optional)</button>
        <button onClick={() => nav('library')}>Control library</button>
        <a href="guide.html">Guide</a>
        <button onClick={() => go('method')}>Method settings</button>
        <button onClick={() => go('trail')}>Audit trail</button>
        <button onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
        <button onClick={() => nav('')}>All assessments</button>
      </Menu>
    </header>
    <LogoDialog open={logoOpen} onClose={() => setLogoOpen(false)} />
    <nav className="steps" aria-label="Steps">
      <button className="ov" aria-current={view === 'overview' ? 'step' : undefined} onClick={() => go('overview')}>Overview</button>
      {st.map(s => <button key={s.id} className={s.status} aria-current={step?.id === s.id ? 'step' : undefined} onClick={() => go(s.sections[0].view)}>
        <i aria-hidden="true">{mark(s)}</i><span><b>{s.label}</b><small>{s.detail}</small></span></button>)}
    </nav>
    {step && step.id !== 'controls' && step.sections.length > 1 && <nav className="tabs" aria-label={step.label}>{step.sections.map(x => <button key={x.view} aria-current={view === x.view ? 'page' : undefined} onClick={() => go(x.view)}>{x.label}</button>)}</nav>}
    <main className={'page' + (wide ? ' wide' : '')} id="main" ref={main} tabIndex={-1}>
      {storageError && <div className="notice bad" role="alert">{storageError}</div>}
      {tool && <button className="link back" onClick={() => go('checks')}>← {step?.sections.some(x => x.view === 'testing') ? 'Other checks' : 'Extra checks'}</button>}
      {!step && view !== 'overview' && <button className="link back" onClick={() => history.back()}>← Back</button>}
      <V c={c} ev={ev} up={up} go={go} sub={sub} mode={mode} />
      {after && !((view === 'controls' || view === 'deep' || own) && sub && sub !== 'shows') && <div className="onward noprint"><Btn kind="primary" onClick={() => go(after.view)}>Continue to {after.label.toLowerCase()} →</Btn></div>}
      {tool && !(view === 'testing' && sub) && <div className="onward noprint"><Btn onClick={() => go('checks')}>Done, back to extra checks</Btn></div>}
    </main>
    <Toast />
    <ExportDialog c={c} open={exp} onClose={() => setExp(false)} />
  </Locked.Provider>;
}

function Toast() {
  const { undo } = useStore();
  useEffect(() => { if (!undo) return; const t = setTimeout(clearUndo, 12000); return () => clearTimeout(t); }, [undo]);
  return <div className="toast-wrap" role="status">{undo && <div className="toast"><span>{undo.label}</span><button onClick={undoLast}>Undo</button></div>}</div>;
}

function ExportDialog({ c, open, onClose }: { c: Case; open: boolean; onClose: () => void }) {
  const [pass, setPass] = useState(''), [pass2, setPass2] = useState('');
  const short = !!pass && pass.length < 12, differ = !!pass && pass !== pass2;
  return <Modal open={open} onClose={onClose} title="Save a copy to a file">
    <p>The file holds the whole assessment. Set a passphrase if it contains personal data, suspicions or anything sensitive, and store it where your organisation's rules allow.</p>
    <div className="stack">
      <Field label="Passphrase (optional)" hint={short ? 'Use at least 12 characters.' : 'Lod cannot recover a lost passphrase.'}><input type="password" value={pass} onChange={e => setPass(e.target.value)} autoComplete="new-password" /></Field>
      {pass && <Field label="Repeat the passphrase" hint={differ && pass2 ? 'The two do not match yet.' : undefined}><input type="password" value={pass2} onChange={e => setPass2(e.target.value)} autoComplete="new-password" /></Field>}
    </div>
    <div className="row dlg"><Btn kind="primary" disabled={short || differ} onClick={async () => { download(await exportCase(c, pass), fileName(c)); setPass(''); setPass2(''); onClose(); }}>{pass ? 'Save with passphrase' : 'Save without passphrase'}</Btn><Btn onClick={onClose}>Cancel</Btn></div>
  </Modal>;
}

/** A new case for the same partner, with the old ratings kept as "last time". */
function followOn(c: Case, ev: Evaluation) {
  const n = structuredClone(c); n.id = newCase().id; n.status = 'draft'; n.finalised = null; n.createdAt = n.updatedAt = new Date().toISOString();
  for (const [k, r] of Object.entries(n.ratings)) { const prev = ev.states.find(x => x.ctrl.id === k)?.effective ?? null; n.ratings[k] = { ...r, previous: prev, design: null, oe: null, evidence: '', refs: [], observation: '', testRef: '', self: null, scopeReason: '' }; for (const x of ['parts', 'tested', 'asked', 'why'] as const) delete n.ratings[k][x]; }
  if (n.deep) for (const [k, r] of Object.entries(n.deep)) n.deep[k] = { level: null, previous: r.level, note: '', a: {} };
  n.questions = 2; for (const k of Object.keys(n.deep ?? {})) if (!DEEP_AREA[k]) delete n.deep![k];
  delete n.ai; delete n.own; n.engagement.type = ''; n.log = [{ at: n.createdAt, who: n.engagement.controller, what: `Started from ${c.partner.acronym || c.partner.name} ${c.engagement.date}; previous ratings carried over` }];
  putCase(n); nav('c', n.id, 'engagement');
}

function Home({ theme, toggle }: { theme: string; toggle: () => void }) {
  const s = useStore();
  const [newOpen, setNew] = useState(false), [imp, setImp] = useState(false);
  const cases = Object.values(s.cases).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  useEffect(() => { document.title = 'Lod — partner control assessment'; }, []);
  const demo = () => { const d = demoCase(); putCase(d); nav('c', d.id, 'overview'); };
  return <>
    <header className="top"><a className="brand" href="#/"><PlumbMark size={26} /><b>LOD</b></a><span className="grow" />
      <a href="#/library">Control library</a><a href="guide.html">Guide</a><button onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button></header>
    <main className="page home">
      <div className="hero"><h1>Can this partner handle the money?</h1>
        <p>Lod takes you through the assessment in five steps, asks one question at a time and works out what the answers add up to.</p>
        <div className="row"><Btn kind="primary" onClick={() => setNew(true)}>Start an assessment</Btn><Btn onClick={demo}>Look at an example</Btn><Btn onClick={() => setImp(true)}>Open a saved file</Btn></div>
        <p className="small aside">Prefer pen and paper? <a href="#/paper">Print the questions, or upload a form you have filled in</a>.</p></div>
      <More label="Blank Word templates and your logo"><p>For work outside Lod. Fill in the yellow fields. Inside an assessment, Lod fills in most of them for you.</p><div className="row"><WordBtn kind="self" label="Self-assessment" /><WordBtn kind="report" label="Final report" /><WordBtn kind="plan" label="Action plan" /><WordBtn kind="response" label="Management response" /><WordBtn kind="spot" label="Spot check" /><LogoBtn /></div></More>
      {s.storageError && <div className="notice bad">{s.storageError}</div>}
      {cases.length > 0 && <><h2>Your assessments</h2><div className="cases">{cases.map(c => { const ev = evaluate(c), v = VERDICT[ev.verdict], nx = nextStep(c, ev); const scope = ev.states.filter(x => x.inScope); const od = c.actions.filter(a => overdueDays(a) > 0).length;
        return <article key={c.id} className="case">
          <div className="case-main"><h3><a href={`#/c/${c.id}/overview`}>{c.partner.name || 'Unnamed partner'}</a></h3>
            <p className="small soft">{engType(c.engagement.type)?.label ?? 'Type not chosen'} · {c.engagement.date}{c.demo ? ' · example with invented data' : ''}</p>
            <p className="small">{c.status === 'final' ? 'Final and locked' : <>Next: {nx.title.toLowerCase()}</>}{od > 0 && <> · <b style={{ color: 'var(--bad)' }}>{od} overdue</b></>}</p></div>
          <div className="case-side"><Pill tone={ev.verdict === 'INCOMPLETE' ? 'neutral' : toneOfVerdict(v.tone)}>{ev.verdict === 'INCOMPLETE' ? 'In progress' : v.short}</Pill><Meter value={scope.length ? scope.filter(x => x.status !== 'unaddressed').length / scope.length : 0} /></div>
          <Menu label="Options"><button onClick={() => followOn(c, ev)}>Start the next assessment of this partner</button>
            <button className="danger" onClick={() => { if (confirm(`Delete the assessment of ${c.partner.name || 'this partner'} from this computer? This cannot be undone. Save a copy first if you need it.`)) deleteCase(c.id); }}>Delete</button></Menu>
        </article>; })}</div></>}
      <div className="promise"><h2>Your data stays here</h2>
        <p>Everything is stored in this browser on this computer. Nothing is sent anywhere, and these pages cannot make network connections. The one exception is AI help, which is optional: if you use it, the documents you choose go to the AI service you choose. Clearing your browser data deletes your assessments, so save a copy to a file. Never record the identity of a survivor or whistleblower.</p>
        <p className="small soft">A personal project by Elies Bazine. It does not represent my employer. Check every requirement against your donor's rules and the signed agreement.</p></div>
      <NewCase open={newOpen} onClose={() => setNew(false)} /><ImportCase open={imp} onClose={() => setImp(false)} />
    </main></>;
}

function NewCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [type, setType] = useState<string>(''), [partner, setPartner] = useState(''), [controller, setController] = useState('');
  return <Modal open={open} onClose={onClose} title="Start an assessment">
    <div className="stack">
      <Field label="Who are you assessing?"><Text value={partner} onChange={setPartner} placeholder="Partner's name" /></Field>
      <div className="field"><span>What kind of assessment is it?</span><Choice aria="Type of assessment" value={type} onChange={v => setType(v ?? '')} options={ENG_TYPES.map(e => ({ value: e.id as string, label: e.label, text: e.hint }))} /></div>
      <Field label="Your name (optional)"><Text value={controller} onChange={setController} /></Field>
    </div>
    <div className="row dlg"><Btn kind="primary" disabled={!type || !partner.trim()} onClick={() => { const c = newCase({ type: type as Case['engagement']['type'], partner, controller }); putCase(c); onClose(); nav('c', c.id, 'engagement'); }}>Start</Btn><Btn onClick={onClose}>Cancel</Btn></div>
  </Modal>;
}
function ImportCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState(''), [pass, setPass] = useState(''), [err, setErr] = useState('');
  const { cases } = useStore();
  const locked = (() => { try { return !!JSON.parse(text).encrypted; } catch { return false; } })();
  const openIt = async () => { try { const c = await readFile(text, pass); if (cases[c.id]) { c.id = newCase().id; c.log = [...c.log, { at: new Date().toISOString(), who: c.engagement.controller, what: 'Opened from a file as a copy; a case with the same ID already exists on this computer' }]; } putCase(c); onClose(); nav('c', c.id, 'overview'); }
    catch (e) { setErr(e instanceof SyntaxError ? 'This is not a Lod file.' : (e as Error).message); } };
  return <Modal open={open} onClose={onClose} title="Open a saved file">
    <div className="stack"><Field label="Lod file (.lod.json)"><input type="file" accept=".json,application/json" onChange={async e => { setErr(''); const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></Field>
      {locked && <Field label="Passphrase"><input type="password" value={pass} onChange={e => setPass(e.target.value)} /></Field>}</div>
    {err && <div className="notice bad" role="alert" style={{ marginTop: 12 }}>{err}</div>}
    <div className="row dlg"><Btn kind="primary" disabled={!text || (locked && !pass)} onClick={openIt}>Open</Btn><Btn onClick={onClose}>Cancel</Btn></div>
  </Modal>;
}
