import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { evaluate, overdueDays, VERDICT, type Evaluation } from './engine/decide';
import { engType, typesFor } from './engine/defaults';
import { demoCase } from './engine/demo';
import { newCase } from './engine/newCase';
import { followOn } from './engine/followOn';
import { nextStep, steps, tools } from './engine/steps';
import { areasOf } from './engine/deep';
import { DOMAIN } from './engine/library';
import type { Case } from './engine/types';
import { openCopies, anyOpen, clearUndo, deleteCase, download, exportCase, fileName, load, lockAll, putCase, readFile, undoLast, updateCase, useStore, flush } from './store';
import { isDark, setMode, useLook } from './look';
import { Btn, Choice, Empty, Field, Locked, Menu, Meter, Modal, Panel, Pill, Text } from './ui/kit';
import { LodName, OwnPlate, Plumb, Version } from './ui/Logo';
import { Guard } from './ui/Guard';
import { Find, type Spot } from './ui/Find';
import { Rail, TopBar, type Entry } from './ui/Shell';
import { FillIn, WithPartner } from './views/Exchange';
import { ActionPlan, WordBtn } from './views/Plan';
import { LogoBtn } from './views/Brand';
import { Appearance } from './views/Appearance';
import { LockedPage, PasswordDialog } from './views/Password';
import { Slides } from './views/Slides';
import { Analysis } from './views/Analysis';
import { Controls } from './views/Controls';
import { Deep } from './views/Deep';
import { Own } from './views/Own';
import { Overview } from './views/Overview';
import { Org } from './views/Org';
import { ProjectPage } from './views/Project';
import { Context, Engagement, Evidence, Gate } from './views/prepare';
import { Audits, Budget, Checks, CorruptionMap, Delivery, Finance, Forwarding } from './views/assess';
import { Conclusions, Disbursement, Exceptions, Findings, Outputs, Risks } from './views/conclude';
import { Report } from './views/Report';
import { SpotCheck } from './views/SpotCheck';
import { unsaved } from './ai/unsaved';
import { AiHelp } from './views/AiHelp';
import { AiStart } from './views/AiStart';
import { AiLedger } from './views/AiLedger';
import { Paper, PaperPage } from './views/Paper';
import { StoragePage } from './views/Storage';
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
  project: { label: 'Project and agreement', C: ProjectPage },
  org: { label: 'Organisation and capacity', C: Org },
  own: { label: 'Self-assessment', C: Own },
  controls: { label: 'Rate controls', C: Controls }, deep: { label: 'Rate controls', C: Deep },
  checks: { label: 'Extra checks', C: Checks }, forwarding: { label: 'Forwarding of funds', C: Forwarding }, audits: { label: 'Audits', C: Audits }, budget: { label: 'Budget', C: Budget },
  finance: { label: 'Financial health', C: Finance }, delivery: { label: 'Delivery', C: Delivery }, map: { label: 'Corruption map', C: CorruptionMap }, testing: { label: 'Spot check', C: SpotCheck },
  exceptions: { label: 'Red flags', C: Exceptions }, findings: { label: 'Findings', C: Findings }, plan: { label: 'Action plan', C: ActionPlan }, risks: { label: 'Risks', C: Risks }, disbursement: { label: 'Disbursement', C: Disbursement },
  conclusions: { label: 'Result', C: Conclusions }, analysis: { label: 'Analysis', C: Analysis }, outputs: { label: 'Lists to copy', C: Outputs }, report: { label: 'Report', C: Report },
  partner: { label: 'With the partner', C: WithPartner }, fill: { label: 'Fill in from a file', C: FillIn },
  evidence: { label: 'Documents', C: Evidence }, method: { label: 'Method settings', C: Method }, trail: { label: 'Audit trail', C: Trail }, paper: { label: 'Paper form', C: Paper }, slides: { label: 'Slides', C: Slides }, ai: { label: 'AI help', C: p => p.sub === 'ledger' ? <AiLedger {...p} /> : p.sub === 'manuals' || p.sub === 'interviews' || p.sub === 'project' ? <AiHelp key={`${p.sub}/${p.mode}`} {...p} /> : <AiStart {...p} /> },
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
/** Opens its first page, one of its tasks, or a task with one topic ticked. */
export async function openAi(id: string, task = '', topic = '') { if (!await flush()) { alert('This assessment could not be saved, so AI help cannot open it. Save a copy to a file first. Then close other tabs with Lod and reload the page.'); return; } location.assign(`ai.html#/${['c', id, 'ai', task, topic].filter(Boolean).join('/')}`); }

