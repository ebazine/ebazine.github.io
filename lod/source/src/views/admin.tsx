import { placesOf } from '../engine/frameworks';
import { GRANT_SIZE } from '../engine/org';
import { useContext, useState } from 'react';
import { SPOT_LIMIT } from '../engine/spot';
import type { ViewProps } from '../App';
import { CONTEXT_FACTORS, DEFAULT_METHOD, FIN_INDICATORS } from '../engine/defaults';
import { CONTROLS, DOMAINS } from '../engine/library';
import type { Method } from '../engine/types';
import { Btn, Check, EditBtn, Field, Locked, Panel, Pill, Scroll, Select, TierTag } from '../ui/kit';

/** A setting is saved, and written to the audit trail, when the person leaves the field. Otherwise "25" would pass through "2". */
function Limit({ value, save, min, max, whole, empty, aria }: { value: number | null; save: (v: number | null) => void; min: number; max: number; whole?: boolean; empty?: boolean; aria?: string }) {
  const locked = useContext(Locked), [t, setT] = useState<string | null>(null), [wrong, setWrong] = useState(false);
  const commit = () => { if (t === null) return; const n = t.trim() === '' ? null : Number(t); setT(null);
    if (n === null ? !empty : !(n >= min && n <= max) || (whole && n % 1 !== 0)) { setWrong(true); return; } if (n !== value) save(n); };
  return <><input type="number" inputMode="decimal" step="any" className="num" aria-label={aria} disabled={locked} value={t ?? value ?? ''} onChange={e => { setT(e.target.value); setWrong(false); }} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
    {wrong && <small role="alert" style={{ color: 'var(--bad)' }}>Not changed. Use a {whole ? 'whole number' : 'number'} from {min} to {max}.</small>}</>;
}
function Words({ value, save, rows, aria }: { value: string; save: (v: string) => void; rows?: number; aria?: string }) {
  const locked = useContext(Locked), [t, setT] = useState<string | null>(null), p = { 'aria-label': aria, disabled: locked, value: t ?? value, onChange: (e: { target: { value: string } }) => setT(e.target.value), onBlur: () => { const n = t?.trim(); setT(null); if (n && n !== value) save(n); } };
  return rows ? <textarea rows={rows} {...p} /> : <input {...p} />;
}

