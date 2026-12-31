import { useState } from 'react';
import { SPOT_LIMIT } from '../engine/spot';
import type { ViewProps } from '../App';
import { CONTEXT_FACTORS, DEFAULT_METHOD, FIN_INDICATORS } from '../engine/defaults';
import { CONTROLS, DOMAINS } from '../engine/library';
import type { Method } from '../engine/types';
import { Btn, Check, EditBtn, Field, Num, Panel, Pill, Select, Text, TierTag } from '../ui/kit';

export function Method({ c, up }: ViewProps) {
  const m = c.method;
  const set = (label: string, fn: (m: Method) => void, before: unknown, after: unknown) => up(x => fn(x.method), `Methodology: ${label} changed from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
  return <>
    <h1>Method settings</h1>
    <p className="lead">The limits and scales this assessment uses. You rarely need to touch them. Every change is written to the audit trail with the old and new value. The integrity rules — no positive recommendation while the assessment is incomplete, critical findings block, evidence rules, authorised exceptions — are fixed and cannot be switched off.</p>
    <Panel title="Ratings and conclusions">
      <div className="grid3">
        <Field label="Cap for 'partly verified'"><Num value={m.capPartly} onChange={v => v && set('cap partly', x => { x.capPartly = v; }, m.capPartly, v)} /></Field>
        <Field label="Cap for 'asserted only'"><Num value={m.capAsserted} onChange={v => v && set('cap asserted', x => { x.capAsserted = v; }, m.capAsserted, v)} /></Field>
        <Field label="Cap when operation is not yet testable"><Num value={m.capNotTestable} onChange={v => v && set('cap not testable', x => { x.capNotTestable = v; }, m.capNotTestable, v)} /></Field>
        <Field label="Inadequate when this share of rated controls is at 2 or below" hint="0.5 = half"><Num value={m.inadequateShare} onChange={v => v !== null && set('inadequate share', x => { x.inadequateShare = v; }, m.inadequateShare, v)} /></Field>
        <Field label="Conditions when this share of standard controls is at 2 or below"><Num value={m.conditionsShare} onChange={v => v !== null && set('conditions share', x => { x.conditionsShare = v; }, m.conditionsShare, v)} /></Field>
        <Field label="Delivery gap that raises a red flag (points)"><Num value={m.deliveryGap} onChange={v => v !== null && set('delivery gap', x => { x.deliveryGap = v; }, m.deliveryGap, v)} /></Field>
        <Field label="Spot check: questioned share that makes the result unsatisfactory (%)"><Num value={m.spotLimit ?? SPOT_LIMIT} onChange={v => v !== null && v > 0 && set('spot check limit', x => { x.spotLimit = v; }, m.spotLimit ?? SPOT_LIMIT, v)} /></Field>
        <Field label="Quality review"><Check checked={m.qaRequired} onChange={v => set('quality review required', x => { x.qaRequired = v; }, m.qaRequired, v)} label="A second reviewer must sign before finalising" /></Field>
      </div>
    </Panel>
    <Panel title="Context risk">
      <div className="grid3">{(['Low → Medium', 'Medium → High', 'High → Very high'] as const).map((l, i) => <Field key={l} label={`Index threshold ${l}`}><Num value={m.contextThresholds[i]} onChange={v => v !== null && set(`context threshold ${i + 1}`, x => { x.contextThresholds[i] = v; }, m.contextThresholds[i], v)} /></Field>)}</div>
      <table style={{ marginTop: 10 }}><tbody>{CONTEXT_FACTORS.map(f => <tr key={f.id}><td>{f.label}</td><td style={{ width: 120 }}><Num aria={`Weight ${f.label}`} value={m.contextWeights[f.id]} onChange={v => v !== null && set(`weight ${f.id}`, x => { x.contextWeights[f.id] = v; }, m.contextWeights[f.id], v)} /></td></tr>)}</tbody></table>
    </Panel>
    <Panel title="Sample size by context level">
      <div className="grid3">{Object.keys(m.sampleSizes).map(k => <Field key={k} label={k}><Num value={m.sampleSizes[k]} onChange={v => v !== null && set(`sample size ${k}`, x => { x.sampleSizes[k] = v; }, m.sampleSizes[k], v)} /></Field>)}</div>
    </Panel>
    <Panel title="Risk matrix (match the labels to your organisation's risk scale)">
      <div className="grid2"><Field label="Likelihood labels, 1 to 4"><Text value={m.likelihoodLabels.join(', ')} onChange={v => up(x => { x.method.likelihoodLabels = v.split(',').map(s => s.trim()).slice(0, 4); })} /></Field>
        <Field label="Consequence labels, 1 to 4"><Text value={m.consequenceLabels.join(', ')} onChange={v => up(x => { x.method.consequenceLabels = v.split(',').map(s => s.trim()).slice(0, 4); })} /></Field></div>
      <table style={{ marginTop: 10, maxWidth: 640 }}><tbody>{m.riskMatrix.map((row, i) => <tr key={i}><th>{i + 1} {m.likelihoodLabels[i]}</th>{row.map((v, j) => <td key={j}><Select aria={`Level ${i + 1},${j + 1}`} value={v} blank={null} options={['Low', 'Medium', 'High', 'Very high']} onChange={nv => set(`matrix ${i + 1}×${j + 1}`, x => { x.riskMatrix[i][j] = nv; }, v, nv)} /></td>)}</tr>)}</tbody></table>
    </Panel>
    <Panel title="Financial-health limits">
      <table><thead><tr><th>Indicator</th><th>Watch at</th><th>Concern at</th></tr></thead><tbody>{FIN_INDICATORS.map(f => <tr key={f.id}><td>{f.label} <span className="small faint">({f.dir === 'low' ? 'lower is worse' : 'higher is worse'}, {f.unit})</span></td>
        <td><Num aria="Watch" value={m.fin[f.id]?.watch ?? null} onChange={v => set(`${f.id} watch`, x => { x.fin[f.id] = { ...x.fin[f.id], watch: v }; }, m.fin[f.id]?.watch, v)} /></td>
        <td><Num aria="Concern" value={m.fin[f.id]?.concern ?? null} onChange={v => set(`${f.id} concern`, x => { x.fin[f.id] = { ...x.fin[f.id], concern: v }; }, m.fin[f.id]?.concern, v)} /></td></tr>)}</tbody></table>
      <p className="small faint" style={{ marginTop: 8 }}>The defaults are a starting point. Calibrate them to the partner type and funding model.</p>
    </Panel>
    <Panel title="Follow-up intensity matrix">
      {Object.keys(m.fuMatrix).map(k => <div key={k} style={{ marginBottom: 10 }}><b>{k}</b><div className="grid3">{['Adequate', 'Adequate subject to conditions', 'Inadequate or cannot be assessed'].map((h, j) =>
        <Field key={h} label={h}><textarea rows={4} value={m.fuMatrix[k][j]} disabled={c.status === 'final'} onChange={e => up(x => { x.method.fuMatrix[k][j] = e.target.value; })} /></Field>)}</div></div>)}
    </Panel>
    <EditBtn kind="danger" onClick={() => { if (confirm('Reset every setting to the defaults?')) up(x => { x.method = structuredClone(DEFAULT_METHOD); }, 'Methodology reset to defaults'); }}>Reset to defaults</EditBtn>
  </>;
}

export function Trail({ c }: ViewProps) {
  return <>
    <h1>Audit trail</h1>
    <p className="lead">Key events in this case: creation, engagement changes, overrides, methodology changes, review, finalisation and reopening.</p>
    <div className="tablewrap"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>
      {[...c.log].reverse().map((l, i) => <tr key={i}><td className="mono nowrap">{l.at.slice(0, 16).replace('T', ' ')}</td><td>{l.who || '–'}</td><td>{l.what}</td></tr>)}
    </tbody></table></div>
  </>;
}

export function Library() {
  const [dom, setDom] = useState(''), [tier, setTier] = useState(''), [auth, setAuth] = useState(''), [q, setQ] = useState('');
  const list = CONTROLS.filter(c => (!dom || c.domain === dom) && (!tier || c.tier === tier) && (!auth || c.authority === auth) && (!q || `${c.id} ${c.title} ${c.question} ${c.source}`.toLowerCase().includes(q.toLowerCase())));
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
    <div className="tablewrap"><table><thead><tr><th>ID</th><th>Control</th><th>Tier</th><th>Authority and source</th><th>Stages</th><th>Applies</th></tr></thead><tbody>
      {list.map(c => <tr key={c.id}><td className="mono">{c.id}</td><td><b>{c.title}</b><div className="small soft">{c.question}</div>{c.parts && <div className="small soft">{c.parts.map(p => p.text + (p.must ? ' (must hold)' : '')).join('; ')}</div>}</td><td><TierTag tier={c.tier} />{c.depth === 'extended' && <div><span className="tag">Extended</span></div>}</td>
        <td><Pill tone={c.authority === 'Good practice' ? 'neutral' : c.authority === 'Law' || c.authority === 'Agreement' ? 'info' : 'warn'}>{c.authority}</Pill><div className="small soft">{c.source}</div></td>
        <td className="mono small">{c.stages}</td><td className="small">{c.appliesIf || 'Always'}</td></tr>)}
    </tbody></table></div>
    <p className="small faint" style={{ marginTop: 10 }}>Stages: A full appraisal · S simplified · M amendment · F follow-up · R audit review · C completion. ★ floor controls cannot be compensated; ◆ critical controls are defined by this framework as fiduciary essentials.</p>
    <Btn onClick={() => history.back()}>Back</Btn>
  </>;
}
