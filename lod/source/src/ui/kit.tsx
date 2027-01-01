import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

export const Locked = createContext(false);
const useLocked = () => useContext(Locked);

export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <label className="field" style={wide ? { gridColumn: '1 / -1' } : undefined}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Text({ value, onChange, placeholder, bad, type = 'text', aria }: { value: string; onChange: (v: string) => void; placeholder?: string; bad?: boolean; type?: string; aria?: string }) {
  return <input type={type} value={value ?? ''} placeholder={placeholder} aria-label={aria} className={bad ? 'bad' : ''} disabled={useLocked()} onChange={e => onChange(e.target.value)} />;
}
export function Area({ value, onChange, rows = 3, placeholder, bad, aria }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; bad?: boolean; aria?: string }) {
  return <textarea rows={rows} value={value ?? ''} placeholder={placeholder} aria-label={aria} className={bad ? 'bad' : ''} disabled={useLocked()} onChange={e => onChange(e.target.value)} />;
}
export function Num({ value, onChange, placeholder, aria, step }: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string; aria?: string; step?: string }) {
  const [txt, setTxt] = useState(value === null || value === undefined ? '' : String(value));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setTxt(value === null || value === undefined ? '' : String(value)); last.current = value; } }, [value]);
  return <input type="number" inputMode="decimal" step={step ?? 'any'} value={txt} placeholder={placeholder} aria-label={aria} disabled={useLocked()} className="num"
    onChange={e => { setTxt(e.target.value); const n = e.target.value === '' ? null : Number(e.target.value); if (n === null || isFinite(n)) { last.current = n; onChange(n); } }} />;
}
export function Select({ value, onChange, options, blank = '—', aria, bad }: { value: string; onChange: (v: string) => void; options: (string | { value: string; label: string; group?: string })[]; blank?: string | null; aria?: string; bad?: boolean }) {
  const one = (o: string | { value: string; label: string }) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>;
  const groups = [...new Set(options.map(o => typeof o === 'string' ? '' : o.group ?? ''))];
  return <select value={value ?? ''} aria-label={aria} disabled={useLocked()} className={bad ? 'bad' : ''} onChange={e => onChange(e.target.value)}>
    {blank !== null && <option value="">{blank}</option>}
    {groups.map(g => { const own = options.filter(o => (typeof o === 'string' ? '' : o.group ?? '') === g).map(one); return g ? <optgroup key={g} label={g}>{own}</optgroup> : own; })}
  </select>;
}
export function Seg<T extends string | number>({ value, onChange, options, rating, aria, allowClear = true }: { value: T | null | ''; onChange: (v: T | null) => void; options: { value: T; label: string; title?: string }[]; rating?: boolean; aria: string; allowClear?: boolean }) {
  const locked = useLocked();
  return <div className={'seg' + (rating ? ' rating' : '')} role="group" aria-label={aria}>
    {options.map(o => <button type="button" key={String(o.value)} data-v={o.value} title={o.title} disabled={locked} aria-pressed={value === o.value}
      onClick={() => onChange(value === o.value && allowClear ? null : o.value)}>{o.label}</button>)}
  </div>;
}
export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return <label className="row" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={checked} disabled={useLocked()} onChange={e => onChange(e.target.checked)} /> {label}</label>;
}
export const Pill = ({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'info' | 'neutral'; children: ReactNode }) => <span className={'pill ' + tone}>{children}</span>;
export const Rate = ({ v }: { v: number | null | undefined }) => <span className={'rate r' + (v ?? 0)} aria-label={v ? `rating ${v}` : 'not rated'}>{v ?? '–'}</span>;
export function TierTag({ tier }: { tier: string }) {
  if (tier === 'floor') return <span className="tag floor" title="Must hold on its own: strengths elsewhere cannot make up for it">★ Floor control</span>;
  if (tier === 'critical') return <span className="tag critical" title="Essential for protecting the money: a failure decides the topic">◆ Critical control</span>;
  return null;
}
export function Btn({ children, onClick, kind, small, disabled, title, type = 'button' }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'accent' | 'danger'; small?: boolean; disabled?: boolean; title?: string; type?: 'button' | 'submit' }) {
  return <button type={type} title={title} className={['btn', kind, small && 'small'].filter(Boolean).join(' ')} disabled={disabled} onClick={onClick}>{children}</button>;
}
export function EditBtn(p: Parameters<typeof Btn>[0]) { const locked = useLocked(); return <Btn {...p} disabled={p.disabled || locked} />; }
export const Panel = ({ title, children, right, id }: { title?: ReactNode; children: ReactNode; right?: ReactNode; id?: string }) =>
  <section className="panel" id={id}>{(title || right) && <div className="spread" style={{ marginBottom: 10 }}>{title && <h2 className="pt">{title}</h2>}{right}</div>}{children}</section>;
