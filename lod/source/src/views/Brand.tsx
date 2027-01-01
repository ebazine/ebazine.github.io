import { useState } from 'react';
import { prepareLogo, setLogo, useLogo } from '../logo';
import { Btn, Field, Modal } from '../ui/kit';
import { LodName } from '../ui/Logo';

export function LogoDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const logo = useLogo(), [err, setErr] = useState(''), [note, setNote] = useState('');
  const take = async (f?: File) => { if (!f) return; setErr(''); setNote('');
    try { const p = await prepareLogo(f), kept = setLogo(p.logo); setNote([p.pale && 'This logo is very light and may be hard to see on white paper. Use a dark version if you have one.', !kept && 'This browser could not save the logo. It is used until you close the tab.'].filter(Boolean).join(' ')); } catch (e) { setErr((e as Error).message); } };
  return <Modal open={open} onClose={onClose} title="Your logo">
    <p>Your logo appears in the final report, the action plan, the forms and the slides, and at the top of Lod if you wish.</p>
    <div className="logo-box">{logo ? <img src={logo.src} alt="Your logo" /> : <span className="soft">No logo yet. The reports use the mark of Lod.</span>}</div>
    <Field label={logo ? 'Choose another picture' : 'Choose a picture'} hint="PNG, JPG, SVG or WebP. A dark logo on a transparent or white background works best."><input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={e => { take(e.target.files?.[0]); e.target.value = ''; }} /></Field>
    {err && <div className="notice bad gap" role="alert">{err}</div>}{note && <div className="notice gap" role="status">{note}</div>}
    <p className="small soft gap">The logo is stored in this browser only. It is not part of a saved copy of an assessment, so add it again on another computer.</p>
    <div className="row dlg"><Btn kind="primary" onClick={onClose}>Done</Btn>{logo && <Btn kind="danger" onClick={() => { setLogo(null); setErr(''); setNote(''); }}>Remove the logo</Btn>}</div>
  </Modal>;
}
export function LogoBtn() { const [open, setOpen] = useState(false), logo = useLogo(); return <><Btn onClick={() => setOpen(true)}>{logo ? 'Change your logo' : 'Add your logo'}</Btn><LogoDialog open={open} onClose={() => setOpen(false)} /></>; }
/** The logo as it stands on a report: the user's own, or else the mark of Lod. */
export function ReportLogo() { const logo = useLogo(); return logo ? <img className="own-logo" src={logo.src} alt="" /> : <LodName size={42} dark={false} />; }
