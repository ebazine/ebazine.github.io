// Colours, text size, typeface and logo. Every choice shows at once, in Lod itself.
import { useState } from 'react';
import { useLogo, setLogo, type Logo } from '../logo';
import { contrast, fileLook, fontWord, FONTS_TO_PICK, PLAIN, readColour, SCHEMES, setLook, setMode, SIZES, soundLook, useLook, type Look, type Mode } from '../look';
import { download } from '../store';
import { Btn, Check, Field, Panel, Seg } from '../ui/kit';
import { LogoBtn } from './Brand';

function Colour({ label, hint, value, set }: { label: string; hint: string; value: string; set: (v: string) => void }) {
  const [t, setT] = useState<string | null>(null), wrong = t !== null && !readColour(t);
  return <Field label={label} hint={wrong ? 'Write it as #1a2b3c or as 26, 43, 60.' : hint}><span className="pickcol"><input type="color" aria-label={`${label}, colour picker`} value={value} onChange={e => { setT(null); set(e.target.value); }} />
    <input aria-label={`${label}, colour code`} className={wrong ? 'bad' : ''} value={t ?? value} spellCheck={false} onChange={e => { setT(e.target.value); const c = readColour(e.target.value); if (c) set(c); }} onBlur={() => { if (!wrong) setT(null); }} /></span></Field>;
}

export function Appearance() {
  const { look: l, mode } = useLook(), logo = useLogo(), [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const set = (p: Partial<Look>) => { if (!setLook(p)) setNote({ bad: true, text: 'This browser could not keep your choice. It lasts until you close the tab.' }); else setNote(null); };
  const f = fileLook(l), shifted = l.scheme === 'own' && contrast(l.main, '#ffffff') < 8.5;
  const save = () => download(new Blob([JSON.stringify({ lodLook: 1, look: l, logo }, null, 1)], { type: 'application/json' }), 'Lod_appearance.json');
  const open = async (file?: File) => { if (!file) return; try { const x = JSON.parse(await file.text()); if (x?.lodLook !== 1) throw new Error();
    const g = x.logo as Logo | null, fine = !!g && typeof g.src === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(g.src) && g.w > 0 && g.h > 0; set(soundLook(x.look)); if (fine) setLogo({ src: g.src, w: Number(g.w), h: Number(g.h) }); setNote({ text: `Done. Lod now uses the colours and text${fine ? ', and the logo,' : ''} from the file.` }); } catch { setNote({ bad: true, text: 'This is not a file with an appearance from Lod.' }); } };
  return <>
    <button className="link back" onClick={() => history.length > 1 ? history.back() : location.assign('#/')}>← Back</button>
    <h1>Appearance</h1>
    <p className="lead">Make Lod fit you and the organisation you work for. You see each change at once. Your assessments are not affected.</p>
    {note && <div className={`notice ${note.bad ? 'bad' : 'info'}`} role={note.bad ? 'alert' : 'status'}>{note.text}</div>}
    <Panel title="Colours">
      <div className="schemes" role="group" aria-label="Colour scheme">{[...SCHEMES, { id: 'own', label: 'Your own', main: l.main, mark: l.mark }].map(s => <button key={s.id} type="button" aria-pressed={l.scheme === s.id} onClick={() => set(s.id === 'own' ? { scheme: 'own', main: l.main, mark: l.mark } : { scheme: s.id })}>
        <span className="swatch" aria-hidden="true"><i style={{ background: s.main }} /><i style={{ background: s.mark }} /></span>{s.label}</button>)}</div>
      {l.scheme === 'own' && <><div className="grid2 gap"><Colour label="Main colour" hint="For the side panel, headings and buttons. Take it from your brand guide." value={l.main} set={main => set({ main })} /><Colour label="Highlight colour" hint="For the line that shows how far you have come, and other marks." value={l.mark} set={mark => set({ mark })} /></div>
        {shifted && <p className="small soft" role="status">White text on your main colour would be hard to read, so Lod uses a darker shade of it behind text.</p>}</>}
      <p className="small soft gap">Red, yellow and green keep their meaning for ratings and warnings in every scheme.</p>
      <div className="field gap"><span>Light or dark</span><Seg aria="Light or dark" allowClear={false} value={mode} onChange={v => setMode(v as Mode)} options={[{ value: 'auto', label: 'Same as this computer' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div>
    </Panel>
    <Panel title="Text and space">
      <div className="stack">
        <div className="field"><span>Text size</span><Seg aria="Text size" allowClear={false} value={l.size} onChange={v => set({ size: v as Look['size'] })} options={SIZES} /></div>
        <div className="field"><span>Typeface</span><Seg aria="Typeface" allowClear={false} value={l.font} onChange={v => set({ font: v as Look['font'] })} options={FONTS_TO_PICK} /></div>
        {l.font === 'own' && <Field label="Name of the typeface" hint="As it is called in Word, such as Gill Sans. It must be installed on this computer, and on the computers of those who read your files."><input value={l.fontName} maxLength={40} spellCheck={false} onChange={e => set({ fontName: fontWord(e.target.value) })} /></Field>}
        <div className="field"><span>Space</span><Seg aria="Space" allowClear={false} value={l.tight ? 'tight' : 'airy'} onChange={v => set({ tight: v === 'tight' })} options={[{ value: 'airy', label: 'Roomy' }, { value: 'tight', label: 'Compact' }]} /></div>
      </div>
    </Panel>
    <Panel title="Your logo">
      <div className="row">{logo && <span className="plate" style={{ margin: 0 }}><img src={logo.src} alt="Your logo" /></span>}<LogoBtn /></div>
      {logo && <div className="gap"><Check checked={l.logoOnTop} onChange={v => set({ logoOnTop: v })} label="Show it at the top of Lod" /></div>}
    </Panel>
    <Panel title="Reports, forms and slides">
      <Check checked={l.inFiles} onChange={v => set({ inFiles: v })} label="Use my colours and typeface in the Word files, PDF forms and slides" />
      <div className="sample gap" style={{ background: '#fff', border: '1px solid var(--rule)', borderRadius: 8, overflow: 'hidden', maxWidth: 420 }} aria-hidden="true"><div style={{ background: `#${f.deep}`, color: '#fff', borderBottom: `4px solid #${f.mark}`, padding: '14px 18px', fontWeight: 700 }}>Final report</div><div style={{ padding: '12px 18px', color: `#${f.ink}` }}><b style={{ borderBottom: `2px solid #${f.accent}` }}>1. Recommendation</b></div></div>
      <p className="small soft gap">PDF forms keep the typeface of Lod, and the paper form for scanning keeps its own look so that it can be read.</p>
    </Panel>
    <Panel title="Share it with your colleagues">
      <p>Save your choices and logo to a small file. A colleague opens it here and gets the same look. It holds nothing from your assessments.</p>
      <div className="row"><Btn onClick={save}>Save the appearance to a file</Btn></div>
      <div className="gap"><Field label="Open an appearance file"><input type="file" accept=".json,application/json" onChange={e => { open(e.target.files?.[0]); e.target.value = ''; }} /></Field></div>
    </Panel>
    <Btn kind="danger" onClick={() => { if (confirm('Go back to the look of Lod? Your logo stays.')) { set(PLAIN); setMode('auto'); } }}>Back to Lod’s own look</Btn>
  </>;
}