export function Meter({ value, tone = 'var(--accent)' }: { value: number | null; tone?: string }) {
  return <div className="bar-meter" role="img" aria-label={value === null ? 'no data' : `${Math.round(value * 100)}%`}><i style={{ width: `${Math.max(0, Math.min(1, value ?? 0)) * 100}%`, background: tone }} /></div>;
}
/** With "onSubmit", the Enter key does the same as the main button. */
export function Modal({ open, onClose, title, children, onSubmit }: { open: boolean; onClose: () => void; title: string; children: ReactNode; onSubmit?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} aria-labelledby={id} onClose={onClose}><h2 id={id} style={{ marginTop: 0 }}>{title}</h2>{onSubmit ? <form onSubmit={e => { e.preventDefault(); onSubmit(); }}>{children}</form> : children}</dialog>;
}
/** A table that may be wider than the screen. It takes focus, so that the arrow keys can move it. */
export const Scroll = ({ label, children, framed }: { label: string; children: ReactNode; framed?: boolean }) => <div className={framed ? 'tablewrap' : 'scroll'} tabIndex={0} role="region" aria-label={label}>{children}</div>;
export const fmtN = (n: number | null | undefined, d = 0) => typeof n === 'number' && isFinite(n) ? n.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–';
export const pct = (n: number | null | undefined, d = 0) => typeof n === 'number' && isFinite(n) ? `${(n * 100).toFixed(d)}%` : '–';
export const nextId = (prefix: string, existing: string[]) => {
  let n = 1; const set = new Set(existing);
  while (set.has(`${prefix}${String(n).padStart(2, '0')}`)) n++;
  return `${prefix}${String(n).padStart(2, '0')}`;
};

/** A short set of answers shown as large buttons, each with its meaning spelled out. */
export function Choice<T extends string | number>({ value, onChange, options, aria, cols, clear = true }: { value: T | null | ''; onChange: (v: T | null) => void; options: { value: T; label: string; text?: string; mark?: boolean }[]; aria: string; cols?: number; clear?: boolean }) {
  const locked = useLocked();
  return <div className="choice" role="group" aria-label={aria} style={cols ? { ['--cols' as string]: cols } : undefined}>
    {options.map(o => <button type="button" key={String(o.value)} disabled={locked} aria-pressed={value === o.value} onClick={() => onChange(value === o.value && clear ? null : o.value)}>
      <span className="dot" aria-hidden="true" /><span><b>{o.label}</b>{o.text && <span className="tx">{o.text}</span>}{o.mark && <span className="hintmark">Fits your figures</span>}</span></button>)}
  </div>;
}
/** A note that stays out of the way until it is wanted or needed. */
export function Note({ value, onChange, aria, need, placeholder }: { value: string; onChange: (v: string) => void; aria: string; need?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false); const locked = useLocked();
  if (!value && !open && !need) return locked ? null : <button type="button" className="link small" onClick={() => setOpen(true)} aria-label={`Add a note: ${aria}`}>+ Add a note</button>;
  return <Text aria={aria} value={value} onChange={onChange} bad={need && !value.trim()} placeholder={placeholder ?? 'Note'} />;
}
export function More({ label, children, open }: { label: ReactNode; children: ReactNode; open?: boolean }) {
  return <details className="more" open={open}><summary>{label}</summary><div className="more-body">{children}</div></details>;
}
/** One entry in a list: a summary line that opens to show the form. */
export function Fold({ head, children, start, id }: { head: ReactNode; children: ReactNode; start?: boolean; id?: string }) {
  const [open, setOpen] = useState(!!start);
  return <section className={'fold' + (open ? ' open' : '')} id={id}>
    <button type="button" className="fold-head" aria-expanded={open} onClick={() => setOpen(!open)}><span className="fold-in">{head}</span><span className="chev" aria-hidden="true">›</span></button>
    {open && <div className="fold-body">{children}</div>}</section>;
}
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const shut = (e: Event) => { const d = ref.current; if (!d?.open) return; if (e instanceof KeyboardEvent) { if (e.key === 'Escape') { d.open = false; d.querySelector('summary')?.focus(); } } else if (!d.contains(e.target as Node)) d.open = false; };
    addEventListener('pointerdown', shut); addEventListener('keydown', shut); return () => { removeEventListener('pointerdown', shut); removeEventListener('keydown', shut); };
  }, []);
  return <details className="menu" ref={ref}><summary>{label}</summary><div className="menu-body" onClick={() => { if (ref.current) ref.current.open = false; }}>{children}</div></details>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><b>{title}</b>{children && <div>{children}</div>}</div>;
