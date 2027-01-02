import { today } from '../engine/newCase';
import type { ViewProps } from '../App';
import { AiOffer } from './AiStart';
import { ProjectOffer } from './Project';
import { contextNeeded, contextResult, gateNeeded, moduleOn } from '../engine/assess';
import { CONTEXT_FACTORS, CONTEXT_LEVELS, engType, GATE, SIMPLIFIED_GROUNDS, typesFor } from '../engine/defaults';
import { auditHint, misfit, ORG_TYPES, SUPPORT_TYPES, type DacType } from '../engine/dac';
import { newQuestions } from '../engine/library';
import { ownUsed } from '../engine/own';
import { contextSuggestion } from '../engine/steps';
import type { Case } from '../engine/types';
import { Area, Check, Choice, EditBtn, Empty, Field, Fold, More, nextId, Note, Num, Panel, Pill, Seg, Select, Text } from '../ui/kit';

type Up = ViewProps['up'];
const setter = <K extends keyof Case>(up: Up, key: K) => (field: string) => (v: unknown) => up(c => { (c[key] as Record<string, unknown>)[field] = v; });

export function Engagement({ c, up, go }: ViewProps) {
  const e = setter(up, 'engagement'), p = setter(up, 'partner'), k = setter(up, 'contribution');
  const type = engType(c.engagement.type), appraisal = type?.appraisal, m = c.engagement.modules, x = c.contribution;
  const mod = (key: keyof typeof m) => (v: unknown) => up(y => { (y.engagement.modules as Record<string, unknown>)[key] = v; });
  return <>
    <h1>The basics</h1>
    <p className="lead">Only what the assessment needs. Fields with a coloured edge still need an answer.</p>
    {!c.project && !c.ai?.some(x => x.kind === 'project') && <ProjectOffer c={c} />}
    {ownUsed(c) && !c.own && c.status !== 'final' && <div className="notice info">The partner can tell you much of this. <button className="link" onClick={() => go('own')}>Send a self-assessment form</button></div>}
    <Panel title="The assessment">
      <div className="grid2">
        <Field label="Type of assessment" hint={type?.hint}><Select value={c.engagement.type} bad={!c.engagement.type} onChange={v => up(y => { y.engagement.type = v as Case['engagement']['type']; }, `Engagement type set to ${engType(v)?.label ?? 'none'}`)} options={typesFor(c.engagement.type).map(t => ({ value: t.id, label: t.label }))} /></Field>
        <Field label="Date"><Text type="date" value={c.engagement.date} bad={!c.engagement.date} onChange={e('date')} /></Field>
        {c.engagement.type === 'simplified' && <Field label="Why is a simplified appraisal allowed?" wide hint="It shortens the paperwork, not the judgement."><Select value={c.engagement.simplifiedGround} onChange={e('simplifiedGround')} options={SIMPLIFIED_GROUNDS.map(g => ({ value: g.id, label: g.label }))} bad={!c.engagement.simplifiedGround} /></Field>}
        <Field label="Your name (controller)"><Text value={c.engagement.controller} bad={!c.engagement.controller.trim()} onChange={e('controller')} /></Field>
      </div>
    </Panel>
    <Panel title="The partner">
      <div className="grid2">
        <Field label="Legal name"><Text value={c.partner.name} bad={!c.partner.name.trim()} onChange={p('name')} /></Field>
        <DacField label="Type of organisation" list={ORG_TYPES} value={c.partner.type} need={type?.id !== 'spot' && newQuestions(c)} onChange={p('type')} />
        <Field label="Legal form" hint="What it is registered as, such as association, foundation, company or public agency"><Text value={c.partner.legalForm} bad={!c.partner.legalForm.trim()} onChange={p('legalForm')} /></Field>
        <Field label="Country of registration"><Text value={c.partner.country} bad={!c.partner.country.trim()} onChange={p('country')} /></Field>
        <Field label="Country rules to include"><Select value={c.engagement.overlay} blank={null} onChange={e('overlay')} options={['Rwanda', 'None']} /></Field>
        <Field label="Who owns and controls the partner?" wide hint="Name controlling bodies and related organisations."><Area value={c.partner.ownership} bad={appraisal && !c.partner.ownership.trim()} onChange={p('ownership')} rows={2} /></Field>
      </div>
    </Panel>
    <Panel title="The money">
      <div className="grid2">
        <Field label="Name of the contribution"><Text value={x.title} onChange={k('title')} /></Field>
        <DacField label="Type of support" list={SUPPORT_TYPES} value={x.supportForm} need={!!appraisal} onChange={k('supportForm')} more={auditHint(x.supportForm)} />
        {misfit(c) && <p className="notice small" role="status" style={{ gridColumn: '1 / -1' }}>{misfit(c)}</p>}
        <div className="grid-amt"><Field label="Largest amount (ceiling)"><Num value={x.ceiling} onChange={k('ceiling')} /></Field><Field label="Currency"><Text value={x.currency} onChange={k('currency')} /></Field></div>
        <Field label="Grant per year"><Num value={x.donorAnnual} onChange={k('donorAnnual')} /></Field>
        <Field label="Partner's total income per year" hint={x.partnerIncome && x.donorAnnual ? `The grant is ${Math.round(x.donorAnnual / x.partnerIncome * 100)}% of the partner's income` : 'Used to suggest answers under Context risk'}><Num value={x.partnerIncome} onChange={k('partnerIncome')} /></Field>
      </div>
    </Panel>
    <Panel title="What will the partner do with it?">
      <p className="soft">Your answers switch on questions that only matter for some partners.</p>
      <div className="qrow"><span><b>Pass money on to other organisations?</b></span><Seg aria="Pass money on to other organisations" value={m.forwarding} onChange={v => up(y => { y.engagement.modules.forwarding = (v ?? '') as 'yes'; }, `Forwarding set to ${v}`)} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />{!m.forwarding && <span className="needs">Needs an answer</span>}</div>
      <div className="checks-col">
        <Check checked={m.procurement} onChange={mod('procurement')} label="Buy a lot: tenders, construction or large purchases" />
        <Check checked={m.mobile} onChange={mod('mobile')} label="Pay out cash or mobile money" />
        <Check checked={m.delivery} onChange={mod('delivery')} label="Hand out goods or build things for people" />
        <Check checked={m.mfi} onChange={mod('mfi')} label="Work as a licensed microfinance or financial institution" /></div>
    </Panel>
    {c.engagement.type && c.engagement.type !== 'spot' && newQuestions(c) && <Panel title="Look at working culture and leadership too?">
      <div className="qrow"><span>Nine controls on leadership, staff surveys, performance and salary talks, promotion, health benefits, workload, psychological safety, harassment and knowledge. For the dialogue with the partner: they do not decide the recommendation.</span><Seg aria="Look at working culture and leadership" value={moduleOn(c, 'culture') ? 'yes' : 'no'} onChange={v => up(y => { y.engagement.modules.culture = v === 'yes' ? 'yes' : 'no'; }, `Working culture and leadership ${v === 'yes' ? 'added' : 'left out'}`)} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></div>
    </Panel>}
    <More label="More details (optional)">
      <div className="grid2">
        <Field label="Period reviewed, from"><Text type="date" value={c.engagement.periodFrom} onChange={e('periodFrom')} /></Field><Field label="Period reviewed, to"><Text type="date" value={c.engagement.periodTo} onChange={e('periodTo')} /></Field>
        <Field label="Programme officer"><Text value={c.engagement.programmeOfficer} onChange={e('programmeOfficer')} /></Field><Field label="Quality reviewer"><Text value={c.engagement.reviewer} onChange={e('reviewer')} /></Field>
        <Field label="Partner's short name"><Text value={c.partner.acronym} onChange={p('acronym')} /></Field><Field label="Registration number and date"><Text value={c.partner.regNo} onChange={p('regNo')} /></Field>
        {m.mfi && <Field label="Financial regulator"><Text value={c.partner.regulator} onChange={p('regulator')} placeholder={c.engagement.overlay === 'Rwanda' ? 'National Bank of Rwanda (BNR)' : ''} /></Field>}
        <Field label="Director, board chair and head of finance" wide><Area value={c.partner.leaders} onChange={p('leaders')} rows={2} /></Field>
        <Field label="Earlier work with the donor and earlier assessments" wide><Area value={c.partner.history} onChange={p('history')} rows={2} /></Field>
        <Field label="Contribution number"><Text value={x.number} onChange={k('number')} /></Field><Field label="Agreement period"><Text value={x.period} onChange={k('period')} /></Field>
        <Field label="Strategy and goal area"><Text value={x.strategy} onChange={k('strategy')} /></Field><Field label="Agreement template"><Text value={x.template} onChange={k('template')} /></Field>
        <Field label="Depth" hint="Extended adds about 20 questions. It is automatic when the context risk is high."><Select value={c.engagement.depthChoice} blank={null} onChange={v => up(y => { y.engagement.depthChoice = v as 'auto'; }, `Depth set to ${v}`)} options={[{ value: 'auto', label: 'Follows the context risk' }, { value: 'extended', label: 'Extended' }]} /></Field>
      </div>
    </More>
  </>;
}

