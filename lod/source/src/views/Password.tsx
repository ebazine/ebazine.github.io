// A password on one assessment: set, change, remove, and open.
import { useState } from 'react';
import type { Case } from '../engine/types';
import { MIN_PASSWORD } from '../lock';
import { checkPassword, removePassword, setPassword, unlock, useStore } from '../store';
import { Btn, Check, Field, Locked, Modal } from '../ui/kit';

const Secret = ({ value, set, show, kind = 'current-password', focus }: { value: string; set: (v: string) => void; show: boolean; kind?: 'current-password' | 'new-password'; focus?: boolean }) =>
  <input type={show ? 'text' : 'password'} value={value} onChange={e => set(e.target.value)} autoComplete={kind} autoFocus={focus} spellCheck={false} autoCapitalize="off" />;

export function PasswordDialog({ c, open, onClose }: { c: Case; open: boolean; onClose: () => void }) {
  const guard = useStore().guarded[c.id], name = c.partner.acronym || c.partner.name || 'Assessment';
  const [old, setOld] = useState(''), [a, setA] = useState(''), [b, setB] = useState(''), [label, setLabel] = useState<string | null>(null), [show, setShow] = useState(false), [known, setKnown] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const shut = () => { if (busy) return; setOld(''); setA(''); setB(''); setLabel(null); setShow(false); setKnown(false); setErr(''); onClose(); };
  const short = a.length < MIN_PASSWORD, ready = !short && a === b && (guard ? !!old : known);
  const run = async (job: () => Promise<void>) => { setBusy(true); setErr('');
    try { if (guard && !await checkPassword(c.id, old)) { setErr('The present password is not right.'); setBusy(false); return; } await job(); setBusy(false); setOld(''); setA(''); setB(''); setLabel(null); setKnown(false); onClose(); }
    catch { setErr('The browser could not store the change. Nothing was changed.'); setBusy(false); } };
  const save = () => { if (ready && !busy) run(() => setPassword(c.id, a, label ?? guard?.label ?? name)); };
  return <Locked.Provider value={false}><Modal open={open} onClose={shut} title={guard ? 'Change or remove the password' : 'Set a password'} onSubmit={save}>
    <p>{guard ? 'This assessment is stored encrypted on this computer.' : 'The assessment is then stored encrypted on this computer. Lod asks for the password when you open it, and locks it again when you close or reload the page, or after 15 minutes without use.'}</p>
    <div className="stack">
      {guard && <Field label="Present password"><Secret value={old} set={setOld} show={show} /></Field>}
      <Field label={guard ? 'New password' : 'Password'} hint={a && short ? `Use at least ${MIN_PASSWORD} characters. ${MIN_PASSWORD - a.length} to go.` : 'Four or five words that do not belong together are easy to remember and hard to guess.'}><Secret kind="new-password" value={a} set={setA} show={show} /></Field>
      <Field label={guard ? 'Repeat the new password' : 'Repeat the password'} hint={b && a !== b ? 'The two do not match yet.' : undefined}><Secret kind="new-password" value={b} set={setB} show={show} /></Field>
      <Check checked={show} onChange={setShow} label="Show what I type" />
      <Field label="Name shown while it is locked" hint="Anyone who uses this computer can read it. Write something neutral if the partner’s name is sensitive."><input value={label ?? guard?.label ?? name} onChange={e => setLabel(e.target.value)} maxLength={80} /></Field>
      {!guard && <div className="notice"><Check checked={known} onChange={setKnown} label={<span><b>Nobody can recover a lost password.</b> I have put it in a safe place.</span>} /></div>}
    </div>
    {err && <div className="notice bad gap" role="alert">{err}</div>}
    <div className="row dlg"><Btn type="submit" kind="primary" disabled={!ready || busy}>{busy ? 'Encrypting…' : guard ? 'Change the password' : 'Set the password'}</Btn>{guard && <Btn kind="danger" disabled={!old || busy} onClick={() => run(() => removePassword(c.id))}>Remove the password</Btn>}<Btn onClick={shut}>Cancel</Btn></div>
  </Modal></Locked.Provider>;
}

export function LockedPage({ id, label, ai }: { id: string; label: string; ai: boolean }) {
  const [p, setP] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const open = async () => { if (!p || busy) return; setBusy(true); setErr(''); try { await unlock(id, p); } catch (e) { setErr(e instanceof Error ? e.message : 'It could not be opened.'); setBusy(false); } };
  return <form className="panel unlock" onSubmit={e => { e.preventDefault(); open(); }}>
    <h1>{label || 'Locked assessment'}</h1>
    <p className="lead">{ai ? 'AI help stands on a page of its own, so Lod asks for the password again.' : 'This assessment has a password.'}</p>
    <Field label="Password"><Secret value={p} set={setP} show={show} focus /></Field>
    <div className="gap"><Check checked={show} onChange={setShow} label="Show what I type" /></div>
    {err && <div className="notice bad gap" role="alert">{err}</div>}
    <div className="row dlg"><Btn type="submit" kind="primary" disabled={!p || busy}>{busy ? 'Opening…' : 'Open'}</Btn><a className="btn" href="./#/">All assessments</a></div>
    <p className="small soft gap">A lost password cannot be recovered. If you have saved a copy to a file, you can open that instead.</p>
  </form>;
}
