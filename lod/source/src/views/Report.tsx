import { aiNote } from '../ai/ask';
import { ownText } from '../engine/own';
import type { ViewProps } from '../App';
import { CONCLUSION_LABEL, contextNeeded, contextResult } from '../engine/assess';
import { dueOf, findingActions, followUpIntensity, kpis, outputs, spotSummary, summary, topRisks, VERDICT } from '../engine/decide';
import { ACTION_TYPES, engType } from '../engine/defaults';
import { testText, weakParts } from '../engine/assess';
import { areasOf, deepState, LEVELS, weakPoints } from '../engine/deep';
import { analyse } from '../engine/analysis';
import { coverage, coverageText, FRAMEWORKS } from '../engine/frameworks';
import { DOMAIN } from '../engine/library';
import { forwardingTree } from '../engine/modules';
import { partnerPlan, planOrder, priorityOf, reportDue, responseLabel, schedule } from '../engine/plan';
import { WordBtn } from './Plan';
import { LogoBtn, ReportLogo } from './Brand';
import { SpotProblems, SpotTable } from './SpotCheck';
import { focusText } from '../engine/focus';
import { spotStats } from '../engine/spot';
import { hasProject } from '../engine/project';
import { ProjectReport } from './Project';
import { DepthTable, FocusBars, ScoreTable } from './Analysis';
import { OrgReport } from './Org';
import { hasOrg } from '../engine/org';
import { useWaterWords, WaterChoice } from '../water';
import { Btn, fmtN, pct } from '../ui/kit';

