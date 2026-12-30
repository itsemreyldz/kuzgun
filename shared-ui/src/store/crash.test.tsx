import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorPage } from '../components/ErrorPage';
import { bridge } from '../lib/bridge';
import { isLive, makeTab, resetUIForTests, useUI } from '.';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const page = (id: string) => makeTab({ id, url: `https://${id}.example/`, title: id });
const crash = (id: string, frozen: boolean) => act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id, frozen }));
const tab = (id: string) => useUI.getState().tabs.find((t) => t.id === id)!;

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [page('a'), page('b')], activeTabId: 'a' });
});

describe('one page process fails', () => {
  it('marks only that tab, and the others stay as they were', () => {
    crash('b', false);
    expect(tab('b').error?.code).toBe('crashed');
    expect(tab('a').error).toBeNull();
    expect(useUI.getState().activeTabId).toBe('a');
  });

  it('tells a page that stopped answering from one that is gone', () => {
    crash('a', true);
    expect(tab('a').error?.code).toBe('frozen');
  });

  it('keeps the address, so reloading brings the same page back', () => {
    crash('a', false);
    expect(tab('a').error?.url).toBe('https://a.example/');
    expect(isLive(tab('a'))).toBe(true);
  });

  it('a late "loaded" from the dead page does not clear the notice', () => {
    crash('a', false);
    act(() => useUI.getState().applyPaneEvent({ kind: 'loaded', id: 'a' }));
    expect(tab('a').error?.code).toBe('crashed');
  });

  it('reloads the page when the user asks, and the notice goes', async () => {
    crash('a', false);
    await act(() => useUI.getState().pageAction('reload'));
    expect(tab('a').error).toBeNull();
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
  });
});

describe('a page that ends again and again', () => {
  afterEach(() => vi.useRealTimers());

  it('is held alone, and offers a clean tab instead of the same page once more', async () => {
    crash('a', false);
    expect(tab('a').error?.times).toBeUndefined();
    await act(() => useUI.getState().pageAction('reload'));
    crash('a', false);
    expect(tab('a').error?.times).toBe(2);
    expect(tab('b').error).toBeNull();
    render(<ErrorPage tab={tab('a')} />);
    expect(screen.getByTestId('fell-again')).toHaveTextContent('Son 10 dakikada 2 kez oldu');
    await userEvent.click(screen.getByRole('button', { name: 'Temiz bir sekmede dene' }));
    const fresh = useUI.getState().tabs.find((t) => t.container === 'temp')!;
    expect([fresh.url, fresh.isPrivate]).toEqual(['https://a.example/', true]);
    expect(tab('a').error?.code).toBe('crashed');
  });

  it('forgets ends that are long past or were of another site', () => {
    vi.useFakeTimers();
    crash('a', false);
    vi.advanceTimersByTime(11 * 60_000);
    crash('a', false);
    expect(tab('a').error?.times).toBeUndefined();
    act(() => useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://other.example/' }));
    crash('a', false);
    expect(tab('a').error?.times).toBeUndefined();
  });
});

describe('a page that a form led to', () => {
  const lost = (over = {}) => act(() => useUI.getState().applyPaneEvent({ kind: 'load_error', id: 'a', url: 'https://a.example/', code: 'connect', ...over }));

  it('is not asked for again when the network is back', () => {
    lost({ form: true });
    const { unmount } = render(<ErrorPage tab={tab('a')} />);
    act(() => void dispatchEvent(new Event('online')));
    expect(b.paneHistory).not.toHaveBeenCalled();
    expect(screen.getByTestId('form-held')).toBeInTheDocument();
    unmount();
    // Any other page is.
    lost();
    render(<ErrorPage tab={tab('a')} />);
    act(() => void dispatchEvent(new Event('online')));
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
  });

  it('leads back to the form, and sends it again only when that is what is asked for', async () => {
    const step = (away: number, url: string) => ({ entry: 20 + away, title: 'x', url, away });
    b.paneTrail.mockResolvedValue([step(-2, 'https://b.example/'), step(-1, 'https://a.example/form'), step(0, 'https://a.example/')]);
    lost({ form: true });
    const { unmount } = render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Forma dön' }));
    expect(b.paneTrailGo.mock.calls).toEqual([['a', 19]]);
    expect(b.paneHistory).not.toHaveBeenCalled();
    // Until the page has moved, this tab still stands at the address that failed.
    expect(tab('a').error).not.toBeNull();
    act(() => useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://a.example/form' }));
    expect(tab('a')).toMatchObject({ url: 'https://a.example/form', error: null });
    unmount();
    // Many forms are sent to their own address: there is no news of another one then.
    b.paneTrail.mockResolvedValue([step(-1, 'https://a.example/form'), step(0, 'https://a.example/form')]);
    act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id: 'a', frozen: false, form: true }));
    await act(() => useUI.getState().pageAction('back'));
    expect(tab('a').error).toBeNull();
    lost({ form: true });
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Formu yeniden gönder' }));
    expect(b.paneHistory).toHaveBeenLastCalledWith('a', 'resend');
  });

  it('asks before the answer of a form is loaded again, and the page stays as it is', async () => {
    act(() => useUI.getState().applyPaneEvent({ kind: 'resend', id: 'a' }));
    const { unmount } = render(<ErrorPage tab={tab('a')} />);
    expect(screen.getByRole('heading', { name: 'Form yeniden gönderilsin mi?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vazgeç, sayfaya dön' }));
    expect(tab('a').error).toBeNull();
    expect(b.paneHistory).not.toHaveBeenCalled();
    unmount();
    act(() => useUI.getState().applyPaneEvent({ kind: 'resend', id: 'a' }));
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Formu yeniden gönder' }));
    expect(b.paneHistory.mock.calls).toEqual([['a', 'resend']]);
  });

  it('is not loaded again by itself when its frozen process was ended', async () => {
    crash('a', true);
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sayfayı sonlandır ve yeniden yükle' }));
    act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id: 'a', frozen: false, form: true }));
    expect(b.paneHistory).not.toHaveBeenCalled();
    expect(tab('a').error).toMatchObject({ code: 'crashed', form: true });
  });
});

