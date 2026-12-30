import type { ViewProps } from '../App';
import { contextResult } from '../engine/assess';
import { AUDIT_REGIME, CONTEXT_FACTORS, CONTEXT_LEVELS, ENG_TYPES, engType, GATE, PARTNER_TYPES, SIMPLIFIED_GROUNDS, SUPPORT_FORMS } from '../engine/defaults';
import type { Case } from '../engine/types';
import { Area, Check, EditBtn, Field, nextId, Num, Panel, Pill, Seg, Select, Text } from '../ui/kit';

type Up = ViewProps['up'];
const setter = <K extends keyof Case>(up: Up, key: K) => (field: string) => (v: unknown) => up(c => { (c[key] as Record<string, unknown>)[field] = v; });

export function Engagement({ c, up }: ViewProps) {
  const e = setter(up, 'engagement'), p = setter(up, 'partner'), k = setter(up, 'contribution');
  const appraisal = engType(c.engagement.type)?.appraisal;
  const m = c.engagement.modules;
  const mod = (key: keyof typeof m) => (v: unknown) => up(x => { (x.engagement.modules as Record<string, unknown>)[key] = v; });
  return <>
    <h1>Engagement and gate</h1>
    <p className="lead">The engagement type decides which controls are in scope. Modules switch on controls that only matter for some partners.</p>
    <Panel title="Engagement">
      <div className="grid3">
        <Field label="Engagement type" hint={engType(c.engagement.type)?.hint}><Select value={c.engagement.type} onChange={v => up(x => { x.engagement.type = v as Case['engagement']['type']; }, `Engagement type set to ${engType(v)?.label ?? 'none'}`)} options={ENG_TYPES.map(t => ({ value: t.id, label: t.label }))} /></Field>
        <Field label="Date"><Text type="date" value={c.engagement.date} onChange={e('date')} /></Field>
        <Field label="Country overlay" hint="Adds the country's statutory controls (domain R)"><Select value={c.engagement.overlay} blank={null} onChange={e('overlay')} options={['Rwanda', 'None']} /></Field>
        <Field label="Period under review, from"><Text type="date" value={c.engagement.periodFrom} onChange={e('periodFrom')} /></Field>
        <Field label="to"><Text type="date" value={c.engagement.periodTo} onChange={e('periodTo')} /></Field>
        <Field label="Assessment depth" hint="Extended adds about 20 good-practice controls. It is automatic at High and Very high context risk.">
          <Select value={c.engagement.depthChoice} blank={null} onChange={v => up(x => { x.engagement.depthChoice = v as 'auto'; }, `Depth set to ${v}`)} options={[{ value: 'auto', label: 'Set by context risk' }, { value: 'extended', label: 'Extended' }]} /></Field>
        <Field label="Controller"><Text value={c.engagement.controller} onChange={e('controller')} /></Field>
        <Field label="Programme officer"><Text value={c.engagement.programmeOfficer} onChange={e('programmeOfficer')} /></Field>
        <Field label="Quality reviewer (if any)"><Text value={c.engagement.reviewer} onChange={e('reviewer')} /></Field>
        {c.engagement.type === 'simplified' && <Field label="Ground for a simplified appraisal" wide hint="A simplified process shortens documentation, not judgement. Verify the ground before condensing anything.">
          <Select value={c.engagement.simplifiedGround} onChange={e('simplifiedGround')} options={SIMPLIFIED_GROUNDS.map(g => ({ value: g.id, label: g.label }))} bad={!c.engagement.simplifiedGround} /></Field>}
      </div>
    </Panel>
    <Panel title="Modules">
      <div className="grid2">
        <Field label="Are funds forwarded to third parties?" hint="Must agree with the FORWARDING sheet — Lod flags a mismatch.">
          <Seg aria="Forwarding of funds" value={m.forwarding} onChange={v => up(x => { x.engagement.modules.forwarding = (v ?? '') as 'yes'; }, `Forwarding set to ${v}`)} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></Field>
        <div className="field"><span>Other modules</span>
          <Check checked={m.procurement} onChange={mod('procurement')} label="Substantial procurement (tenders, construction, large purchases)" />
          <Check checked={m.mobile} onChange={mod('mobile')} label="Cash transfers or mobile money" />
          <Check checked={m.delivery} onChange={mod('delivery')} label="Distributions, stores or works delivered to beneficiaries" />
          <Check checked={m.mfi} onChange={mod('mfi')} label="Licensed microfinance or financial institution" /></div>
      </div>
    </Panel>
    <Panel title="Partner">
      <div className="grid3">
        <Field label="Legal name"><Text value={c.partner.name} onChange={p('name')} /></Field>
        <Field label="Acronym"><Text value={c.partner.acronym} onChange={p('acronym')} /></Field>
        <Field label="Partner type"><Select value={c.partner.type} onChange={p('type')} options={PARTNER_TYPES} /></Field>
        <Field label="Legal form"><Text value={c.partner.legalForm} onChange={p('legalForm')} /></Field>
        <Field label="Country of registration"><Text value={c.partner.country} onChange={p('country')} /></Field>
        <Field label="Registration number and date"><Text value={c.partner.regNo} onChange={p('regNo')} /></Field>
        <Field label="Ownership and control" wide hint="Needed in the decision memo. Name controlling bodies and related entities."><Area value={c.partner.ownership} onChange={p('ownership')} rows={2} /></Field>
        <Field label="Executive head, board chair, finance lead" wide><Area value={c.partner.leaders} onChange={p('leaders')} rows={2} /></Field>
        <Field label="Prior cooperation with the donor and earlier assessments" wide><Area value={c.partner.history} onChange={p('history')} rows={2} /></Field>
        {m.mfi && <Field label="Financial regulator"><Text value={c.partner.regulator} onChange={p('regulator')} placeholder={c.engagement.overlay === 'Rwanda' ? 'National Bank of Rwanda (BNR)' : ''} /></Field>}
      </div>
    </Panel>
    <Panel title="Contribution">
      <div className="grid3">
        <Field label="Title" wide><Text value={c.contribution.title} onChange={k('title')} /></Field>
        <Field label="Contribution number"><Text value={c.contribution.number} onChange={k('number')} /></Field>
        <Field label="Strategy and goal area"><Text value={c.contribution.strategy} onChange={k('strategy')} /></Field>
        <Field label="Agreement template"><Text value={c.contribution.template} onChange={k('template')} /></Field>
        <Field label="Support form"><Select value={c.contribution.supportForm} onChange={k('supportForm')} options={SUPPORT_FORMS} /></Field>
        <Field label="Ceiling"><Num value={c.contribution.ceiling} onChange={k('ceiling')} /></Field>
        <Field label="Currency"><Text value={c.contribution.currency} onChange={k('currency')} /></Field>
        <Field label="Agreement period"><Text value={c.contribution.period} onChange={k('period')} /></Field>
        <Field label="Partner's total annual income"><Num value={c.contribution.partnerIncome} onChange={k('partnerIncome')} /></Field>
        <Field label="Annual grant amount"><Num value={c.contribution.donorAnnual} onChange={k('donorAnnual')} /></Field>
        <Field label="Grant share of income"><input disabled value={c.contribution.partnerIncome && c.contribution.donorAnnual ? `${Math.round(c.contribution.donorAnnual / c.contribution.partnerIncome * 100)}%` : '–'} /></Field>
      </div>
      {AUDIT_REGIME[c.contribution.supportForm] && <p className="small soft" style={{ marginTop: 10 }}><b>Audit regime:</b> {AUDIT_REGIME[c.contribution.supportForm]}</p>}
    </Panel>
    {appraisal ? <Panel title="Basic requirements — the appraisal stops at any 'No'">
      <table><thead><tr><th>Requirement</th><th style={{ width: 230 }}>Status</th><th>Basis or note</th></tr></thead><tbody>
        {GATE.map(g => { const s = c.gate[g.id] ?? { status: '', note: '' }; return <tr key={g.id}><td>{g.label}</td>
          <td><Seg aria={g.label} value={s.status} onChange={v => up(x => { x.gate[g.id] = { ...s, status: (v ?? '') as 'yes' }; }, `Gate: ${g.id} set to ${v}`)}
            options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'pending', label: 'Pending' }, ...(g.na ? [{ value: 'na', label: 'N/A' }] : [])]} /></td>
          <td><Text value={s.note} aria={`Note: ${g.label}`} bad={s.status === 'na' && !s.note.trim()} placeholder={s.status === 'na' ? 'Reason required' : ''} onChange={v => up(x => { x.gate[g.id] = { ...s, note: v }; })} /></td></tr>; })}
      </tbody></table>
      <p className="small faint" style={{ marginTop: 8 }}>Only the state-aid question can be N/A, and only with a reason. Every other requirement must be met.</p>
    </Panel> : <div className="notice info">The basic-requirements gate belongs to appraisals. For this engagement type it is not shown.</div>}
  </>;
}

