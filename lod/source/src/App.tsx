import type React from "react";
import { useEffect, useMemo, useState } from 'react';
import { CONCLUSION_LABEL } from './engine/assess';
import { evaluate, exceptionDone, findingOpen, overdueDays, VERDICT, type Evaluation } from './engine/decide';
import { ENG_TYPES, engType } from './engine/defaults';
import { demoCase } from './engine/demo';
import { newCase } from './engine/newCase';
import type { Case } from './engine/types';
import { deleteCase, download, exportCase, fileName, load, putCase, readFile, updateCase, useStore } from './store';
import { Btn, Field, Locked, Modal, Pill, PlumbMark, Select, Text } from './ui/kit';
import { Controls } from './views/Controls';
import { Overview } from './views/Overview';
import { Context, Engagement, Evidence } from './views/prepare';
import { Audits, Budget, CorruptionMap, Delivery, Finance, Forwarding, Testing } from './views/assess';
import { Conclusions, Disbursement, Exceptions, Findings, Outputs, Risks } from './views/conclude';
import { Report } from './views/Report';
import { Library, Method, Trail } from './views/admin';

export interface ViewProps { c: Case; ev: Evaluation; up: (fn: (c: Case) => void, log?: string) => void; go: (view: string, sub?: string) => void; sub?: string }

const VIEWS: Record<string, { label: string; C: (p: ViewProps) => React.JSX.Element }> = {
  overview: { label: 'Overview', C: Overview },
  engagement: { label: 'Engagement and gate', C: Engagement }, context: { label: 'Context risk', C: Context }, evidence: { label: 'Evidence', C: Evidence },
  controls: { label: 'Controls', C: Controls }, forwarding: { label: 'Forwarding', C: Forwarding }, audits: { label: 'Audits', C: Audits },
  budget: { label: 'Budget screen', C: Budget }, finance: { label: 'Financial health', C: Finance }, delivery: { label: 'Delivery check', C: Delivery },
  map: { label: 'Corruption map', C: CorruptionMap }, testing: { label: 'Testing', C: Testing },
  exceptions: { label: 'Exceptions', C: Exceptions }, findings: { label: 'Findings and actions', C: Findings }, risks: { label: 'Risk register', C: Risks },
  disbursement: { label: 'Disbursement', C: Disbursement }, conclusions: { label: 'Conclusions', C: Conclusions }, outputs: { label: 'Outputs', C: Outputs },
  report: { label: 'Report', C: Report }, method: { label: 'Methodology', C: Method }, trail: { label: 'Audit trail', C: Trail },
};
const GROUPS: [string, string[]][] = [
  ['', ['overview']], ['Prepare', ['engagement', 'context', 'evidence']],
  ['Assess', ['controls', 'forwarding', 'audits', 'budget', 'finance', 'delivery', 'map', 'testing']],
  ['Conclude', ['exceptions', 'findings', 'risks', 'disbursement', 'conclusions', 'outputs', 'report']],
  ['Case', ['method', 'trail']],
];

function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\/?/, '').split('/');
}
export const nav = (...parts: string[]) => { location.hash = '/' + parts.filter(Boolean).join('/'); };