/** A question answered from an OECD DAC list. The definition of the answer shows under it. */
function DacField({ label, list, value, need, onChange, more }: { label: string; list: DacType[]; value: string; need: boolean; onChange: (v: string) => void; more?: string }) {
  const t = list.find(x => x.code === value), old = value && !t;
  return <Field wide label={label} hint={t ? <>{t.own ? '' : <b>OECD DAC: </b>}{t.about}{more && <><br /><b>Usual audit: </b>{more}</>}</> : old ? 'From the earlier list. Choose the OECD DAC type that fits.' : 'The list follows the OECD Development Assistance Committee (DAC). Choose one to see what it means.'}>
    <Select value={value} bad={need && !value} blank="Choose…" onChange={onChange} options={[...(old ? [{ value, label: `${value} (earlier list)` }] : []), ...list.map(x => ({ value: x.code, label: x.code === 'other' ? x.name : `${x.name} (${x.code})`, group: x.group }))]} /></Field>;
}

export function Gate({ c, up }: ViewProps) {
  if (!engType(c.engagement.type)?.appraisal) return <><h1>Basic requirements</h1><Empty title="Not needed here">Basic requirements belong to appraisals.</Empty></>;
  const no = GATE.filter(g => c.gate[g.id]?.status === 'no');
  return <>
    <h1>Basic requirements</h1>
    <p className="lead">Every one must be met. A single “no” means the recommendation is rejection, and you can stop there.</p>
    {!gateNeeded(c) && <div className="notice"><b>You can skip this for an amendment.</b> The requirements were checked at the appraisal. Use it if something has changed, such as the registration, the sanctions lists or the funds available. You can answer only the ones that matter, but a “no” still means rejection, and a “not yet” has to be settled first.</div>}
    {no.length > 0 && <div className="notice bad"><b>Not met.</b> The recommendation is now rejection.</div>}
    <Panel>{GATE.map(g => { const s = c.gate[g.id] ?? { status: '', note: '' }; const [head, ...rest] = g.label.split(': '); return <div key={g.id} className="qrow tall">
      <span><b>{head}</b>{rest.length > 0 && <small>{rest.join(': ').replace(/^./, y => y.toUpperCase())}</small>}</span>
      <Seg aria={g.label} value={s.status} onChange={v => up(x => { x.gate[g.id] = { ...s, status: (v ?? '') as 'yes' }; }, `Gate: ${g.id} set to ${v}`)}
        options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'pending', label: 'Not yet' }, ...(g.na ? [{ value: 'na', label: 'Does not apply' }] : [])]} />
      <div className="qnote"><Note aria={head} value={s.note} need={s.status === 'na'} placeholder={s.status === 'na' ? 'Why does it not apply?' : 'Basis or note'} onChange={v => up(x => { x.gate[g.id] = { ...s, note: v }; })} /></div></div>; })}</Panel>
  </>;
}

