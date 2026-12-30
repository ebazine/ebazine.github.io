import { useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { applies, emptyRating, isExtendedDepth, moduleOn, type CtrlState } from '../engine/assess';
import { engType } from '../engine/defaults';
import { BEAST, DOMAIN, DOMAINS } from '../engine/library';
import type { Rating } from '../engine/types';
import { Area, EditBtn, Field, nextId, Pill, Rate, Seg, Select, Text, TierTag } from '../ui/kit';

const EVIDENCE = [
  { value: 'verified', label: 'Verified', title: 'Document inspected and tested; needs document, location and observation' },
  { value: 'partly', label: 'Partly verified', title: 'Some evidence inspected — caps the rating' },
  { value: 'asserted', label: 'Asserted only', title: 'Partner statement without document — caps the rating' },
  { value: 'notprovided', label: 'Not provided', title: 'Cannot be rated; goes to the Information Request List' },
  { value: 'scope', label: 'Not tested', title: 'Scope limitation with a written reason' },
  { value: 'na', label: 'Not applicable', title: 'Needs a reason; floor and critical controls need an authorised exception' },
] as const;
const MODULE_LABEL: Record<string, string> = { fwd: 'forwarding of funds', mfi: 'licensed financial institution', overlay: 'Rwanda overlay', procurement: 'substantial procurement', mobile: 'cash transfers or mobile money', delivery: 'distributions or works' };
const LINKS: Record<string, [string, string]> = {
  C: ['https://ebazine.github.io/varde/', 'Screen names in Varde'],
  F: ['https://ebazine.github.io/crookbook/', 'Test the books in Crookbook (QuickBooks partners)'],
  H: ['https://ebazine.github.io/crookbook/', 'Payroll and time tests in Crookbook'],
  P: ['https://ebazine.github.io/crookbook/', 'Procurement and payee tests in Crookbook'],
};

function statusPill(s: CtrlState) {
  switch (s.status) {
    case 'rated': return <Rate v={s.effective} />;
    case 'notprovided': return <Pill tone="warn">No evidence</Pill>;
    case 'scope': return <Pill tone="info">Not tested</Pill>;
    case 'na': return <Pill tone="neutral">N/A</Pill>;
    case 'out': return <span className="small faint">out</span>;
    default: return s.issues.length ? <Pill tone="bad">Fix</Pill> : <span className="rate r0">–</span>;
  }
}

export function Controls({ c, ev, up, go, sub }: ViewProps) {
  const [filter, setFilter] = useState('scope'), [dom, setDom] = useState(''), [q, setQ] = useState('');
  const byId = useMemo(() => Object.fromEntries(ev.states.map(s => [s.ctrl.id, s])), [ev.states]);
  const list = ev.states.filter(s => {
    if (dom && s.ctrl.domain !== dom) return false;
    if (q && !`${s.ctrl.id} ${s.ctrl.title} ${s.ctrl.question}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'scope') return s.inScope || s.status === 'na';
    if (filter === 'open') return s.inScope && (s.status === 'unaddressed' || s.issues.length > 0);
    if (filter === 'strict') return (s.inScope || s.status === 'na') && s.ctrl.tier !== 'standard';
    if (filter === 'weak') return s.status === 'rated' && (s.effective as number) <= 2;
    return true;
  });
  const selId = sub && byId[sub] ? sub : sub && DOMAIN[sub] ? list.find(s => s.ctrl.domain === sub)?.ctrl.id : list[0]?.ctrl.id;
  const sel = selId ? byId[selId] : undefined;
  const idx = list.findIndex(s => s.ctrl.id === selId);
  return <>
    <h1>Controls</h1>
    <p className="lead">Rate the design of each control and how it actually operates. The effective rating is the weaker of the two, capped by the strength of your evidence.</p>
    <div className="split">
      <div className="queue">
        <div className="filters">
          <Seg aria="Filter" value={filter} allowClear={false} onChange={v => setFilter(String(v))} options={[{ value: 'scope', label: 'In scope' }, { value: 'open', label: 'Open' }, { value: 'strict', label: '★◆' , title: 'Floor and critical' }, { value: 'weak', label: '≤ 2' }, { value: 'all', label: 'All' }]} />
          <div className="grid2" style={{ gap: 8 }}><select value={dom} onChange={e => setDom(e.target.value)} aria-label="Domain"><option value="">All domains</option>{DOMAINS.map(d => <option key={d.code} value={d.code}>{d.code} · {d.name}</option>)}</select>
            <input placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search controls" /></div>
        </div>
        <div className="list">
          {DOMAINS.map(d => { const items = list.filter(s => s.ctrl.domain === d.code); if (!items.length) return null; return <div key={d.code}>
            <div className="dom"><span>{d.code} · {d.name}</span><span>{items.filter(s => s.status !== 'unaddressed').length}/{items.length}</span></div>
            {items.map(s => <button key={s.ctrl.id} className={'item' + (s.inScope ? '' : ' out')} aria-current={s.ctrl.id === selId} onClick={() => go('controls', s.ctrl.id)}>
              <span className="id">{s.ctrl.id}</span><span className="ti">{s.ctrl.title} {s.ctrl.tier !== 'standard' && <span className="small" style={{ color: s.ctrl.tier === 'floor' ? 'var(--bad)' : 'var(--brass-ink)' }}>{s.ctrl.tier === 'floor' ? '★' : '◆'}</span>}</span>{statusPill(s)}
            </button>)}</div>; })}
          {!list.length && <div className="empty">Nothing matches.</div>}
        </div>
      </div>
      {sel ? <Detail key={sel.ctrl.id} s={sel} c={c} ev={ev} up={up} go={go}
        prev={idx > 0 ? list[idx - 1].ctrl.id : undefined} next={idx >= 0 && idx < list.length - 1 ? list[idx + 1].ctrl.id : undefined} /> : <div className="panel empty">Select a control.</div>}
    </div>
  </>;
}

function Detail({ s, c, up, go, prev, next }: ViewProps & { s: CtrlState; prev?: string; next?: string }) {
  const ctrl = s.ctrl;
  const r: Rating = c.ratings[ctrl.id] ?? emptyRating();
  const set = (patch: Partial<Rating>, log?: string) => up(x => { x.ratings[ctrl.id] = { ...(x.ratings[ctrl.id] ?? emptyRating()), ...patch }; }, log);
  const stage = engType(c.engagement.type);
  const why = !applies(ctrl, c) && s.status !== 'na' ? [
    !stage ? 'No engagement type is set' : !ctrl.stages.includes(stage.stage) && `Not part of a ${stage.label.toLowerCase()}`,
    ctrl.depth === 'extended' && !isExtendedDepth(c) && 'Extended-depth control (context risk below High)',
    ctrl.appliesIf && !moduleOn(c, ctrl.appliesIf) && `Applies only with ${MODULE_LABEL[ctrl.appliesIf]}`,
  ].filter(Boolean) as string[] : [];
  const strict = ctrl.tier !== 'standard';
  const caps = { partly: c.method.capPartly, asserted: c.method.capAsserted } as Record<string, number>;
  const shown = typeof r.design === 'number' && r.oe !== null ? Math.min(r.design, r.oe === 'nt' ? c.method.capNotTestable : r.oe) : null;
  const link = LINKS[ctrl.domain];
  return <article className="panel" aria-labelledby="ctrl-title">
    <div className="spread">
      <div className="row"><span className="mono soft">{ctrl.id}</span><TierTag tier={ctrl.tier} /><span className="tag" title={ctrl.source}>{ctrl.authority}</span><span className="tag">Lead: {ctrl.lead}</span>{ctrl.depth === 'extended' && <span className="tag">Extended depth</span>}</div>
      <div className="row"><button className="btn small" disabled={!prev} onClick={() => prev && go('controls', prev)}>← Previous</button><button className="btn small" disabled={!next} onClick={() => next && go('controls', next)}>Next →</button></div>
    </div>
    <h2 id="ctrl-title" style={{ marginTop: 10 }}>{ctrl.title}</h2>
    <p className="soft small">{DOMAIN[ctrl.domain].name} · {DOMAIN[ctrl.domain].anchor}</p>
    {why.length > 0 && <div className="notice info"><b>Out of scope for this engagement:</b> {why.join('; ')}.</div>}
    <p style={{ fontSize: 16.5 }}>{ctrl.question}</p>
    <div className="grid2">
      <div><h3>Evidence to request</h3><p>{ctrl.evidence}</p></div>
      <div><h3>Test</h3><p>{ctrl.test}</p>{ctrl.redFlags && <p className="small"><b>Red flags:</b> {ctrl.redFlags}</p>}</div>
    </div>
    {s.issues.length > 0 && <div className="notice bad">{s.issues.map((i, k) => <div key={k}>{i}</div>)}</div>}
    <h3>Rating</h3>
    <div className="grid2">
      <Field label="Evidence status" wide><Seg aria="Evidence status" value={r.evidence} onChange={v => set({ evidence: (v ?? '') as Rating['evidence'] })} options={EVIDENCE.map(e => ({ ...e }))} /></Field>
      {r.evidence === 'na' && <>
        <Field label="Why does it not apply?" wide><Area value={r.naReason} bad={!r.naReason.trim()} rows={2} onChange={v => set({ naReason: v })} /></Field>
        {strict && <><Field label="Exception authorised by" hint="Floor and critical controls can only be set aside as an authorised exception"><Text value={r.naApprover} bad={!r.naApprover.trim()} onChange={v => set({ naApprover: v })} /></Field>
          <Field label="Date of authorisation"><Text type="date" value={r.naDate} bad={!r.naDate} onChange={v => set({ naDate: v })} /></Field></>}
      </>}
      {r.evidence === 'scope' && <Field label="Why could it not be tested?" wide hint={ctrl.tier === 'floor' ? 'A floor control not tested prevents a conclusion for its domain.' : 'Disclosed in the report; the domain can be no better than adequate subject to conditions.'}>
        <Area value={r.scopeReason} bad={!r.scopeReason.trim()} rows={2} onChange={v => set({ scopeReason: v })} /></Field>}
      {r.evidence === 'notprovided' && <div className="notice" style={{ gridColumn: '1 / -1' }}>Listed on the Information Request List: <i>{ctrl.evidence}</i></div>}
      {!['na', 'scope', 'notprovided'].includes(r.evidence) && <>
        <Field label="Design — would the control work if applied?"><Seg rating aria="Design rating" value={r.design} onChange={v => set({ design: v as number | null })} options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n), title: ctrl.levels[n - 1] }))} /></Field>
        <Field label="Operating effectiveness — has it worked through the period?"><Seg rating aria="Operating effectiveness rating" value={r.oe} onChange={v => set({ oe: v as Rating['oe'] })}
          options={[...[1, 2, 3, 4, 5].map(n => ({ value: n as number | 'nt', label: String(n), title: ctrl.levels[n - 1] })), { value: 'nt', label: 'Not yet testable', title: `New or untested: capped at ${c.method.capNotTestable} and an early follow-up is needed` }]} /></Field>
        <div className="levels" style={{ gridColumn: '1 / -1' }}>{ctrl.levels.map((l, i) => <div key={i} className={shown === i + 1 ? 'on' : ''}><Rate v={i + 1} /><span>{l}</span></div>)}</div>
        <Field label="Documents relied on (ID and location)" wide>
          <div style={{ display: 'grid', gap: 6 }}>
            {r.refs.map((ref, i) => <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
              <Select aria="Document" value={ref.doc} onChange={v => set({ refs: r.refs.map((x, k) => k === i ? { ...x, doc: v } : x) })} options={c.evidence.map(d => ({ value: d.id, label: `${d.id} — ${d.title || 'untitled'}` }))} />
              <Text aria="Location in the document" value={ref.location} placeholder="Section, page, table or line" bad={!ref.location.trim()} onChange={v => set({ refs: r.refs.map((x, k) => k === i ? { ...x, location: v } : x) })} />
              <EditBtn small onClick={() => set({ refs: r.refs.filter((_, k) => k !== i) })}>Remove</EditBtn></div>)}
            <div className="row"><EditBtn small onClick={() => set({ refs: [...r.refs, { doc: c.evidence[0]?.id ?? '', location: '' }] })} disabled={!c.evidence.length}>Add document</EditBtn>
              {!c.evidence.length && <span className="small soft">Register documents under Evidence first. <a href="#" onClick={e => { e.preventDefault(); go('evidence'); }}>Go</a></span>}</div>
          </div></Field>
        <Field label="Observation — the basis for the rating" wide><Area value={r.observation} rows={3} bad={r.evidence === 'verified' && !r.observation.trim()} onChange={v => set({ observation: v })} /></Field>
        <Field label="Test reference" hint="e.g. Testing: vouchers 1–25"><Text value={r.testRef} onChange={v => set({ testRef: v })} /></Field>
        <Field label="Partner's self-rating"><Seg aria="Partner self-rating" value={r.self} onChange={v => set({ self: v as number | null })} options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))} /></Field>
      </>}
    </div>
    <div className="panel" style={{ background: 'var(--well)', marginTop: 14 }}>
      <div className="row" style={{ gap: 18 }}>
        <div><div className="small soft">Effective rating</div><div className="row"><Rate v={s.effective} /><span className="small">{s.status === 'rated' ? `= lowest of design ${r.design}, operation ${r.oe === 'nt' ? `not testable (${c.method.capNotTestable})` : r.oe}${caps[s.evidenceUsed] ? `, evidence cap ${caps[s.evidenceUsed]}` : ''}` : s.status === 'unaddressed' ? 'Not yet addressed' : s.status === 'out' ? 'Out of scope' : { notprovided: 'No evidence', scope: 'Not tested', na: 'Not applicable' }[s.status]}</span></div></div>
        <div><div className="small soft">Previous engagement</div><Rate v={r.previous} /></div>
        {typeof r.self === 'number' && s.effective !== null && <div><div className="small soft">Self-rating gap</div><b>{r.self - s.effective > 0 ? '+' : ''}{r.self - s.effective}</b></div>}
        <span style={{ flex: 1 }} />
        <EditBtn onClick={() => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [ctrl.id], title: ctrl.title, criteria: '', condition: r.observation, cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); }, `Finding ${id} raised on ${ctrl.id}`); go('findings', id); }}>Raise a finding</EditBtn>
      </div>
    </div>
    <details className="more" style={{ marginTop: 12 }}><summary>Authority, source and crosswalk</summary>
      <table style={{ marginTop: 8 }}><tbody>
        <tr><th>Authority</th><td>{ctrl.authority}</td></tr><tr><th>Source</th><td>{ctrl.source}</td></tr>
        <tr><th>COSO 2013</th><td>{ctrl.coso || '—'}</td></tr><tr><th>Other frameworks</th><td>{ctrl.frameworks || '—'}</td></tr>
        {ctrl.country && <tr><th>Country</th><td>{ctrl.country}</td></tr>}<tr><th>Typical donor response</th><td>{ctrl.response || '—'}</td></tr>
        <tr><th>Applies in</th><td>{ctrl.stages.split('').map(x => ({ A: 'full appraisal', S: 'simplified', M: 'amendment', F: 'follow-up', R: 'audit review', C: 'completion' } as Record<string, string>)[x]).join(', ')}{ctrl.appliesIf ? ` · only with ${MODULE_LABEL[ctrl.appliesIf]}` : ''}</td></tr>
      </tbody></table></details>
    {ctrl.beasts.length > 0 && <><h3>Beasts that thrive where this control is weak</h3>
      <div className="beasts">{ctrl.beasts.map(id => { const b = BEAST[id]; return b && <a key={id} className="beast" style={{ ['--c' as string]: b.colour }} href="https://ebazine.github.io/bestiary/" target="_blank" rel="noreferrer">
        <BeastImg file={b.portrait} /><div><b>{b.name}</b><span className="m">{b.method}</span><div style={{ marginTop: 4 }}>First test: {b.firstTest}</div></div></a>; })}</div>
      {ctrl.beasts.some(id => BEAST[id]?.safeguarding) && <p className="small soft" style={{ marginTop: 6 }}>Safeguarding beasts are routed to the safeguarding channel — do not investigate them yourself.</p>}</>}
    {link && <p style={{ marginTop: 12 }}><a href={link[0]} target="_blank" rel="noreferrer">{link[1]} ↗</a></p>}
  </article>;
}

export function BeastImg({ file }: { file: string }) {
  const [bad, setBad] = useState(false);
  return bad ? <span className="ph" aria-hidden="true" /> : <img src={`../bestiary/art/${file}`} alt="" loading="lazy" onError={() => setBad(true)} />;
}