describe('the engine of one account ends', () => {
  it('gives the page up, and trying again makes another one instead of reloading a dead one', async () => {
    act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id: 'a', frozen: false, gone: true }));
    expect(tab('a').error?.code).toBe('crashed');
    expect([isLive(tab('a')), isLive(tab('b'))]).toEqual([false, true]);
    await act(() => useUI.getState().pageAction('reload'));
    expect([tab('a').error, isLive(tab('a')), tab('a').url]).toEqual([null, true, 'https://a.example/']);
    expect(b.paneHistory).not.toHaveBeenCalled();
  });
});

describe('a page that stopped answering', () => {
  it('offers to end it, and the page is loaded again when its process has gone', async () => {
    crash('a', true);
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sayfayı sonlandır ve yeniden yükle' }));
    expect(b.paneEndRenderer).toHaveBeenCalledWith('a');
    // The engine reports the end of the process; that is the moment to load again.
    crash('a', false);
    expect(tab('a').error).toBeNull();
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
  });

  it('lets the user wait: the notice goes and the page stays as it is', async () => {
    crash('a', true);
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Beklemeye devam et' }));
    expect(tab('a').error).toBeNull();
    expect(b.paneEndRenderer).not.toHaveBeenCalled();
  });

  it('a crashed page offers only reloading', () => {
    crash('a', false);
    render(<ErrorPage tab={tab('a')} />);
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sayfayı sonlandır ve yeniden yükle' })).toBeNull();
  });

  it('a notice of a tab that closed leaves nothing behind', () => {
    crash('a', true);
    act(() => useUI.getState().closeTab('a'));
    crash('a', false);
    expect(useUI.getState().tabs.some((t) => t.id === 'a')).toBe(false);
  });
});
