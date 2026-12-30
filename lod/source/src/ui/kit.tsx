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
export function Select({ value, onChange, options, blank = '—', aria, bad }: { value: string; onChange: (v: string) => void; options: (string | { value: string; label: string })[]; blank?: string | null; aria?: string; bad?: boolean }) {
  return <select value={value ?? ''} aria-label={aria} disabled={useLocked()} className={bad ? 'bad' : ''} onChange={e => onChange(e.target.value)}>
    {blank !== null && <option value="">{blank}</option>}
    {options.map(o => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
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
  if (tier === 'floor') return <span className="tag floor" title="Floor control: cannot be compensated by strengths elsewhere">★ Floor</span>;
  if (tier === 'critical') return <span className="tag critical" title="Critical fiduciary control defined by this framework">◆ Critical</span>;
  return null;
}
export function Btn({ children, onClick, kind, small, disabled, title, type = 'button' }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'accent' | 'danger'; small?: boolean; disabled?: boolean; title?: string; type?: 'button' | 'submit' }) {
  return <button type={type} title={title} className={['btn', kind, small && 'small'].filter(Boolean).join(' ')} disabled={disabled} onClick={onClick}>{children}</button>;
}
export function EditBtn(p: Parameters<typeof Btn>[0]) { const locked = useLocked(); return <Btn {...p} disabled={p.disabled || locked} />; }
export const Panel = ({ title, children, right, id }: { title?: ReactNode; children: ReactNode; right?: ReactNode; id?: string }) =>
  <section className="panel" id={id}>{(title || right) && <div className="spread" style={{ marginBottom: 10 }}>{title && <h3 style={{ margin: 0 }}>{title}</h3>}{right}</div>}{children}</section>;
export function Meter({ value, tone = 'var(--brass)' }: { value: number | null; tone?: string }) {
  return <div className="bar-meter" role="img" aria-label={value === null ? 'no data' : `${Math.round(value * 100)}%`}><i style={{ width: `${Math.max(0, Math.min(1, value ?? 0)) * 100}%`, background: tone }} /></div>;
}
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} aria-labelledby={id} onClose={onClose}><h2 id={id} style={{ marginTop: 0 }}>{title}</h2>{children}</dialog>;
}
export const fmtN = (n: number | null | undefined, d = 0) => typeof n === 'number' && isFinite(n) ? n.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–';
export const pct = (n: number | null | undefined, d = 0) => typeof n === 'number' && isFinite(n) ? `${(n * 100).toFixed(d)}%` : '–';
export const nextId = (prefix: string, existing: string[]) => {
  let n = 1; const set = new Set(existing);
  while (set.has(`${prefix}${String(n).padStart(2, '0')}`)) n++;
  return `${prefix}${String(n).padStart(2, '0')}`;
};

export function PlumbMark({ size = 30 }: { size?: number }) {
  return <svg width={size * 0.62} height={size} viewBox="0 0 31 50" aria-hidden="true">
    <path d="M15.5 0v19" stroke="currentColor" strokeWidth="2.2" />
    <path d="M10.5 18h10l2.5 7.5c1.2 3.6.4 7.3-1.9 10.4L15.5 48l-5.6-12.1c-2.3-3.1-3.1-6.8-1.9-10.4Z" fill="var(--brass)" />
    <path d="M15.5 21v24" stroke="#1b1307" strokeOpacity=".35" strokeWidth="1.4" />
  </svg>;
}
