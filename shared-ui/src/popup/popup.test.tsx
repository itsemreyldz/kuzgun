import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { bridge } from '../lib/bridge';
import { resetBridgeMock } from '../test/bridgeMock';
import type { MenuPayload } from '../lib/popupTypes';
import PopupApp from './PopupApp';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

const menu: MenuPayload = {
  label: 'Diğer araçlar',
  items: [
    { id: '0', label: 'Geçmiş', hint: 'Ctrl+H' },
    { id: '1', label: 'Gece modu', checked: true, separated: true },
    { id: '2', label: 'Çalışma alanları', items: [{ id: '2.0', label: 'Kişisel' }] },
  ],
};

describe('the popup window', () => {
  beforeEach(() => {
    resetBridgeMock();
    b.popupContext.mockResolvedValue({ kind: 'menu', payload: menu, lang: 'tr', theme: null });
  });

  it('draws the kind it was opened for, from the payload it was given', async () => {
    render(<PopupApp />);
    expect(await screen.findByRole('menu', { name: 'Diğer araçlar' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Geçmiş/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: /Gece modu/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('tells the main window what was chosen', async () => {
    render(<PopupApp />);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Geçmiş/ }));
    expect(b.popupAction).toHaveBeenCalledWith({ do: 'menu', id: '0' });
  });

  it('opens a second level inside itself and reports the nested choice', async () => {
    render(<PopupApp />);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Çalışma alanları/ }));
    expect(b.popupAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Kişisel' }));
    expect(b.popupAction).toHaveBeenCalledWith({ do: 'menu', id: '2.0' });
  });

  it('closes on Escape without choosing anything', async () => {
    render(<PopupApp />);
    await screen.findByRole('menu');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(b.popupClose).toHaveBeenCalled());
    expect(b.popupAction).not.toHaveBeenCalled();
  });

  it('asks the shell to fit the window to what it drew', async () => {
    const was = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 117.4, width: 300, height: 117.4, toJSON: () => ({}) });
    try {
      render(<PopupApp />);
      await screen.findByRole('menu');
      await waitFor(() => expect(b.popupFit).toHaveBeenCalledWith(118));
    } finally {
      HTMLElement.prototype.getBoundingClientRect = was;
    }
  });

  it('reports a slider moving without closing', async () => {
    b.popupContext.mockResolvedValue({ kind: 'menu', payload: { ...menu, slider: { label: 'Ses', value: 40, max: 100, step: 5 } }, lang: 'tr', theme: null });
    render(<PopupApp />);
    const slider = await screen.findByRole('slider', { name: 'Ses' });
    fireEvent.change(slider, { target: { value: '65' } });
    expect(b.popupNotify).toHaveBeenCalledWith({ do: 'slider', value: 65 });
    expect(b.popupAction).not.toHaveBeenCalled();
    expect(screen.getByText('%65')).toBeInTheDocument();
  });

  describe('the command palette', () => {
    const rows = [
      { id: 'tab:1', group: 'Açık sekmeler', title: 'Haberler', detail: 'haber.test' },
      { id: 'cmd:Yeni sekme', group: 'Komutlar', title: 'Yeni sekme', keys: 'Ctrl T' },
      { id: 'bm:1', group: 'Yer imleri', title: 'Harita', detail: 'harita.test' },
    ];
    beforeEach(() => {
      b.popupContext.mockResolvedValue({ kind: 'palette', payload: { rows }, lang: 'tr', theme: null });
    });

    it('lists open tabs and commands until something is typed', async () => {
      render(<PopupApp />);
      expect(await screen.findByRole('option', { name: /Haberler/ })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: /Yeni sekme/ })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /Harita/ })).toBeNull();
    });

    it('searches every source and chooses with Enter', async () => {
      render(<PopupApp />);
      const box = await screen.findByRole('combobox');
      fireEvent.change(box, { target: { value: 'harita' } });
      expect(screen.getAllByRole('option')).toHaveLength(1);
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(b.popupAction).toHaveBeenCalledWith({ do: 'palette', id: 'bm:1' });
    });

    it('moves with the arrow keys and chooses by click', async () => {
      render(<PopupApp />);
      const box = await screen.findByRole('combobox');
      fireEvent.keyDown(box, { key: 'ArrowDown' });
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(b.popupAction).toHaveBeenCalledWith({ do: 'palette', id: 'cmd:Yeni sekme' });
      b.popupAction.mockClear();
      fireEvent.click(screen.getByRole('option', { name: /Haberler/ }));
      expect(b.popupAction).toHaveBeenCalledWith({ do: 'palette', id: 'tab:1' });
    });

    it('says so when nothing matches', async () => {
      render(<PopupApp />);
      fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'zzzz' } });
      expect(screen.getByText('Eşleşen sonuç yok.')).toBeInTheDocument();
    });
  });

  it('draws nothing when it was opened with nothing to show', async () => {
    b.popupContext.mockResolvedValue({ kind: null, payload: null, lang: 'tr', theme: null });
    render(<PopupApp />);
    await waitFor(() => expect(b.popupContext).toHaveBeenCalled());
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