function useTheme() { useLook(); const dark = isDark(); return [dark ? 'dark' : 'light', () => setMode(dark ? 'light' : 'dark')] as const; }

/** Locks the assessments that have a password after a while without a key or a click. AI drafts that are not yet added are not thrown away. */
const IDLE = 15 * 60e3;
function useIdleLock() {
  useEffect(() => {
    let last = Date.now(); const seen = () => { last = Date.now(); }, kinds = ['pointerdown', 'keydown', 'wheel'] as const, look = () => { if (Date.now() - last > IDLE && anyOpen() && !unsaved.open) { last = Date.now(); lockAll(); } };
    kinds.forEach(k => addEventListener(k, seen, { passive: true })); const t = setInterval(look, 15e3); document.addEventListener('visibilitychange', look);
    return () => { kinds.forEach(k => removeEventListener(k, seen)); clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, []);
}
const Bar = () => <header className="top"><a className="brand" href="#/"><LodName size={30} /><Version /></a><OwnPlate /><span className="grow" /><a href="#/look">Appearance</a></header>;

/** Small, because Lod works as usual. It goes away when the storage answers. */
const Reserve = () => <p className="reserve small" role="status">Your work is saved in Lod’s second copy, because the browser’s main storage is not answering. <a href="#/storage">Check the storage</a></p>;
const Waiting = () => <><h1>Your browser is slow to answer</h1>
  <p className="lead">Lod cannot reach the storage where your assessments are kept. It keeps trying, and opens as soon as it gets an answer.</p>
  <Panel title="What you can do"><ol><li>Close all other tabs and windows with Lod, and try again.</li><li>If that does not help, close the browser completely and open it again. On a phone, restart the phone.</li></ol>
    <p><b>Do not clear the data of this site.</b> Your assessments are stored there.</p>
    <div className="row gap"><Btn kind="primary" onClick={() => location.reload()}>Try again</Btn><Btn onClick={() => { void openCopies(); nav('storage'); }}>Check the storage</Btn><Btn onClick={openCopies}>Open without my assessments</Btn></div><p className="small soft gap">You can start new work without them, and it is saved. It is put together with your other assessments when the storage answers.</p></Panel></>;

export default function App() {
  const s = useStore();
  const [theme, toggle] = useTheme();
  useEffect(() => { load(); }, []);
  useIdleLock();
  const [route, id, view = 'overview', sub, mode] = useHash();
  const wrong = s.ready && AI_PAGE !== (route === 'c' && !!(s.cases[id] || s.guarded[id]) && view === 'ai');
  useEffect(() => { if (wrong) flush().then(() => location.replace((AI_PAGE ? './' : 'ai.html') + location.hash)); }, [wrong]);
  useEffect(() => { scrollTo(0, 0); }, [route, id]);
  if (!s.ready || wrong) return s.slow ? <><Bar /><main className="page"><Waiting /></main></> : <><Bar /><main className="page"><Empty title="Opening…" /></main></>;
  if (route === 'storage') return <><Bar /><main className="page"><a className="link back" href="#/">← All assessments</a><StoragePage /></main></>;
  if (route === 'library') return <><Bar /><main className="page wide"><Library /></main></>;
  if (route === 'look') return <><Bar /><main className="page"><Appearance /></main></>;
  if (route === 'paper') return <><Bar /><main className="page"><a className="link back" href="#/">← All assessments</a><PaperPage /></main></>;
  const c = route === 'c' ? s.cases[id] : undefined;
  if (!c && route === 'c' && s.guarded[id]) return <><Bar /><main className="page"><LockedPage key={id} id={id} label={s.guarded[id].label} ai={AI_PAGE} /></main></>;
  if (!c) return <Home />;
  return <CaseShell key={c.id} c={c} view={VIEWS[view] ? view : 'overview'} sub={sub} mode={mode} theme={theme} toggle={toggle} />;
}

function CaseShell({ c, view, sub, mode, theme, toggle }: { c: Case; view: string; sub?: string; mode?: string; theme: string; toggle: () => void }) {
  const ev = useMemo(() => evaluate(c), [c]);
  const st = useMemo(() => steps(c, ev), [c, ev]);
  const { storageError, guarded, reserve } = useStore(), secure = !!guarded[c.id];
  const up: ViewProps['up'] = (fn, log, undo) => updateCase(c.id, fn, log, undo);
  const go: ViewProps['go'] = (v, s, m) => nav('c', c.id, v, s ?? '', s && m ? m : '');
  const [exp, setExp] = useState(false), [pw, setPw] = useState(false), [find, setFind] = useState(false);
  const main = useRef<HTMLElement>(null), first = useRef(true);
  useEffect(() => { document.title = `${VIEWS[view].label} · ${c.partner.acronym || c.partner.name || 'Assessment'} · Lod`; }, [view, c.partner.name, c.partner.acronym]);
  useEffect(() => { if (first.current) { first.current = false; return; } scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }, [view, sub]);
  const own = c.engagement.type === 'spot' && view === 'testing', tool = !own && tools(c).some(t => t.view === view);
  const step = st.find(s => s.sections.some(x => x.view === view)) ?? (tool ? st.find(s => s.id === 'checks') : undefined);
  const V = VIEWS[view].C;
  // The page order, for the Continue button at the foot of each page.
  const order = st.flatMap(s => s.sections).filter(x => x.view !== 'deep' && (!x.optional || x.view === view));
  const at = order.findIndex(x => x.view === view), after = at >= 0 ? order[at + 1] : undefined;
  const wide = view === 'method' || view === 'controls' && !sub || view === 'testing' && sub === 'counts';
  const places: Entry[] = [{ label: 'With the partner', view: 'partner', act: () => go('partner') }, { label: 'Fill in from a file', view: 'fill', act: () => go('fill') }, { label: 'Documents', view: 'evidence', act: () => go('evidence') }];
  const mine: Entry[] = [{ label: 'Save a copy to a file', act: () => setExp(true) }, ...(secure ? [{ label: 'Lock now', act: () => { lockAll(); } }] : []), { label: secure ? 'Change or remove the password' : 'Set a password', act: () => setPw(true) }, { label: 'Make slides', view: 'slides', act: () => go('slides') }, { label: 'Method settings', act: () => go('method') }, { label: 'Audit trail', act: () => go('trail') }];
  const lod: Entry[] = [{ label: 'Guide', act: () => location.assign('guide.html') }, { label: 'Control library', act: () => nav('library') }, { label: 'Appearance and logo', act: () => nav('look') }, { label: theme === 'dark' ? 'Light theme' : 'Dark theme', act: toggle }];
  const ai = c.status === 'final' ? undefined : () => { if (AI_PAGE) go('ai'); else openAi(c.id); };
  const spots = (): Spot[] => { const page = (l: { label: string; view: string }[], kind: string) => l.filter(x => x.label).map(x => ({ label: x.label, kind, act: () => go(x.view) })), seen = new Set<string>();
    return [{ label: 'Overview', kind: 'Page', act: () => go('overview') }, ...st.flatMap(s => page(s.sections, s.label)), ...page(tools(c), 'Extra checks'), ...(ai ? [{ label: 'AI help', kind: 'Page', act: ai, words: 'artificial intelligence claude chatgpt gemini mistral model key draft manuals interview notes agreement budget appraisal' }] : []),
      ...places.map(x => ({ label: x.label, kind: 'Page', act: x.act, words: 'upload import send evidence' })), ...mine.map(x => ({ label: x.label, kind: 'This assessment', act: x.act, words: 'export powerpoint encrypt lock' })), ...lod.map(x => ({ label: x.label, kind: 'Lod', act: x.act, words: 'help colour font settings' }))]
      .filter(x => !seen.has(x.label) && !!seen.add(x.label)).concat(areasOf(c).map(a => ({ label: a.title, kind: `Questions · ${DOMAIN[a.domain].name}`, act: () => go('deep', a.id), words: a.qs.map(x => x.q).join(' ') })), ev.states.filter(s => s.inScope).map(s => ({ label: s.ctrl.title, kind: `Control ${s.ctrl.id}`, act: () => go('controls', s.ctrl.id), words: s.ctrl.question }))); };
  const frame = { c, ev, go, view, st, step, places, mine, lod, ai, find: () => setFind(true), saved: storageError ? 'Not saved' : c.status === 'final' ? 'Final, read only' : secure ? 'Saved, encrypted' : 'Saved on this computer' };
  return <Locked.Provider value={c.status === 'final'}><div className="shell">
    <Rail {...frame} /><TopBar {...frame} />
    <PasswordDialog c={c} open={pw} onClose={() => setPw(false)} />
    <Find all={spots} open={find} setOpen={setFind} />
    <main className={'page' + (wide ? ' wide' : '')} id="main" ref={main} tabIndex={-1}>
      {storageError && <div className="notice bad" role="alert">{storageError}</div>}{reserve && !storageError && <Reserve />}
      {tool && <button className="link back" onClick={() => go('checks')}>← {step?.sections.some(x => x.view === 'testing') ? 'Other checks' : 'Extra checks'}</button>}
      {!step && !['overview', 'partner', 'fill', 'evidence', 'ai'].includes(view) && <button className="link back" onClick={() => history.back()}>← Back</button>}
      <Guard key={view} c={c}><V c={c} ev={ev} up={up} go={go} sub={sub} mode={mode} /></Guard>
      {after && !((view === 'controls' || view === 'deep' || own) && sub && sub !== 'shows') && <div className="onward noprint"><Btn kind="primary" onClick={() => go(after.view)}>Continue to {after.label.toLowerCase()} →</Btn></div>}
      {tool && !(view === 'testing' && sub) && <div className="onward noprint"><Btn onClick={() => go('checks')}>Done, back to extra checks</Btn></div>}
    </main>
    <Toast />
    <ExportDialog c={c} secure={secure} open={exp} onClose={() => setExp(false)} />
  </div></Locked.Provider>;
}

function Toast() {
  const { undo } = useStore();
  useEffect(() => { if (!undo) return; const t = setTimeout(clearUndo, 12000); return () => clearTimeout(t); }, [undo]);
  return <div className="toast-wrap" role="status">{undo && <div className="toast"><span>{undo.label}</span><button onClick={undoLast}>Undo</button></div>}</div>;
}

function ExportDialog({ c, secure, open, onClose }: { c: Case; secure: boolean; open: boolean; onClose: () => void }) {
  const [pass, setPass] = useState(''), [pass2, setPass2] = useState('');
  const short = !!pass && pass.length < 12, differ = !!pass && pass !== pass2;
  const shut = () => { setPass(''); setPass2(''); onClose(); }, save = async () => { if (short || differ) return; download(await exportCase(c, pass), fileName(c)); shut(); };
  return <Modal open={open} onClose={shut} title="Save a copy to a file" onSubmit={save}>
    <p>The file holds the whole assessment. Set a passphrase if it contains personal data, suspicions or anything sensitive, and store it where your organisation's rules allow.</p>
    {secure && <p className="notice"><b>The file does not get the password of this assessment.</b> Set a passphrase here too, or anyone who has the file can read it.</p>}
    <div className="stack">
      <Field label="Passphrase (optional)" hint={short ? 'Use at least 12 characters.' : 'Lod cannot recover a lost passphrase.'}><input type="password" value={pass} onChange={e => setPass(e.target.value)} autoComplete="new-password" /></Field>
      {pass && <Field label="Repeat the passphrase" hint={differ && pass2 ? 'The two do not match yet.' : undefined}><input type="password" value={pass2} onChange={e => setPass2(e.target.value)} autoComplete="new-password" /></Field>}
    </div>
    <div className="row dlg"><Btn type="submit" kind="primary" disabled={short || differ}>{pass ? 'Save with passphrase' : 'Save without passphrase'}</Btn><Btn onClick={shut}>Cancel</Btn></div>
  </Modal>;
}

function Home() {
  const s = useStore();
  const [newOpen, setNew] = useState(false), [imp, setImp] = useState(false), [pw, setPw] = useState<string | null>(null);
  const shut = Object.entries(s.guarded).filter(([id]) => !s.cases[id]).sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  const cases = Object.values(s.cases).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  useEffect(() => { document.title = 'Lod — partner control assessment'; }, []);
  const demo = () => { const d = demoCase(); putCase(d); nav('c', d.id, 'overview'); };
  return <>
    <header className="top"><a className="brand" href="#/"><LodName size={30} /><Version /></a><OwnPlate /><span className="grow" />
      <a href="#/library">Control library</a><a href="guide.html">Guide</a><a href="#/look">Appearance</a></header>
    <main><div className={'hero' + (cases.length || shut.length ? ' compact' : '')}><div className="hero-in"><div><h1>Can this partner handle the money?</h1>
      <p>Lod takes you through the assessment in five steps, asks one question at a time and works out what the answers add up to.</p>
      <div className="row"><Btn kind="accent" onClick={() => setNew(true)}>Start an assessment</Btn><Btn onClick={demo}>Look at an example</Btn><Btn onClick={() => setImp(true)}>Open a saved file</Btn></div></div>
      <div className="hang" aria-hidden="true"><Plumb size={190} /></div></div></div>
    <div className="page home">
      {s.storageError && <div className="notice bad">{s.storageError}</div>}{s.reserve && !s.storageError && <Reserve />}
      {s.broken.map(b => <div key={b.id} className="notice bad"><b>One assessment is damaged and cannot be opened.</b> Your other assessments are not affected. <div className="row gap"><Btn small onClick={() => download(new Blob([JSON.stringify({ lod: 1, encrypted: false, case: b.raw }, null, 1)], { type: 'application/json' }), `damaged_${b.id}.lod.json`)}>Save what is left to a file</Btn><Btn small kind="danger" onClick={() => { if (confirm('Delete the damaged assessment from this computer? This cannot be undone.')) deleteCase(b.id); }}>Delete it</Btn></div></div>)}
      {cases.length + shut.length > 0 && <><h2>Your assessments</h2><div className="cases">{cases.map(c => { const ev = evaluate(c), v = VERDICT[ev.verdict], nx = nextStep(c, ev); const scope = ev.states.filter(x => x.inScope); const od = c.actions.filter(a => overdueDays(a) > 0).length;
        return <article key={c.id} className="case">
          <div className="case-main"><h3><a href={`#/c/${c.id}/overview`}>{c.partner.name || 'Unnamed partner'}</a></h3>
            <p className="small soft">{engType(c.engagement.type)?.label ?? 'Type not chosen'} · {c.engagement.date}{c.demo ? ' · example with invented data' : ''}{s.guarded[c.id] ? ' · open, has a password' : ''}</p>
            <p className="small">{c.status === 'final' ? 'Final and locked' : <>Next: {nx.title.toLowerCase()}</>}{od > 0 && <> · <b style={{ color: 'var(--bad)' }}>{od} overdue</b></>}</p></div>
          <div className="case-side"><Pill tone={ev.verdict === 'INCOMPLETE' ? 'neutral' : toneOfVerdict(v.tone)}>{ev.verdict === 'INCOMPLETE' ? 'In progress' : v.short}</Pill><Meter value={scope.length ? scope.filter(x => x.status !== 'unaddressed').length / scope.length : 0} /></div>
          <Menu label="Options"><button onClick={() => setPw(c.id)}>{s.guarded[c.id] ? 'Change or remove the password' : 'Set a password'}</button>{s.guarded[c.id] && <button onClick={() => lockAll()}>Lock now</button>}<button onClick={() => { const n = followOn(c, ev); putCase(n, c.id); nav('c', n.id, 'engagement'); }}>Start the next assessment of this partner</button>
            <button className="danger" onClick={() => { if (confirm(`Delete the assessment of ${c.partner.name || 'this partner'} from this computer? This cannot be undone. Save a copy first if you need it.`)) deleteCase(c.id); }}>Delete</button></Menu>
        </article>; })}
        {shut.map(([id, g]) => <article key={id} className="case shut"><div className="case-main"><h3><a href={`#/c/${id}/overview`}>{g.label || 'Locked assessment'}</a></h3><p className="small soft">Locked with a password · last changed {g.updatedAt.slice(0, 10)}</p></div>
          <Menu label="Options"><button onClick={() => nav('c', id, 'overview')}>Open with the password</button><button className="danger" onClick={() => { if (confirm(`Delete “${g.label || 'Locked assessment'}” from this computer? This cannot be undone, with or without the password.`)) deleteCase(id); }}>Delete</button></Menu></article>)}</div>
        {pw && s.cases[pw] && <PasswordDialog c={s.cases[pw]} open onClose={() => setPw(null)} />}</>}
      <h2>Forms for work outside Lod</h2>
      <div className="grid2"><Panel title="On paper"><p>Print the questions and fill them in with a pen. Lod reads the scan.</p><a className="btn" href="#/paper">Print or upload</a></Panel>
        <Panel title="In Word"><p>Blank templates, with your own logo if you have added one.</p><div className="row"><Menu label="Choose a template"><WordBtn kind="self" label="Self-assessment" /><WordBtn kind="response" label="Management response" /><WordBtn kind="plan" label="Action plan" /><WordBtn kind="report" label="Final report" /><WordBtn kind="spot" label="Spot check" /></Menu><LogoBtn /></div></Panel></div>
      <div className="promise"><h2>Your data stays here</h2>
        <p>Everything is stored in this browser on this computer. You can set a password on any assessment, and it is then stored encrypted. Nothing is sent anywhere, and these pages cannot make network connections. The one exception is AI help, which is optional: if you use it, the documents you choose go to the AI service you choose. Clearing your browser data deletes your assessments, so save a copy to a file. Never record the identity of a survivor or whistleblower.</p>
        <p className="small soft">A personal project by Elies Bazine. It does not represent my employer. Check every requirement against your donor's rules and the signed agreement.</p></div>
      <NewCase open={newOpen} onClose={() => setNew(false)} /><ImportCase open={imp} onClose={() => setImp(false)} />
    </div></main></>;
}

function NewCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [type, setType] = useState<string>(''), [partner, setPartner] = useState(''), [controller, setController] = useState('');
  const ready = !!type && !!partner.trim(), shut = () => { setType(''); setPartner(''); onClose(); };
  const start = () => { if (!ready) return; const c = newCase({ type: type as Case['engagement']['type'], partner: partner.trim(), controller: controller.trim() }); putCase(c); shut(); nav('c', c.id, 'engagement'); };
  return <Modal open={open} onClose={shut} title="Start an assessment" onSubmit={start}>
    <div className="stack">
      <Field label="Who are you assessing?"><Text value={partner} onChange={setPartner} placeholder="Partner's name" /></Field>
      <div className="field"><span>What kind of assessment is it?</span><Choice aria="Type of assessment" value={type} onChange={v => setType(v ?? '')} options={typesFor().map(e => ({ value: e.id as string, label: e.label, text: e.hint }))} /></div>
      <Field label="Your name (optional)"><Text value={controller} onChange={setController} /></Field>
    </div>
    <div className="row dlg"><Btn type="submit" kind="primary" disabled={!ready}>Start</Btn><Btn onClick={shut}>Cancel</Btn></div>
  </Modal>;
}
function ImportCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState(''), [pass, setPass] = useState(''), [round, setRound] = useState(0), [err, setErr] = useState('');
  const { cases, guarded } = useStore();
  const locked = (() => { try { return !!JSON.parse(text).encrypted; } catch { return false; } })();
  const shut = () => { setText(''); setPass(''); setErr(''); setRound(n => n + 1); onClose(); };
  const openIt = async () => { try { const c = await readFile(text, pass); if (cases[c.id] || guarded[c.id]) { c.id = newCase().id; c.log = [...c.log, { at: new Date().toISOString(), who: c.engagement.controller, what: 'Opened from a file as a copy; a case with the same ID already exists on this computer' }]; } putCase(c); shut(); nav('c', c.id, 'overview'); }
    catch (e) { setErr((e as Error).message); } };
  return <Modal open={open} onClose={shut} title="Open a saved file" onSubmit={() => { if (text && (!locked || pass)) openIt(); }}>
    <div className="stack"><Field label="Lod file (.lod.json)"><input key={round} type="file" accept=".json,application/json" onChange={async e => { setErr(''); setText(''); setPass(''); const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></Field>
      {locked && <Field label="Passphrase"><input type="password" value={pass} onChange={e => setPass(e.target.value)} /></Field>}</div>
    {err && <div className="notice bad" role="alert" style={{ marginTop: 12 }}>{err}</div>}
    <div className="row dlg"><Btn type="submit" kind="primary" disabled={!text || (locked && !pass)}>Open</Btn><Btn onClick={shut}>Cancel</Btn></div>
  </Modal>;
}
