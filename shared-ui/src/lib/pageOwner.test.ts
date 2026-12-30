import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeModule, resetBridgeMock } from '../test/bridgeMock';
import { makeVault } from '../test/vaultFixture';
import { resetUIForTests, useUI } from '../store';
import { makeTab } from '../store/model';
import { tooLate, type PageReport } from './pageOwner';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
void bridgeModule;

/** An engine of its own kind: pages with numbers for names, reports that come later than they happened. */
class PretendEngine {
  private pages = new Set<string>();
  private queue: PageReport[] = [];
  open = (id: string) => this.pages.add(id);
  close = (id: string) => this.pages.delete(id);
  happens = (kind: string, id?: string) => this.queue.push({ kind, id });
  /** What still counts when the queue is read. */
  deliver = () => this.queue.splice(0).filter((r) => !tooLate(r, (id) => this.pages.has(id))).map((r) => r.kind);
}

describe('reports of pages', () => {
  it('count only while the page lives, for any engine', () => {
    const engine = new PretendEngine();
    engine.open('1');
    engine.open('2');
    engine.happens('title', '1');
    engine.happens('title', '2');
    engine.happens('shortcut', '1');
    engine.happens('ghost');
    engine.close('1');
    expect(engine.deliver()).toEqual(['title', 'shortcut', 'ghost']);
  });
});

describe('the interface', () => {
  beforeEach(() => {
    resetBridgeMock();
    resetUIForTests();
    useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
  });

  it('says and keeps nothing for a tab that was closed', () => {
    const hear = useUI.getState().applyPaneEvent;
    hear({ kind: 'blocked', id: 'gone', url: 'https://ads.example/', current: '' });
    hear({ kind: 'asked', id: 'gone', url: 'https://b.example/', what: 'camera' });
    hear({ kind: 'media', id: 'gone', url: 'https://b.example/v.mp4' });
    hear({ kind: 'menu', id: 'gone', action: 'basket', value: 'x' });
    expect(useUI.getState()).toMatchObject({ toast: null, asked: {}, mediaPages: {} });
    hear({ kind: 'media', id: 'a', url: 'https://a.example/v.mp4' });
    hear({ kind: 'media', id: 'dock-1', url: 'https://c.example/v.mp4' });
    expect(Object.keys(useUI.getState().mediaPages)).toEqual(['a', 'dock-1']);
    // What was known of a tab goes with it.
    hear({ kind: 'asked', id: 'a', url: 'https://a.example/', what: 'camera' });
    hear({ kind: 'film', id: 'a', url: 'https://a.example/' });
    useUI.getState().closeTab('a');
    expect(useUI.getState()).toMatchObject({ films: {}, asked: {} });
    expect(Object.keys(useUI.getState().mediaPages)).toEqual(['dock-1']);
  });
});