function useTheme() {
  const [t, setT] = useState(() => { try { return localStorage.getItem('lod-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch { return 'light'; } });
  useEffect(() => { document.documentElement.dataset.theme = t; try { localStorage.setItem('lod-theme', t); } catch { /* ignore */ } }, [t]);
  return [t, () => setT(t === 'dark' ? 'light' : 'dark')] as const;
}

export default function App() {
  const s = useStore();
  const [theme, toggle] = useTheme();
  useEffect(() => { load(); }, []);
  const [route, id, view = 'overview', sub] = useHash();
  if (!s.ready) return <div className="empty">Opening…</div>;
  if (route === 'library') return <Standalone theme={theme} toggle={toggle}><Library /></Standalone>;
  const c = route === 'c' ? s.cases[id] : undefined;
  if (!c) return <Home theme={theme} toggle={toggle} />;
  return <CaseShell key={c.id} c={c} view={VIEWS[view] ? view : 'overview'} sub={sub} theme={theme} toggle={toggle} />;
}

function Standalone({ children, theme, toggle }: { children: React.ReactNode; theme: string; toggle: () => void }) {
  return <div className="main" style={{ height: '100%' }}><div className="bar"><a className="btn small" href="#/">← Cases</a><span className="grow" /><Btn small onClick={toggle}>{theme === 'dark' ? 'Light' : 'Dark'}</Btn></div><div className="page">{children}</div></div>;
}

function CaseShell({ c, view, sub, theme, toggle }: { c: Case; view: string; sub?: string; theme: string; toggle: () => void }) {
  const ev = useMemo(() => evaluate(c), [c]);
  const up = (fn: (c: Case) => void, log?: string) => updateCase(c.id, fn, log);
  const go = (v: string, s?: string) => nav('c', c.id, v, s ?? '');
  const [exp, setExp] = useState(false);
  useEffect(() => { document.title = `${VIEWS[view].label} · ${c.partner.acronym || c.partner.name || 'Case'} · Lod`; }, [view, c.partner.name, c.partner.acronym]);
  const counts: Record<string, [number, string]> = {
    controls: [ev.states.filter(x => x.inScope && x.status === 'unaddressed').length, ''],
    exceptions: [ev.exceptions.filter(x => !exceptionDone(c, x)).length, 'warn'],
    findings: [c.findings.filter(f => findingOpen(c, f)).length, c.findings.some(f => f.severity === 'Critical' && findingOpen(c, f)) ? 'bad' : ''],
    conclusions: [ev.checks.filter(x => !x.ok).length, 'warn'],
  };
  const V = VIEWS[view].C;
  const tone = VERDICT[ev.verdict].tone;
  const [menu, setMenu] = useState(false);
  return <Locked.Provider value={c.status === 'final'}>
    <div className="app">
      <aside className={'side' + (menu ? ' open' : '')} aria-label="Case navigation">
        <div className="spread"><a className="brand" href="#/"><PlumbMark /><b>LOD</b></a>
          <button className="menu-btn" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? 'Close menu' : 'Menu'}</button></div>
        <div className="case-name"><strong>{c.partner.name || 'Unnamed partner'}</strong>{engType(c.engagement.type)?.label ?? 'Engagement type not set'}{c.demo && ' · demo'}</div>
        <nav className="nav">
          {GROUPS.map(([g, items]) => <div key={g}>{g && <div className="grp">{g}</div>}
            {items.map(k => { const [n, t] = counts[k] ?? [0, '']; return <button key={k} aria-current={view === k ? 'page' : undefined} onClick={() => { go(k); setMenu(false); }}>
              <span>{VIEWS[k].label}</span>{n > 0 && <span className={'cnt ' + t}>{n}</span>}</button>; })}
          </div>)}
        </nav>
        <div className="foot">
          <button onClick={() => nav('library')}>Control library</button>
          <a href="guide.html" style={{ color: 'var(--slate-soft)', textDecoration: 'none' }}>Guide</a>
          <button onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
          <button onClick={() => nav('')}>Close case</button>
        </div>
      </aside>
      <div className="main">
        <header className="bar">
          <span className="grow"><b>{VIEWS[view].label}</b> <span className="soft">· {c.partner.acronym || c.partner.name}</span></span>
          <Pill tone={c.status === 'final' ? 'good' : c.status === 'draft' ? 'neutral' : 'info'}>{{ draft: 'Draft', review: 'In review', reviewed: 'Reviewed', final: 'Final — locked' }[c.status]}</Pill>
          <Pill tone={tone === 'good' ? 'good' : tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'neutral'}>{VERDICT[ev.verdict].short}</Pill>
          <Btn small onClick={() => setExp(true)}>Export</Btn>
        </header>
        <main className="page" id="main"><V c={c} ev={ev} up={up} go={go} sub={sub} /></main>
      </div>
    </div>
    <ExportDialog c={c} open={exp} onClose={() => setExp(false)} />
  </Locked.Provider>;
}

function ExportDialog({ c, open, onClose }: { c: Case; open: boolean; onClose: () => void }) {
  const [pass, setPass] = useState(''), [pass2, setPass2] = useState('');
  return <Modal open={open} onClose={onClose} title="Export this case">
    <p>The file holds everything in the case. Encrypt it if it contains personal data, suspicions or anything sensitive — store it where your organisation's rules for sensitive information allow.</p>
    <div className="grid2">
      <Field label="Passphrase (leave empty for an unencrypted file)"><input type="password" value={pass} onChange={e => setPass(e.target.value)} autoComplete="new-password" /></Field>
      <Field label="Repeat passphrase"><input type="password" value={pass2} onChange={e => setPass2(e.target.value)} autoComplete="new-password" /></Field>
    </div>
    {pass && pass.length < 12 && <p className="small soft">Use at least 12 characters. Lod cannot recover a lost passphrase.</p>}
    <div className="row" style={{ marginTop: 14 }}>
      <Btn kind="primary" disabled={pass !== pass2 || (!!pass && pass.length < 12)} onClick={async () => { download(await exportCase(c, pass), fileName(c)); onClose(); }}>{pass ? 'Export encrypted' : 'Export unencrypted'}</Btn>
      <Btn onClick={onClose}>Cancel</Btn>
    </div>
  </Modal>;
}

function Home({ theme, toggle }: { theme: string; toggle: () => void }) {
  const s = useStore();
  const [newOpen, setNew] = useState(false), [imp, setImp] = useState(false);
  const cases = Object.values(s.cases).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  useEffect(() => { document.title = 'Lod — partner control assessment'; }, []);
  return <div className="main" style={{ height: '100%' }}><div className="home">
    <div className="hero"><span style={{ color: 'var(--ink)' }}><PlumbMark size={86} /></span>
      <div><h1>LOD</h1><p>Hold a plumb line to the partner. Capacity, internal control and follow-up across the grant cycle.</p></div></div>
    {s.storageError && <div className="notice bad">{s.storageError}</div>}
    <div className="row" style={{ marginBottom: 18 }}>
      <Btn kind="primary" onClick={() => setNew(true)}>New case</Btn>
      <Btn onClick={() => setImp(true)}>Open a case file</Btn>
      <Btn onClick={() => { const d = demoCase(); putCase(d); nav('c', d.id, 'overview'); }}>Open the demo case</Btn>
      <a className="btn" href="#/library">Control library</a>
      <a className="btn" href="guide.html">Guide</a>
      <Btn onClick={toggle}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</Btn>
    </div>
    <h2>Cases on this computer</h2>
    {!cases.length ? <div className="panel empty">No cases yet. Start a new case or open the demo with invented data.</div> :
      <div className="cards">{cases.map(c => { const ev = evaluate(c); const v = VERDICT[ev.verdict]; return <div key={c.id} className="card" role="button" tabIndex={0}
        onKeyDown={e => e.key === 'Enter' && nav('c', c.id, 'overview')} onClick={() => nav('c', c.id, 'overview')}>
        <div className="spread"><h3>{c.partner.acronym || c.partner.name || 'Unnamed'}</h3><Pill tone={v.tone === 'good' ? 'good' : v.tone === 'bad' ? 'bad' : v.tone === 'warn' ? 'warn' : 'neutral'}>{v.short}</Pill></div>
        <div className="small">{c.partner.name}</div>
        <div className="small soft">{engType(c.engagement.type)?.label ?? '—'} · {c.engagement.date} · {CONCLUSION_LABEL[ev.overall]}{c.demo ? ' · demo' : ''}</div>
        <div className="small faint">Updated {c.updatedAt.slice(0, 16).replace('T', ' ')} · {c.actions.filter(a => overdueDays(a) > 0).length} overdue action(s)</div>
        <div className="row" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}><Btn small onClick={() => { const n = structuredClone(c); n.id = newCase().id; n.status = 'draft'; n.finalised = null; n.createdAt = n.updatedAt = new Date().toISOString();
          for (const [k, r] of Object.entries(n.ratings)) { const prev = ev.states.find(x => x.ctrl.id === k)?.effective ?? null; n.ratings[k] = { ...r, previous: prev, design: null, oe: null, evidence: '', refs: [], observation: '', testRef: '', self: null, scopeReason: '' }; }
          n.engagement.type = ''; n.log = [{ at: n.createdAt, who: n.engagement.controller, what: `Started from ${c.partner.acronym || c.partner.name} ${c.engagement.date}; previous ratings carried over` }];
          putCase(n); nav('c', n.id, 'engagement'); }} >Next engagement</Btn>
          <Btn small kind="danger" onClick={() => { if (confirm(`Delete the case for ${c.partner.name || 'this partner'} from this computer? Export it first if you need it.`)) deleteCase(c.id); }}>Delete</Btn></div>
      </div>; })}</div>}
    <h2>Privacy</h2>
    <p className="soft">Lod runs entirely in this browser. Cases are stored on this computer only, nothing is sent anywhere, and the page is not allowed to make network connections. Export a case to move it or keep a copy; encrypt it with a passphrase if it holds sensitive information. Never record the identity of a survivor or whistleblower in Lod.</p>
    <p className="small faint">A personal project by Elies Bazine. It does not represent my employer. Check every requirement against the rules of the donor you work for and the signed agreement.</p>
    <NewCase open={newOpen} onClose={() => setNew(false)} />
    <ImportCase open={imp} onClose={() => setImp(false)} />
  </div></div>;
}

function NewCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [type, setType] = useState(''), [partner, setPartner] = useState(''), [controller, setController] = useState('');
  return <Modal open={open} onClose={onClose} title="New case">
    <div className="grid2">
      <Field label="Engagement type" wide><Select value={type} onChange={setType} options={ENG_TYPES.map(e => ({ value: e.id, label: `${e.label} — ${e.hint}` }))} /></Field>
      <Field label="Partner name"><Text value={partner} onChange={setPartner} /></Field>
      <Field label="Controller"><Text value={controller} onChange={setController} /></Field>
    </div>
    <div className="row" style={{ marginTop: 14 }}>
      <Btn kind="primary" disabled={!type || !partner.trim()} onClick={() => { const c = newCase({ type: type as Case['engagement']['type'], partner, controller }); putCase(c); onClose(); nav('c', c.id, 'engagement'); }}>Create</Btn>
      <Btn onClick={onClose}>Cancel</Btn>
    </div>
  </Modal>;
}
function ImportCase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState(''), [pass, setPass] = useState(''), [err, setErr] = useState('');
  const { cases } = useStore();
  return <Modal open={open} onClose={onClose} title="Open a case file">
    <Field label="Case file (.lod.json)"><input type="file" accept=".json,application/json" onChange={async e => { setErr(''); const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></Field>
    <Field label="Passphrase, if the file is encrypted"><input type="password" value={pass} onChange={e => setPass(e.target.value)} /></Field>
    {err && <div className="notice bad" style={{ marginTop: 10 }}>{err}</div>}
    <div className="row" style={{ marginTop: 14 }}>
      <Btn kind="primary" disabled={!text} onClick={async () => { try { const c = await readFile(text, pass); if (cases[c.id]) { c.id = newCase().id; c.log = [...c.log, { at: new Date().toISOString(), who: c.engagement.controller, what: 'Opened from a file as a copy; a case with the same ID already exists on this computer' }]; } putCase(c); onClose(); nav('c', c.id, 'overview'); } catch (e) { setErr((e as Error).message); } }}>Open</Btn>
      <Btn onClick={onClose}>Cancel</Btn>
    </div>
  </Modal>;
}