function Spot({ c }: { c: ViewProps['c'] }) {
  const q = c.testing.population;
  return <>{focusText(c) && <p>{focusText(c)}</p>}{q.count ? <p>Picked from {fmtN(q.count)} payments{q.value ? ` with a total of ${fmtN(q.value)} ${c.contribution.currency}` : ''} ({q.source || 'source not recorded'}). {q.complete === 'yes' ? 'The total matched the financial report.' : q.complete === 'no' ? 'The total did not match the financial report.' : 'It is not recorded whether the total matched the financial report.'} {q.method}</p> : null}
    <SpotTable c={c} /><h3>Items with problems</h3><SpotProblems c={c} /></>;
}
export function Report({ c, ev, go }: ViewProps) {
  const k = kpis(c, ev), sm = summary(c, ev), o = outputs(c, ev), fw = forwardingTree(c), ctx = contextResult(c);
  const ccy = c.contribution.currency || '';
  const limits = ev.states.filter(s => s.status === 'scope' || s.status === 'notprovided' || s.status === 'na');
  const overrides = ev.domains.filter(d => d.overridden);
  const dug = areasOf(c).map(a => ({ a, s: deepState(c, a) })).filter(x => x.s.started);
  const an = analyse(c, ev), spot = c.engagement.type === 'spot', ss = spotStats(c);
  const secret = partnerPlan(c).secret, dates = schedule(c);
  const tl = Object.fromEntries(ACTION_TYPES.map(t => [t.id, t.label]));
  const water = useWaterWords(c); let at = 0; const no = () => ++at;
  return <>
    <div className="row noprint" style={{ marginBottom: 14 }}><WordBtn kind="report" c={c} label="Final report (Word)" primary /><WordBtn kind="plan" c={c} label="Action plan for the partner (Word)" /><Btn onClick={() => go('slides')}>Slides (PowerPoint)</Btn><Btn onClick={() => print()}>Print this page</Btn><LogoBtn /></div>
    <WaterChoice c={c} />
    <p className="soft small noprint">The Word report follows a standard structure and includes the action plan. You can edit it in Word or Google Docs. Empty fields are yellow.</p>
    {secret.length > 0 && <div className="notice bad noprint"><b>Do not send the report to the partner.</b> It describes {secret.map(f => f.id).join(', ')}, where a suspicion is being reported. The action plan for the partner leaves it out.</div>}
    <article className="report" tabIndex={0} aria-label="Report">
      {water && <div className={`water${water.length < 8 ? '' : ' long'}`} aria-hidden="true"><span>{water}</span></div>}
      <div className="report-top"><ReportLogo /><b className="class">Internal. Contains sensitive assessment information.{c.demo && ' Invented data.'}</b></div>
      <h1>{engType(c.engagement.type)?.label ?? 'Assessment'}: {c.partner.name}</h1>
      <p>{c.contribution.title} {c.contribution.number && `(${c.contribution.number})`} · ceiling {fmtN(c.contribution.ceiling)} {ccy} · period under review {c.engagement.periodFrom || '–'} to {c.engagement.periodTo || '–'}<br />
        Controller: {c.engagement.controller || '–'} · Programme officer: {c.engagement.programmeOfficer || '–'} · Date: {c.engagement.date} · Status: {c.status}{c.finalised && ` · fingerprint ${c.finalised.hash}`}</p>
      <h2>{no()}. Recommendation</h2>
      <p><b>{VERDICT[ev.verdict].text}.</b></p>
      {ev.reasons.length > 0 && <ul>{ev.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      {!spot && <p>Overall conclusion on internal control: <b>{CONCLUSION_LABEL[ev.overall]}</b>. {(ctx.level || contextNeeded(c)) && <>Context risk: <b>{ctx.level ?? 'not rated'}</b>{ctx.overridden && ` (override: ${c.context.override.reason})`}. </>}Assessment completion {pct(k.completion)}; ratings with verified evidence {pct(k.verified)}; floor controls evidenced {k.floorsEvidenced}/{k.floors}.</p>}
      {followUpIntensity(c, ev.overall) && <p>Follow-up: {followUpIntensity(c, ev.overall)}</p>}
      <h2>{no()}. Decision-memo summary</h2>
      <p>{sm.en}</p>
      {hasProject(c) && <><h2>{no()}. The project and the agreement</h2><ProjectReport c={c} /></>}
      {hasOrg(c) && <><h2>{no()}. The organisation and its capacity</h2><OrgReport c={c} /></>}
      {spot ? <><h2>{no()}. What the spot check showed</h2><Spot c={c} /></> : <><h2>{no()}. Domain conclusions</h2>
      <table><thead><tr><th>Domain</th><th>Controls</th><th>Average</th><th>Conclusion</th><th>Reasons</th></tr></thead><tbody>
        {ev.domains.filter(d => d.inScope).map(d => <tr key={d.code}><td>{DOMAIN[d.code].name}</td><td>{d.addressed}/{d.inScope}</td><td>{d.average?.toFixed(2) ?? '–'}</td><td>{CONCLUSION_LABEL[d.conclusion]}{d.overridden ? ' (override)' : ''}</td><td>{d.reasons.join('; ')}</td></tr>)}
      </tbody></table>
      {overrides.length > 0 && <><h3>Overrides</h3><ul>{overrides.map(d => { const ov = c.overrides[d.code]; return <li key={d.code}>{DOMAIN[d.code].name}: {CONCLUSION_LABEL[d.computed]} → {CONCLUSION_LABEL[d.conclusion]}. {ov.reason} Approved by {ov.approver}, {ov.date}.</li>; })}</ul></>}</>}
      <h2>{no()}. Findings and actions</h2>
      {!c.findings.length ? <p>None.</p> : c.findings.map(f => <div key={f.id} style={{ marginBottom: 12, breakInside: 'avoid' }}>
        <h3>{f.id} {f.title} — {f.severity || 'unrated'}{f.amount ? ` · ${fmtN(f.amount)} ${ccy}` : ''}</h3>
        <p><b>Criteria:</b> {f.criteria || '–'} <b>Condition:</b> {f.condition || '–'} <b>Cause:</b> {f.cause || '–'} <b>Consequence:</b> {f.consequence || '–'}</p>
        <table><tbody>{findingActions(c, f).map(a => <tr key={a.id}><td>{a.id}</td><td>{tl[a.type] ?? '–'}</td><td>{a.text}</td><td>{a.owner}</td><td>{dueOf(a)}</td><td>{a.status}</td></tr>)}</tbody></table>
        {f.decision.text && <p><b>Management decision:</b> {f.decision.text} ({f.decision.by}, {f.decision.date})</p>}</div>)}
      {c.actions.length > 0 && <><h3>Action plan</h3>
        <table><thead><tr><th>No.</th><th>Recommendation</th><th>Priority</th><th>Management response and agreed action</th><th>Responsible</th><th>Deadline</th><th>Report to the donor</th></tr></thead><tbody>
          {planOrder(c).map(a => <tr key={a.id}><td>{a.id}</td><td>{a.text}</td><td>{priorityOf(c, a) || '–'}</td><td>{[responseLabel(a), a.response?.text, a.plan].filter(Boolean).join('. ').replace(/\.\./g, '.') || '–'}</td><td>{a.owner || '–'}</td><td>{dueOf(a) || '–'}</td><td>{reportDue(c, a) || '–'}</td></tr>)}</tbody></table>
        {dates.length > 0 && <p>Progress is reported to {c.reporting?.to || 'the donor'} on {dates.map(d => d.date).join(', ')}.</p>}</>}
      <h2>{no()}. Donor risk register</h2>
      <table><thead><tr><th>ID</th><th>Risk</th><th>Level</th><th>Response and measure</th><th>Who / when</th></tr></thead><tbody>
        {c.risks.map(r => <tr key={r.id}><td>{r.id}</td><td><b>{r.name}</b><br />{r.description}</td><td>{r.likelihood && r.consequence ? c.method.riskMatrix[r.likelihood - 1][r.consequence - 1] : '–'}</td><td>{r.response}: {r.measure}</td><td>{r.owner}, {r.when}</td></tr>)}
      </tbody></table>
      {topRisks(c).length === 0 && c.noDonorRisks.confirmed && <p>No risk response needed from the donor: {c.noDonorRisks.reason}</p>}
      <h2>{no()}. Conditions, dialogue issues and requests</h2>
      {(['cp', 'sc', 'dialogue', 'icr', 'ml'] as const).map(t => (o.byType[t] ?? []).length > 0 && <div key={t}><h3>{tl[t]}</h3><ol>{o.byType[t].map(a => <li key={a.id}>{a.text}{dueOf(a) && ` — by ${dueOf(a)}`}</li>)}</ol></div>)}
      {(o.irl.length > 0 || (o.byType.info ?? []).length > 0) && <><h3>Information Request List</h3><ol>{o.irl.map(r => <li key={r.id}>{r.id} {r.title}: {r.request}</li>)}{(o.byType.info ?? []).map(a => <li key={a.id}>{a.text}</li>)}</ol></>}
      {fw.count > 0 && <><h2>{no()}. Forwarding of funds</h2><p>{fw.count} recipient(s) receive forwarded funds in up to {fw.maxStep} step(s). The agreement partner forwards {fmtN(fw.firstPlanned)} {ccy} ({pct(fw.firstShare)} of the ceiling); {fmtN(fw.onwardPlanned)} {ccy} of that is passed on further. Transferred but not yet accounted for: {fmtN(fw.outstanding)} {ccy}.</p></>}
      <h2>{no()}. Scope limitations and red flags</h2>
      {!limits.length ? <p>None.</p> : <ul>{limits.map(s => { const r = c.ratings[s.ctrl.id]; return <li key={s.ctrl.id}>{s.ctrl.id} {s.ctrl.title}: {s.status === 'scope' ? `not tested — ${r.scopeReason}` : s.status === 'na' ? `not applicable — ${r.naReason}${r.naApprover ? ` (authorised by ${r.naApprover}, ${r.naDate})` : ''}` : 'no evidence provided'}</li>; })}</ul>}
      <p>{ev.exceptions.length} red flag(s) raised by the checks, each with a recorded decision{ev.exceptions.some(e => !(c.exceptions[e.id]?.disposition)) ? ' (some still open)' : ''}.</p>
      {ownText(c, ev) && <p>{ownText(c, ev)}</p>}
      {aiNote(c) && <p>{aiNote(c)}</p>}
      <h2>{no()}. Evidence relied on</h2>
      <table><tbody>{c.evidence.map(d => <tr key={d.id}><td>{d.id}</td><td>{d.title}</td><td>{d.date}</td><td>{d.source}</td><td>{d.classification}</td></tr>)}</tbody></table>
      {!spot && ss.entered > 0 && <><h2>Annex. Spot check</h2><p>{spotSummary(c)}</p><Spot c={c} /></>}
      {!spot && an.text.length > 0 && <><h2>Annex. Analysis of the review</h2>
        <p>What the review scored and what it focused on. It describes the work done and does not affect the conclusions.</p>
        <ul>{an.text.map((x, i) => <li key={i}>{x}</li>)}</ul>
        {an.rated > 0 && <><h3>Scores</h3><ScoreTable a={an} /></>}
        <h3>Focus by type of area</h3><FocusBars a={an} />
        <h3>Depth by topic</h3><DepthTable a={an} />
        {an.rated > 0 && <><h3>Seen through the standards</h3><p>The same ratings, sorted by the parts of recognised frameworks. The links are a judgement made for this review, and not a statement that the organisation meets a standard.</p>
          <table><thead><tr><th>Framework</th><th>Part</th><th>Rated</th><th>Lowest</th><th>Result</th></tr></thead><tbody>{FRAMEWORKS.flatMap(f => coverage(f, ev, true).map((r, i) => <tr key={f.id + i}><td>{i ? '' : f.short}</td><td>{r.group}</td><td>{r.rated} of {r.total}</td><td>{r.lowest ?? '–'}</td><td>{coverageText(r)}</td></tr>))}</tbody></table></>}
        {an.looks.length > 0 && <><h3>Worth another look</h3><ul>{an.looks.map((l, i) => <li key={i}>{l.text}</li>)}</ul></>}</>}
      {dug.length > 0 && <><h2>Annex. Sub-topics examined</h2>
        <p>{dug.length} of {areasOf(c).length} sub-topics were examined with detailed questions. The levels run from 1, missing, to 5, leading. They support the control ratings and do not replace them.</p>
        <table><thead><tr><th>Sub-topic</th><th>Level</th><th>Answered</th><th>Strong / partly / weak</th><th>Summary and weak points</th></tr></thead><tbody>
          {dug.map(({ a, s }) => <tr key={a.id}><td>{DOMAIN[a.domain].name}: {a.title}</td><td>{s.level ? `${s.level} ${LEVELS[s.level - 1]}` : '–'}{s.previous ? ` (last time ${s.previous})` : ''}</td><td>{s.answered}/{s.total}</td><td>{s.good} / {s.part} / {s.weak}</td><td>{s.note}{weakPoints(c, a).map((x, i) => <div key={i}>• {x}</div>)}</td></tr>)}
        </tbody></table></>}
      {!spot && <><h2>Annex. Control ratings</h2>
      <table><thead><tr><th>ID</th><th>Control</th><th>Design</th><th>Operation</th><th>Evidence</th><th>Effective</th>{c.org?.practice && <th>Needed</th>}</tr></thead><tbody>
        {ev.states.filter(s => s.inScope).map(s => { const r = c.ratings[s.ctrl.id]; return <tr key={s.ctrl.id}><td>{s.ctrl.id}{s.ctrl.tier === 'floor' ? ' ★' : s.ctrl.tier === 'critical' ? ' ◆' : ''}</td><td>{s.ctrl.title}{r && (s.status === 'rated' || s.status === 'unaddressed') && <>{r.tested?.n ? <div>{testText(r, s.ctrl)}</div> : null}{weakParts(r, s.ctrl).map(x => <div key={x}>• {x}</div>)}{s.status === 'rated' && r.alt?.ok && r.alt.text.trim() ? <div>Solved in another way: {r.alt.text}</div> : null}{s.against?.length && r.why?.trim() ? <div>Why the rating stands: {r.why}</div> : null}</>}</td><td>{r?.design ?? '–'}</td><td>{r?.oe === 'nt' ? 'n/t' : r?.oe ?? '–'}</td><td>{s.evidenceUsed || '–'}</td><td>{s.effective ?? (s.status === 'unaddressed' ? 'open' : s.status)}</td>{c.org?.practice && <td>{s.need}</td>}</tr>; })}
      </tbody></table></>}
      <p style={{ marginTop: 24, fontSize: 11 }}>Prepared with Lod, a personal tool by Elies Bazine. Requirements should be checked against the donor's current rules and the signed agreement.</p>
    </article>
  </>;
}