export function Method({ c, up }: ViewProps) {
  const m = c.method, big = 1e12;
  const set = (label: string, fn: (m: Method) => void, before: unknown, after: unknown) => up(x => fn(x.method), `Methodology: ${label} changed from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
  const num = (label: string, value: number, min: number, max: number, fn: (m: Method, v: number) => void, o: { whole?: boolean; aria?: string } = {}) => <Limit value={value} min={min} max={max} {...o} save={v => set(label, x => fn(x, v as number), value, v)} />;
  const words = (label: string, value: string, fn: (m: Method, v: string) => void, o: { rows?: number; aria?: string } = {}) => <Words value={value} {...o} save={v => set(label, x => fn(x, v), value, v)} />;
  const [t1, t2, t3] = m.contextThresholds, weight = Object.values(m.contextWeights).reduce((a, b) => a + b, 0);
  return <>
    <h1>Method settings</h1>
    <p className="lead">The limits and scales this assessment uses. You rarely need to touch them. Every change is written to the audit trail with the old and new value. The integrity rules are fixed and cannot be switched off: no positive recommendation while the assessment is incomplete, critical findings block, evidence sets a limit to the rating, and exceptions need an authority.</p>
    <Panel title="Ratings and conclusions">
      <div className="grid3">
        <Field label="Highest rating when “partly verified”">{num('cap partly', m.capPartly, m.capAsserted, 4, (x, v) => { x.capPartly = v; }, { whole: true })}</Field>
        <Field label="Highest rating when “asserted only”">{num('cap asserted', m.capAsserted, 1, Math.min(3, m.capPartly), (x, v) => { x.capAsserted = v; }, { whole: true })}</Field>
        <Field label="Highest rating when practice cannot be tested yet">{num('cap not testable', m.capNotTestable, 1, 4, (x, v) => { x.capNotTestable = v; }, { whole: true })}</Field>
        <Field label="Inadequate when this share of rated controls is below the level needed" hint="0.5 = half">{num('inadequate share', m.inadequateShare, 0.05, 1, (x, v) => { x.inadequateShare = v; })}</Field>
        <Field label="Conditions when this share of standard controls is below the level needed">{num('conditions share', m.conditionsShare, 0.01, 1, (x, v) => { x.conditionsShare = v; })}</Field>
        <Field label="Delivery gap that raises a red flag (points)">{num('delivery gap', m.deliveryGap, 1, 100, (x, v) => { x.deliveryGap = v; })}</Field>
        <Field label="Spot check: questioned share that makes the result unsatisfactory (%)">{num('spot check limit', m.spotLimit ?? SPOT_LIMIT, 0.1, 100, (x, v) => { x.spotLimit = v; })}</Field>
        {(['Small grant: up to', 'Large grant: from'] as const).map((l, i) => { const now = m.grantSize ?? GRANT_SIZE; return <Field key={l} label={l} hint="Euros a year. Used to suggest the level of practice.">{num(l.toLowerCase(), now[i], i ? now[0] : 1, i ? big : now[1], (x, v) => { const y = [...(x.grantSize ?? GRANT_SIZE)] as [number, number]; y[i] = v; x.grantSize = y; })}</Field>; })}
        <div className="field"><span>Quality review</span><Check checked={m.qaRequired} onChange={v => set('quality review required', x => { x.qaRequired = v; }, m.qaRequired, v)} label="A second reviewer must sign before finalising" /></div>
      </div>
    </Panel>
    <Panel title="Context risk">
      <div className="grid3">{([['Low → Medium', 1, t2], ['Medium → High', t1, t3], ['High → Very high', t2, 4]] as const).map(([l, low, top], i) => <Field key={l} label={`Index threshold ${l}`}>{num(`context threshold ${i + 1}`, m.contextThresholds[i], low, top, (x, v) => { x.contextThresholds[i] = v; })}</Field>)}</div>
      <table style={{ marginTop: 10 }}><thead><tr><th>Question</th><th>Weight</th></tr></thead><tbody>{CONTEXT_FACTORS.map(f => { const w = m.contextWeights[f.id] ?? f.weight; return <tr key={f.id}><td>{f.label}</td><td style={{ width: 120 }}>{num(`weight ${f.id}`, w, weight > w ? 0 : 0.1, 100, (x, v) => { x.contextWeights[f.id] = v; }, { aria: `Weight ${f.label}` })}</td></tr>; })}</tbody></table>
    </Panel>
    <Panel title="Sample size by context level">
      <div className="grid3">{Object.keys(m.sampleSizes).map(k => <Field key={k} label={k}>{num(`sample size ${k}`, m.sampleSizes[k], 1, 500, (x, v) => { x.sampleSizes[k] = v; }, { whole: true })}</Field>)}</div>
    </Panel>
    <Panel title="Risk matrix (match the labels to your organisation's risk scale)">
      {([['Likelihood', 'likelihoodLabels'], ['Consequence', 'consequenceLabels']] as const).map(([l, key]) => <div key={key} className="grid4" style={{ marginBottom: 12 }}>{[0, 1, 2, 3].map(i => <Field key={i} label={`${l} ${i + 1}`}>{words(`${l.toLowerCase()} label ${i + 1}`, m[key][i] ?? '', (x, v) => { x[key] = [0, 1, 2, 3].map(k => k === i ? v : x[key][k] ?? ''); })}</Field>)}</div>)}
      <div className="scroll"><table style={{ marginTop: 10, maxWidth: 640 }}><thead><tr><th>Likely / bad</th>{[0, 1, 2, 3].map(j => <th key={j}>{j + 1} {m.consequenceLabels[j]}</th>)}</tr></thead><tbody>{m.riskMatrix.map((row, i) => <tr key={i}><th>{i + 1} {m.likelihoodLabels[i]}</th>{row.map((v, j) => <td key={j}><Select aria={`Level ${i + 1},${j + 1}`} value={v} blank={null} options={['Low', 'Medium', 'High', 'Very high']} onChange={nv => set(`matrix ${i + 1}×${j + 1}`, x => { x.riskMatrix[i][j] = nv; }, v, nv)} /></td>)}</tr>)}</tbody></table></div>
    </Panel>
    <Panel title="Financial-health limits">
      <table><thead><tr><th>Indicator</th><th>Watch at</th><th>Concern at</th></tr></thead><tbody>{FIN_INDICATORS.map(f => <tr key={f.id}><td>{f.label} <span className="small faint">({f.dir === 'low' ? 'lower is worse' : 'higher is worse'}, {f.unit})</span></td>
        {(['watch', 'concern'] as const).map(k => <td key={k}><Limit empty min={-big} max={big} aria={`${f.label}, ${k}`} value={m.fin[f.id]?.[k] ?? null} save={v => set(`${f.id} ${k}`, x => { x.fin[f.id] = { ...(x.fin[f.id] ?? { watch: null, concern: null }), [k]: v }; }, m.fin[f.id]?.[k] ?? null, v)} /></td>)}</tr>)}</tbody></table>
      <p className="small faint" style={{ marginTop: 8 }}>The defaults are a starting point. Calibrate them to the partner type and funding model.</p>
    </Panel>
    <Panel title="Follow-up intensity matrix">
      {Object.keys(m.fuMatrix).map(k => <div key={k} style={{ marginBottom: 10 }}><b>{k}</b><div className="grid3">{['Adequate', 'Adequate subject to conditions', 'Inadequate or cannot be assessed'].map((h, j) =>
        <Field key={h} label={h}>{words(`follow-up for ${k}, ${h.toLowerCase()}`, m.fuMatrix[k][j], (x, v) => { x.fuMatrix[k][j] = v; }, { rows: 4 })}</Field>)}</div></div>)}
    </Panel>
    <EditBtn kind="danger" onClick={() => { if (confirm('Reset every setting to the defaults?')) up(x => { x.method = structuredClone(DEFAULT_METHOD); }, 'Methodology reset to defaults'); }}>Reset to defaults</EditBtn>
  </>;
}

export function Trail({ c }: ViewProps) {
  return <>
    <h1>Audit trail</h1>
    <p className="lead">Key events in this case: creation, engagement changes, overrides, methodology changes, review, finalisation and reopening.</p>
    <Scroll framed label="Audit trail"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>
      {[...c.log].reverse().map((l, i) => <tr key={i}><td className="mono nowrap">{l.at.slice(0, 16).replace('T', ' ')}</td><td>{l.who || '–'}</td><td>{l.what}</td></tr>)}
    </tbody></table></Scroll>
  </>;
}

export function Library() {
  const [dom, setDom] = useState(''), [tier, setTier] = useState(''), [auth, setAuth] = useState(''), [q, setQ] = useState('');
  const list = CONTROLS.filter(c => (!dom || c.domain === dom) && (!tier || c.tier === tier) && (!auth || c.authority === auth) && (!q || `${c.id} ${c.title} ${c.question} ${c.source} ${c.frameworks} ${placesOf(c.id).flatMap(p => [p.f.name, ...p.items.map(x => `${x.ref} ${x.text}`)]).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const authorities = [...new Set(CONTROLS.map(c => c.authority))];
  return <>
    <h1>Control library</h1>
    <p className="lead">{CONTROLS.length} controls in {DOMAINS.length} domains. Each carries its authority — law, agreement, donor rule, donor guidance or good practice — and its source, so good practice is never presented as a binding rule. Donor rules differ and change; check each source against the rules of the donor you work for before relying on it.</p>
    <div className="row" style={{ marginBottom: 12 }}>
      <select value={dom} onChange={e => setDom(e.target.value)} aria-label="Domain"><option value="">All domains</option>{DOMAINS.map(d => <option key={d.code} value={d.code}>{d.code} · {d.name}</option>)}</select>
      <select value={tier} onChange={e => setTier(e.target.value)} aria-label="Tier"><option value="">All tiers</option><option value="floor">★ Floor</option><option value="critical">◆ Critical</option><option value="standard">Standard</option></select>
      <select value={auth} onChange={e => setAuth(e.target.value)} aria-label="Authority"><option value="">All authorities</option>{authorities.map(a => <option key={a}>{a}</option>)}</select>
      <input placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" style={{ maxWidth: 260 }} />
      <span className="soft small">{list.length} shown</span>
    </div>
    <Scroll framed label="Controls"><table><thead><tr><th>ID</th><th>Control</th><th>Tier</th><th>Authority and source</th><th>Stages</th><th>Applies</th></tr></thead><tbody>
      {list.map(c => <tr key={c.id}><td className="mono">{c.id}</td><td><b>{c.title}</b><div className="small soft">{c.question}</div>{c.parts && <div className="small soft">{c.parts.map(p => p.text + (p.must ? ' (must hold)' : '')).join('; ')}</div>}</td><td><TierTag tier={c.tier} />{c.depth === 'extended' && <div><span className="tag">Extended</span></div>}</td>
        <td><Pill tone={c.authority === 'Good practice' ? 'neutral' : c.authority === 'Law' || c.authority === 'Agreement' ? 'info' : 'warn'}>{c.authority}</Pill><div className="small soft">{c.source}</div><div className="small soft">{[...placesOf(c.id).map(p => `${p.f.short}: ${p.items.map(x => x.ref).join(', ')}`), c.frameworks].filter(Boolean).join(' · ')}</div></td>
        <td className="mono small">{c.stages.replace(/[SRC]/g, '')}</td><td className="small">{c.appliesIf || 'Always'}</td></tr>)}
    </tbody></table></Scroll>
    <p className="small faint" style={{ marginTop: 10 }}>Stages: A full appraisal · M amendment · F follow-up of controls. ★ floor controls cannot be compensated; ◆ critical controls are defined by this framework as fiduciary essentials.</p>
    <Btn onClick={() => history.back()}>Back</Btn>
  </>;
}
