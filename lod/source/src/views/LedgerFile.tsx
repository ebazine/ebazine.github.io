// Opening a ledger and saying which column is which. Used by the spot check and by AI help.
import { useMemo, useState } from 'react';
import { COL_LABEL, COLS, guess, LedgerError, openLedger, readRows, type Col, type Ledger, type Map_, type Sheet } from '../spot/ledger';
import { Field, fmtN, Num, Select } from '../ui/kit';

export interface LedgerFile {
  file: { name: string; sheets: Sheet[] } | null; at: number; head: number; map: Map_; err: string; busy: boolean; ledger: Ledger | null; source: string;
  use(i: number): void; setHead(n: number): void; setCol(k: Col, v: string): void; open(f: File): Promise<void>; close(): void;
}
export function useLedger(): LedgerFile {
  const [file, setFile] = useState<LedgerFile['file']>(null), [at, setAt] = useState(0), [map, setMap] = useState<Map_>({}), [head, setHead] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const pick = (sheets: Sheet[], i: number) => { const g = guess(sheets[i].rows); setAt(i); setHead(Math.max(0, g.head)); setMap(g.map); };
  const open = async (f: File) => { setErr(''); setBusy(true); setFile(null);
    try { const sheets = await openLedger(f.name, await f.arrayBuffer()), score = sheets.map(x => Object.keys(guess(x.rows).map).length); setFile({ name: f.name, sheets }); pick(sheets, score.indexOf(Math.max(...score))); }
    catch (e) { setErr(e instanceof LedgerError ? e.message : 'Lod could not read this file. Save it as CSV and try again.'); }
    setBusy(false); };
  const ledger = useMemo(() => file && (map.amount !== undefined || map.debit !== undefined) ? readRows(file.sheets[at], head, map) : null, [file, at, head, map]);
  return { file, at, head, map, err, busy, ledger, source: file ? `${file.name}${file.sheets.length > 1 ? `, sheet ${file.sheets[at].name}` : ''}` : '', open, setHead,
    use: i => file && pick(file.sheets, i), close: () => setFile(null), setCol: (k, v) => setMap(m => { const n = { ...m }; if (v === '') delete n[k]; else n[k] = Number(v); return n; }) };
}

export const LedgerInput = ({ l, onOpen, disabled }: { l: LedgerFile; onOpen?: () => void; disabled?: boolean }) => <>
  <input className="file" type="file" disabled={disabled || l.busy} aria-label="Ledger file" accept=".xlsx,.xlsm,.csv,.txt,.tsv" onChange={e => { const f = e.target.files?.[0]; if (f) { onOpen?.(); l.open(f); } e.target.value = ''; }} />
  {l.busy && <p role="status">Reading the file…</p>}{l.err && <div className="notice bad gap" role="alert">{l.err}</div>}</>;

export function LedgerColumns({ l, ccy, onChange }: { l: LedgerFile; ccy: string; onChange?: () => void }) {
  const { file, at, head, map, ledger } = l; if (!file) return null;
  return <>
    <h3>{file.name}</h3>
    <div className="grid4">
      {file.sheets.length > 1 && <Field label="Sheet"><Select value={String(at)} blank={null} onChange={v => { onChange?.(); l.use(Number(v)); }} options={file.sheets.map((x, i) => ({ value: String(i), label: x.name }))} /></Field>}
      <Field label="Row with the headings"><Num value={head + 1} onChange={v => { onChange?.(); l.setHead(Math.max(0, (v ?? 1) - 1)); }} /></Field>
      {COLS.map(k => <Field key={k} label={COL_LABEL[k]}><Select value={map[k] === undefined ? '' : String(map[k])} blank="Not in the file" bad={k === 'amount' && map.amount === undefined && map.debit === undefined} onChange={v => { onChange?.(); l.setCol(k, v); }}
        options={Array.from({ length: Math.max(...file.sheets[at].rows.slice(0, 60).map(r => r.length)) }, (_, i) => ({ value: String(i), label: `${i + 1}. ${String(file.sheets[at].rows[head]?.[i] ?? 'no heading').slice(0, 40)}` }))} /></Field>)}
    </div>
    {!ledger ? <div className="notice gap">Say which column holds the amount.</div> : !ledger.rows.length ? <div className="notice bad gap">No payments were found with these columns. Check the row with the headings, the date and the amount.</div> : <>
      <div className="tiles gap"><div className="tile"><span className="v">{fmtN(ledger.rows.length)}</span><span className="l">Payments</span></div><div className="tile"><span className="v">{fmtN(ledger.value)}</span><span className="l">Total {ccy}</span></div>
        <div className="tile"><span className="v">{fmtN(ledger.credits.n)}</span><span className="l">Corrections and refunds, {fmtN(ledger.credits.value)}</span></div><div className="tile"><span className="v">{fmtN(ledger.skipped)}</span><span className="l">Rows left out: totals, headings, no date or amount</span></div></div>
      <p><b>Compare the total with the financial report before you go on.</b> If they differ, something is missing from the list, or it holds more than the costs.{ledger.flipped && ' Costs are written with a minus sign in this file, so Lod turned the signs around.'}{ledger.unsureDates && ' Dates such as 03/04 can be read in two ways. Lod reads the day first.'}</p></>}
  </>;
}
