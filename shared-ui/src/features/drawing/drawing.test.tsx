import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { resetBridgeMock } from '../../test/bridgeMock';
import { resetUIForTests, useUI } from '../../store';
import { DrawingSetting } from './DrawingSetting';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const select = () => screen.findByRole('combobox', { name: /Sayfa çizimi/ });

describe('page drawing', () => {
  beforeEach(() => {
    resetBridgeMock();
    resetUIForTests();
  });

  it('starts with the compatible way and says what each choice costs', async () => {
    render(<DrawingSetting />);
    expect(await select()).toHaveValue('compatible');
    expect(screen.queryByText(/Şu an:/), 'the choice already says it').toBeNull();
    expect(screen.queryByRole('button', { name: 'Şimdi yeniden başlat' })).toBeNull();
    b.drawingChoose.mockResolvedValue({ choice: 'optimized', optimized: false, next: true, assisted: false, pen: false });
    await userEvent.selectOptions(await select(), 'optimized');
    expect(b.drawingChoose).toHaveBeenCalledWith('optimized');
    // Nothing has changed yet, and the row does not pretend it has.
    expect(await screen.findByText(/Ekran okuyucu ve sesle denetim/)).toBeVisible();
    expect(screen.getByText(/Kalemle yazı kutusunun içine/)).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Şu an: Uyumluluk')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Şimdi yeniden başlat' }));
    expect(b.appRelaunch).toHaveBeenCalled();
  });

  it('automatic says when a tool holds it back, and looks again when the window comes forward', async () => {
    b.drawingState.mockResolvedValue({ choice: 'auto', optimized: true, next: true, assisted: false, pen: false });
    render(<DrawingSetting />);
    await select();
    expect(screen.queryByRole('status')).toBeNull();
    b.drawingState.mockResolvedValue({ choice: 'auto', optimized: true, next: false, assisted: true, pen: false });
    b.onAppFocus.mock.lastCall![0]();
    expect(await screen.findByText(/yardımcı araç çalışıyor/)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Yeniden başlatınca geçerli olur');
  });

  it('says that a pen keeps the compatible way', async () => {
    b.drawingState.mockResolvedValue({ choice: 'auto', optimized: false, next: false, assisted: false, pen: true });
    render(<DrawingSetting />);
    await select();
    expect(screen.getByText(/· kalem var$/)).toBeVisible();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('a choice that could not be kept is not shown as made', async () => {
    render(<DrawingSetting />);
    await select();
    b.drawingChoose.mockRejectedValue({ code: 'io', message: '' });
    await userEvent.selectOptions(await select(), 'auto');
    await waitFor(() => expect(useUI.getState().toast).toBe('Ayar kaydedilemedi.'));
    expect(await select()).toHaveValue('compatible');
  });
});
