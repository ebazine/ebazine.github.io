// Shows which part of the browser's storage does not answer, and what helps.
import { useEffect, useState } from 'react';
import { checkStorage, verdict, type Answer, type StorageCheck } from '../check';
import { copies } from '../copies';
import { useStore } from '../store';
import { Btn, Empty, Panel } from '../ui/kit';

const WORD: Record<Answer, string> = { yes: 'Yes', no: 'No answer', error: 'Error', skipped: 'Not tried' };
const size = (n: number | null) => n === null ? 'Unknown' : n < 1e6 ? `${Math.ceil(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`;
export function StoragePage() {
  const s = useStore(), [r, setR] = useState<StorageCheck | null>(null), [round, setRound] = useState(0);
  useEffect(() => { let on = true; setR(null); checkStorage().then(x => { if (on) setR(x); }); return () => { on = false; }; }, [round]);
  const shown = Object.keys(s.cases).length + Object.keys(s.guarded).filter(id => !s.cases[id]).length;
  return <><h1>Check the storage</h1><p className="lead">Lod tests whether your browser can reach what it has stored. This changes nothing in your assessments.</p>
    {!r ? <Empty title="Testing…">This takes ten seconds at most.</Empty> : <>
      {verdict(r) === 'well' ? <Panel title="The storage answers"><p>{s.reserve ? 'It works again. Reload the page, and Lod puts everything together.' : 'Everything works as it should.'}</p>{s.reserve && <Btn kind="primary" onClick={() => location.reload()}>Reload</Btn>}</Panel>
        : verdict(r) === 'lod' ? <Panel title="Only Lod’s own database is stuck"><p>The browser can store things, but something holds Lod’s database. Most often that is another tab or window with Lod, also one opened from inside another app.</p><ol><li>Close every tab and window with Lod.</li><li>Force the browser to stop, in the phone’s settings under Apps. Then open Lod again.</li></ol></Panel>
        : <Panel title="The browser’s storage for this site does not answer at all"><p>The fault is in the browser, and Lod cannot repair it from a web page.</p><ol><li>Update the browser, and restart the phone or computer.</li><li>If that does not help, only clearing the site’s data does. <b>It deletes everything Lod has stored here, and what other apps on the same address have stored.</b> First open each assessment you can see, and choose <b>Save a copy to a file</b>. Those that are not shown are lost.</li></ol></Panel>}
      <p>You can go on working meanwhile. {s.reserve && 'What you do is saved in the second copy.'}</p>
      <Panel title="Details"><table><tbody>
        <tr><th>Can a new database be made?</th><td>{WORD[r.fresh]}</td></tr><tr><th>Does Lod’s database open?</th><td>{WORD[r.open]}</td></tr><tr><th>Can it be read?</th><td>{WORD[r.read]}{r.count !== null && `, ${r.count} stored`}</td></tr>
        <tr><th>Assessments shown now</th><td>{shown}</td></tr><tr><th>Second copies</th><td>{copies().length}</td></tr><tr><th>Databases on this address</th><td>{r.names ?? 'Unknown'}</td></tr><tr><th>Space used by this address</th><td>{size(r.used)}</td></tr><tr><th>Browser</th><td>{/(?:Edg|SamsungBrowser|Firefox|Chrome|Version)[A-Za-z]*\/[\d]+/.exec(navigator.userAgent)?.[0] ?? 'Unknown'}</td></tr>
      </tbody></table></Panel>
      <Btn onClick={() => setRound(x => x + 1)}>Test again</Btn></>}</>;
}
