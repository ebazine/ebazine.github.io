// The findings as slides, before or after the management response.
import { useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { partnerPlan, planStats } from '../engine/plan';
import { useLogo } from '../logo';
import { fileLook, useLook } from '../look';
import { planSlides, visible, type SlideChoice } from '../slides/plan';
import { download } from '../store';
import { useWaterWords, WaterChoice } from '../water';
import { Btn, Choice, Empty, Locked, Panel, Seg } from '../ui/kit';

export function Slides({ c, go }: ViewProps) {
  const s = planStats(c), secret = partnerPlan(c).secret, logo = useLogo(), water = useWaterWords(c); useLook();
  const [o, setO] = useState<SlideChoice>({ stage: s.answered ? 'after' : 'before', reader: 'partner', only: 'all' }), [busy, setBusy] = useState(false), [err, setErr] = useState(false);
  const set = (p: Partial<SlideChoice>) => setO(x => ({ ...x, ...p })), slides = useMemo(() => planSlides(c, o), [c, o]), shown = visible(c, o).findings.length, severe = visible(c, { ...o, only: 'severe' }).findings.length, every = visible(c, { ...o, only: 'all' }).findings.length;
  const make = async () => { setBusy(true); setErr(false);
    try { const { slidesPptx } = await import('../slides/make'), b = await slidesPptx(c, o, logo, water), who = (c.partner.acronym || c.partner.name || 'partner').replace(/[^\w-]+/g, '_').slice(0, 40);
      download(new Blob([b as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), `${o.stage === 'after' ? 'Findings_and_response' : 'Findings'}_${who}${o.reader === 'own' ? '_INTERNAL' : ''}.pptx`); } catch { setErr(true); }
    setBusy(false); };
  if (!c.findings.length) return <><h1>Slides</h1><Empty title="No findings yet"><p>The slides are made from your findings. Add a finding first.</p><Btn kind="primary" onClick={() => go('findings')}>Go to findings</Btn></Empty></>;
  const tints = fileLook();
  return <Locked.Provider value={false}>
    <h1>Slides</h1>
    <p className="lead">A PowerPoint presentation of the findings, ready to show in a meeting. You can change everything in it afterwards.</p>
    <Panel title="When do you show them?">
      <Choice aria="When do you show them?" cols={2} value={o.stage} onChange={v => v && set({ stage: v as SlideChoice['stage'] })} options={[
        { value: 'before', label: 'Before the management response', text: 'What you found, why it matters and what you recommend. Ends with what you need from the partner.' },
        { value: 'after', label: 'After the management response', text: 'Each recommendation with the answer, what will be done, who does it and by when.' }]} />
      {o.stage === 'after' && s.answered < s.asked && <p className="notice gap" role="status">{s.answered ? `Management has answered ${s.answered} of ${s.asked} recommendations.` : 'Management has not answered yet.'} The others are marked “No answer yet”. <button className="link" onClick={() => go('plan')}>Go to the action plan</button></p>}
    </Panel>
    <Panel title="Who will see them?">
      <Choice aria="Who will see them?" cols={2} value={o.reader} onChange={v => v && set({ reader: v as SlideChoice['reader'] })} options={[
        { value: 'partner', label: 'The partner', text: 'Leaves out your own measures, your conclusion and your comments on the answers.' },
        { value: 'own', label: 'Only your own organisation', text: 'Everything, with your conclusion. Marked as internal on every slide.' }]} />
      {secret.length > 0 && <p className={`notice gap${o.reader === 'own' ? ' bad' : ''}`}>{o.reader === 'own' ? <><b>Do not show these slides to the partner.</b> They describe {secret.map(f => f.id).join(', ')}, where a suspicion is being reported.</> : <><b>{secret.map(f => f.id).join(', ')} {secret.length === 1 ? 'is' : 'are'} left out,</b> because a suspicion is being reported. The slides do not mention it.</>}</p>}
      <div className="field gap"><span>Which findings?</span><Seg aria="Which findings?" allowClear={false} value={o.only} onChange={v => set({ only: v as SlideChoice['only'] })} options={[{ value: 'all', label: `All (${every})` }, { value: 'severe', label: `Critical and high only (${severe})` }]} /></div>
    </Panel>
    <Panel title={`The ${slides.length} slides`}>
      <ol className="slidelist">{slides.map((x, i) => <li key={i}>{x.title}</li>)}</ol>
      <div className="gap"><WaterChoice c={c} /></div>
      <p className="gap">The slides use these two colours: {[tints.deep, tints.mark].map(x => <span key={x} className="tint" style={{ background: `#${x}` }} aria-hidden="true" />)}</p>
      <div className="row gap"><Btn kind="primary" disabled={busy || !shown} onClick={make}>{busy ? 'Making the slides…' : 'Download the slides (PowerPoint)'}</Btn><a className="btn" href="#/look">Change colours or logo</a></div>
      {!shown && <p className="small soft gap">There is no finding to show with these choices.</p>}
      {err && <div className="notice bad gap" role="alert">The file could not be made. Reload the page and try again.</div>}
      <p className="small soft gap">Long texts are shortened on the slide. The whole text is in the speaker notes, so read the notes before you share the file.</p>
    </Panel>
  </Locked.Provider>;
}
