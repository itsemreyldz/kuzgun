// One broken module must not take the browser with it: whatever fails inside is
// replaced by a card that starts it again.

import { Component, type ReactNode } from 'react';
import { tx } from '../lib/lang';
import { recordFault } from '../lib/faults';
import { Button } from './ui';

interface Props {
  children: ReactNode;
  /** Where the card goes when the module drew its own shell (a side panel, a dialog). */
  frame?: (card: ReactNode) => ReactNode;
}

export class ModuleBoundary extends Component<Props, { failed: boolean; run: number }> {
  state = { failed: false, run: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    recordFault('module', error);
  }

  render() {
    if (!this.state.failed) return <div key={this.state.run} className="contents">{this.props.children}</div>;
    const card = (
      <div role="alert" className="m-auto flex w-fit max-w-sm flex-col items-center gap-3 rounded-lg border border-line-strong bg-surface p-5 text-center">
        <p className="text-sm">{tx('Bu bölüm beklenmedik biçimde durdu. KUZGUN çalışmaya devam ediyor.')}</p>
        <Button variant="primary" onClick={() => this.setState((s) => ({ failed: false, run: s.run + 1 }))}>
          {tx('Modülü Yeniden Başlat')}
        </Button>
      </div>
    );
    return this.props.frame ? this.props.frame(card) : <div className="grid h-full w-full place-items-center p-4">{card}</div>;
  }
}
