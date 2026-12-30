import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { ContextCard, PanelActions, PanelFooter, Skeleton, wordsIn } from './parts';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ vault: makeVault(), phase: 'unlocked' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the actions of a result panel', () => {
  it('copies, and says so with a tick for two seconds', async () => {
    vi.useFakeTimers();
    b.clipboardWrite.mockResolvedValue(undefined);
    render(<PanelActions title="Özet" text="birinci cümle" />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Panoya kopyala' })));
    expect(b.clipboardWrite).toHaveBeenCalledWith('birinci cümle');
    expect(screen.getByRole('button', { name: 'Kopyalandı' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1900));
    expect(screen.getByRole('button', { name: 'Kopyalandı' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole('button', { name: 'Panoya kopyala' })).toBeInTheDocument();
  });

  it('saves a page result as a note of that page', async () => {
    b.notesAddPage.mockResolvedValue('n1');
    render(<PanelActions title="Haber" text="gövde" url="https://a.example/x" />);
    fireEvent.click(screen.getByRole('button', { name: 'Notlara kaydet' }));
    await waitFor(() => expect(b.notesAddPage).toHaveBeenCalledWith('https://a.example/x', 'Haber', 'gövde'));
    await waitFor(() => expect(useUI.getState().toast).toBe('Notlara kaydedildi.'));
  });

  it('saves anything else as an ordinary note, and says when it cannot', async () => {
    b.notesSave.mockRejectedValue({ code: 'locked', message: 'x' });
    render(<PanelActions title="Tablo" text={'a\tb'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Notlara kaydet' }));
    await waitFor(() => expect(b.notesSave).toHaveBeenCalledWith(null, 'Tablo', 'a\tb'));
    await waitFor(() => expect(useUI.getState().toast).toBe('Not kaydedilemedi.'));
  });

  it('keeps nothing of a private page, also when another tab is in front by then', () => {
    const hidden = makeTab({ id: 'p', url: 'https://a.example/x', isPrivate: true });
    useUI.setState({ tabs: [hidden, makeTab({ id: 'a', url: 'https://b.example/' })], activeTabId: 'a' });
    const { rerender } = render(<PanelActions title="Haber" text="gövde" url="https://a.example/x" />);
    expect(screen.queryByRole('button', { name: 'Notlara kaydet' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Panoya kopyala' })).toBeInTheDocument();
    rerender(<PanelActions title="Haber" text="gövde" url="https://b.example/" />);
    expect(screen.getByRole('button', { name: 'Notlara kaydet' })).toBeInTheDocument();
    act(() => useUI.setState({ activeTabId: 'p' }));
    expect(screen.queryByRole('button', { name: 'Notlara kaydet' })).toBeNull();
  });

  it('offers nothing while there is nothing to take', () => {
    render(<PanelActions title="Özet" text="" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the card that says which page this is about', () => {
  it('shows the icon the engine has, the domain and the title', async () => {
    b.paneFavicon.mockResolvedValue('data:image/png;base64,AAAA');
    render(<ContextCard url="https://www.haber.example/yazi?x=1" title="Bir yazı" tabId="t1" />);
    expect(screen.getByText('haber.example')).toBeInTheDocument();
    expect(screen.getByText('Bir yazı')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('favicon')).toHaveAttribute('src', 'data:image/png;base64,AAAA'));
    expect(b.paneFavicon).toHaveBeenCalledWith('t1');
  });

  it('keeps a globe when there is no icon', async () => {
    b.paneFavicon.mockResolvedValue(null);
    render(<ContextCard url="https://a.example/" tabId="t1" />);
    await waitFor(() => expect(b.paneFavicon).toHaveBeenCalled());
    expect(screen.queryByTestId('favicon')).toBeNull();
  });
});

describe('the foot of a result panel', () => {
  it('counts words and the time they take to read', () => {
    expect(wordsIn('  bir   iki\nüç ')).toBe(3);
    const { rerender } = render(<PanelFooter words={900} engine="Cihaz içi özet" />);
    expect(screen.getByText('900 kelime')).toBeInTheDocument();
    expect(screen.getByText('5 dk okuma')).toBeInTheDocument();
    expect(screen.getByText('Cihaz içi özet')).toBeInTheDocument();
    rerender(<PanelFooter words={12} engine="Kalkan" />);
    expect(screen.getByText('1 dk okuma')).toBeInTheDocument();
    rerender(<PanelFooter words={0} engine="Yerel ağ" />);
    expect(screen.queryByText(/kelime/)).toBeNull();
    expect(screen.getByText('Yerel ağ')).toBeInTheDocument();
  });

  it('announces loading under the placeholder lines', () => {
    render(<Skeleton label="Okunuyor…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Okunuyor…');
  });
});