export function Context({ c, up }: ViewProps) {
  const r = contextResult(c), need = contextNeeded(c), left = CONTEXT_FACTORS.length - r.rated - r.unknown;
  return <>
    <h1>Context risk</h1>
    <p className="lead">How exposed is the money before you look at the partner's own controls? The answers decide how deep the assessment goes.</p>
    {!need && <div className="notice"><b>You can skip this.</b> It is only needed for a new appraisal. Use it if something important has changed around the partner. If you still have the level from the appraisal, choose it under “Set the level yourself”. It then sets how many payments to check and how closely to follow up.</div>}
    <div className="answer" role="status">{r.level ? <><span>Context risk</span><b>{r.level}</b>{r.overridden && <span className="soft">set by you</span>}</> : !need && !r.rated && !r.unknown ? <><b>Not filled in</b><span className="soft">Optional for this type of assessment</span></> : <><b>{left} {left === 1 ? 'question' : 'questions'} left</b><span className="soft">The level appears when all are answered</span></>}</div>
    {CONTEXT_FACTORS.map((f, n) => { const s = c.context.scores[f.id] ?? { score: null, unknown: false, note: '' }, sug = contextSuggestion(c, f.id); return <section key={f.id} className="panel ctx">
      <h2>{n + 1}. {f.label}</h2>
      <Choice aria={f.label} cols={5} value={s.unknown ? 'unknown' : s.score ?? ''} onChange={v => up(x => { x.context.scores[f.id] = v === 'unknown' ? { ...s, unknown: true, score: null } : { ...s, unknown: false, score: v as number | null }; })}
        options={[...f.levels.map((l, i) => ({ value: (i + 1) as number | string, label: l, mark: sug === i + 1 && !s.score && !s.unknown })), { value: 'unknown', label: "I don't know" }]} />
      <div className="gap"><Note aria={f.label} value={s.note} need={s.unknown} placeholder={s.unknown ? 'Why is it unknown? It will count as high.' : 'Note'} onChange={v => up(x => { x.context.scores[f.id] = { ...s, note: v }; })} /></div></section>; })}
    <More label="Set the level yourself" open={!!c.context.override.level || !need}>
      <p className="soft">Use this when one serious concern outweighs the average. {r.computed && `Your answers give ${r.computed.toLowerCase()} (${r.index?.toFixed(2)} on a scale from 1 to 4).`}</p>
      <div className="grid2"><Field label="Level"><Select value={c.context.override.level} onChange={v => up(x => { x.context.override.level = v; }, `Context override set to ${v || 'none'}`)} options={[...CONTEXT_LEVELS]} blank="Follow the answers" /></Field>
        <Field label="Reason"><Area value={c.context.override.reason} bad={r.overrideInvalid} rows={2} onChange={v => up(x => { x.context.override.reason = v; })} /></Field></div>
    </More>
  </>;
}

