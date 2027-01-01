// Find a page, a control or a sub-topic by name. Opens from the rail, the menu, or with Ctrl+K.
import { useEffect, useState } from 'react';
import { Modal } from './kit';

export interface Spot { label: string; kind: string; act: () => void; words?: string }
const MOST = 8;
export function search(all: Spot[], q: string): Spot[] {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean); if (!w.length) return [];
  // A hit in the name comes before one in the other words, and the start of the name comes first.
  return all.map((s, i) => { const n = s.label.toLowerCase(), t = `${n} ${s.kind} ${s.words ?? ''}`.toLowerCase(); return { s, i, r: !w.every(x => t.includes(x)) ? 9 : n.startsWith(w[0]) ? 0 : w.every(x => n.includes(x)) ? 1 : 2 }; })
    .filter(x => x.r < 9).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.s);
}
export function Find({ all, open, setOpen }: { all: () => Spot[]; open: boolean; setOpen: (v: boolean) => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); setOpen(true); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [setOpen]);
  const shut = () => { setQ(''); setOpen(false); }, hits = open ? search(all(), q) : [], to = (s: Spot) => { shut(); s.act(); };
  return <Modal open={open} onClose={shut} title="Find" onSubmit={() => { if (hits[0]) to(hits[0]); }}>
    <input type="search" className="wide" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Such as payroll, report or F.10" aria-label="Find a page, a control or a question" />
    <p className="small soft gap" role="status">{!q.trim() ? 'Pages, controls and sub-topics. Press Enter to open the first one.' : !hits.length ? 'Nothing found. Try another word.' : hits.length > MOST ? `The first ${MOST} of ${hits.length}. Write more to narrow it down.` : `${hits.length} found`}</p>
    {hits.length > 0 && <ul className="lines found">{hits.slice(0, MOST).map((s, i) => <li key={i}><button type="button" onClick={() => to(s)}><span>{s.label}</span><span className="small soft">{s.kind}</span></button></li>)}</ul>}
    <div className="row dlg"><button type="button" className="btn" onClick={shut}>Close</button></div>
  </Modal>;
}