export function Context({ c, up }: ViewProps) {
  const r = contextResult(c);
  return <>
    <h1>Context risk</h1>
    <p className="lead">The exposure before looking at the partner's controls. It sets assessment depth, sample size and follow-up intensity. It does not enter the risk register. Every factor must be rated — or marked unknown with a reason, which counts as High.</p>
    <div className="tablewrap"><table><thead><tr><th>Factor</th>{CONTEXT_LEVELS.map((l, i) => <th key={l}>{i + 1} — {l}</th>)}<th>Unknown</th><th>Note</th></tr></thead><tbody>
      {CONTEXT_FACTORS.map(f => { const s = c.context.scores[f.id] ?? { score: null, unknown: false, note: '' }; return <tr key={f.id}>
        <td><b>{f.label}</b><div className="small faint">weight {c.method.contextWeights[f.id] ?? f.weight}</div></td>
        {f.levels.map((lv, i) => <td key={i}><label className="row" style={{ gap: 6, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input type="radio" name={f.id} checked={s.score === i + 1} disabled={c.status === 'final'} onChange={() => up(x => { x.context.scores[f.id] = { ...s, score: i + 1, unknown: false }; })} /><span className="small">{lv}</span></label></td>)}
        <td><input type="checkbox" aria-label={`${f.label} unknown`} checked={s.unknown} disabled={c.status === 'final'} onChange={ev => up(x => { x.context.scores[f.id] = { ...s, unknown: ev.target.checked, score: ev.target.checked ? null : s.score }; })} /></td>
        <td style={{ minWidth: 180 }}><Text value={s.note} aria={`${f.label} note`} bad={s.unknown && !s.note.trim()} placeholder={s.unknown ? 'Why unknown?' : ''} onChange={v => up(x => { x.context.scores[f.id] = { ...s, note: v }; })} /></td></tr>; })}
    </tbody></table></div>
    <Panel title="Result">
      <div className="grid3">
        <Field label="Index (1–4, weighted)"><input disabled value={r.index?.toFixed(2) ?? '–'} /></Field>
        <Field label="Computed level"><input disabled value={r.complete ? r.computed ?? '–' : `Incomplete — ${CONTEXT_FACTORS.length - r.rated - r.unknown} factor(s) left`} /></Field>
        <Field label="Level used"><div>{r.level ? <Pill tone={r.level === 'Very high' ? 'bad' : r.level === 'High' ? 'warn' : 'neutral'}>{r.level}{r.overridden ? ' (override)' : ''}</Pill> : <Pill tone="neutral">Not set</Pill>}</div></Field>
        <Field label="Controller override"><Select value={c.context.override.level} onChange={v => up(x => { x.context.override.level = v; }, `Context override set to ${v || 'none'}`)} options={[...CONTEXT_LEVELS]} blank="No override" /></Field>
        <Field label="Reason for the override" wide><Area value={c.context.override.reason} bad={r.overrideInvalid} rows={2} onChange={v => up(x => { x.context.override.reason = v; })} placeholder="Required when overriding, e.g. a single credible concern about anti-democratic activity outweighs the average" /></Field>
      </div>
    </Panel>
  </>;
}

export function Evidence({ c, up }: ViewProps) {
  const used = new Set(Object.values(c.ratings).flatMap(r => r.refs.map(x => x.doc)));
  return <>
    <h1>Evidence</h1>
    <p className="lead">Register every document you rely on. Ratings cite these IDs with a location — section, page, table or budget line. Mark sensitive material so it is handled by your organisation's rules.</p>
    <div className="notice">Do not upload or paste the documents themselves; Lod keeps references only. Never record the identity of a survivor or whistleblower.</div>
    <div className="tablewrap"><table><thead><tr><th>ID</th><th>Title</th><th>Type</th><th>Document date</th><th>Source</th><th>Received</th><th>Classification</th><th>Note</th><th>Used</th><th></th></tr></thead><tbody>
      {c.evidence.map((d, i) => { const s = (f: keyof typeof d) => (v: string) => up(x => { (x.evidence[i] as unknown as Record<string, string>)[f] = v; }); return <tr key={d.id}>
        <td className="mono">{d.id}</td><td style={{ minWidth: 240 }}><Text value={d.title} onChange={s('title')} aria="Title" /></td><td><Text value={d.type} onChange={s('type')} aria="Type" /></td>
        <td><Text type="date" value={d.date} onChange={s('date')} aria="Date" /></td><td><Text value={d.source} onChange={s('source')} aria="Source" /></td>
        <td><Text type="date" value={d.received} onChange={s('received')} aria="Received" /></td>
        <td><Select value={d.classification} blank={null} onChange={s('classification')} options={['Normal', 'Sensitive', 'Restricted']} aria="Classification" /></td>
        <td><Text value={d.note} onChange={s('note')} aria="Note" /></td><td className="small">{used.has(d.id) ? 'Yes' : ''}</td>
        <td><EditBtn small disabled={used.has(d.id)} title={used.has(d.id) ? 'Cited by a rating' : 'Remove'} onClick={() => up(x => { x.evidence.splice(i, 1); })}>Remove</EditBtn></td></tr>; })}
    </tbody></table>{!c.evidence.length && <div className="empty">No documents registered yet.</div>}</div>
    <div style={{ marginTop: 10 }}><EditBtn kind="primary" onClick={() => up(x => { x.evidence.push({ id: nextId('D', x.evidence.map(d => d.id)), title: '', type: '', date: '', source: 'Partner', received: new Date().toISOString().slice(0, 10), classification: 'Normal', note: '' }); })}>Add document</EditBtn></div>
  </>;
}