export function Evidence({ c, up }: ViewProps) {
  const used: Record<string, number> = {};
  for (const r of Object.values(c.ratings)) for (const x of r.refs) used[x.doc] = (used[x.doc] ?? 0) + 1;
  return <>
    <div className="spread"><h1>Documents</h1><EditBtn kind="primary" onClick={() => up(x => { x.evidence.push({ id: nextId('D', x.evidence.map(d => d.id)), title: '', type: '', date: '', source: 'Partner', received: today(), classification: 'Normal', note: '' }); })}>Add a document</EditBtn></div>
    <p className="lead">A list of what you rely on. You can also add documents while you rate a control. Lod keeps the names only, never the files. Never record the identity of a survivor or whistleblower.</p>
    <AiOffer c={c} />
    {!c.evidence.length && <Empty title="No documents yet">Add the first one here, or while you rate a control.</Empty>}
    {c.evidence.map((d, i) => { const s = (f: keyof typeof d) => (v: string) => up(x => { (x.evidence[i] as unknown as Record<string, string>)[f] = v; }); return <Fold key={d.id} start={!d.title} head={<><span className="mono soft">{d.id}</span><b>{d.title || 'New document'}</b>{d.classification !== 'Normal' && <Pill tone="warn">{d.classification}</Pill>}<span className="soft small">{used[d.id] ? `used in ${used[d.id]} rating${used[d.id] === 1 ? '' : 's'}` : 'not used yet'}</span></>}>
      <div className="grid2"><Field label="Name" wide><Text value={d.title} bad={!d.title.trim()} onChange={s('title')} /></Field><Field label="Kind"><Text value={d.type} onChange={s('type')} placeholder="Policy, audit, interview…" /></Field><Field label="Sensitivity"><Select value={d.classification} blank={null} onChange={s('classification')} options={['Normal', 'Sensitive', 'Restricted']} /></Field>
        <Field label="Date of the document"><Text type="date" value={d.date} onChange={s('date')} /></Field><Field label="Received"><Text type="date" value={d.received} onChange={s('received')} /></Field><Field label="Received from"><Text value={d.source} onChange={s('source')} /></Field><Field label="Note"><Area rows={3} value={d.note} onChange={s('note')} /></Field></div>
      <div className="row gap"><EditBtn small kind="danger" disabled={!!used[d.id]} onClick={() => up(x => { x.evidence.splice(i, 1); }, undefined, `${d.id} removed`)}>Remove</EditBtn>{!!used[d.id] && <span className="small soft">Cannot be removed while a rating refers to it.</span>}</div></Fold>; })}
  </>;
}
