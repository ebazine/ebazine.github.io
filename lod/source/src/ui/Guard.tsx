import { Component, type ReactNode } from 'react';
import type { Case } from '../engine/types';
import { download, exportCase, fileName } from '../store';

/** If one page fails, the rest of Lod keeps working and the assessment can still be saved. */
export class Guard extends Component<{ c?: Case; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(before: { c?: Case }) { if (this.state.failed && before.c !== this.props.c) this.setState({ failed: false }); }
  render() {
    const { c } = this.props; if (!this.state.failed) return this.props.children;
    return <div className="notice bad" role="alert"><b>Lod could not show this page.</b> Your answers are still saved on this computer. Save a copy to a file, and then reload the page.
      <div className="row gap">{c && <button className="btn small" onClick={async () => download(await exportCase(c, ''), fileName(c))}>Save a copy</button>}<button className="btn small" onClick={() => location.reload()}>Reload</button></div></div>;
  }
}
