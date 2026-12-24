import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WallpaperPicker } from '../features/home/WallpaperPicker';
import { resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { bridge } from './bridge';
import { forgetOwnPicture, TONE_H, TONE_W, toneOf } from './ownPicture';
import * as own from './ownPicture';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const filled = (at: (x: number, y: number) => [number, number, number]) =>
  new Uint8ClampedArray(Array.from({ length: TONE_W * TONE_H }, (_, i) => [...at(i % TONE_W, Math.floor(i / TONE_W)), 255]).flat());

describe('the tone of the user’s picture', () => {
  it('finds no hue in a grey one', () => expect(toneOf(filled(() => [128, 128, 128])).hue).toBeNull());
  it('names the strongest colour', () => {
    const { hue } = toneOf(filled((x) => (x < 14 ? [20, 60, 200] : [200, 190, 180])));
    expect(hue).toBeGreaterThan(240);
    expect(hue).toBeLessThan(290);
  });
  it('measures only the part behind the logo', () => {
    const { light } = toneOf(filled((x, y) => (x >= 8 && x < 12 && y >= 2 && y < 5 ? [255, 255, 255] : [0, 0, 0])));
    expect(light).toBe(100);
  });
});

describe('choosing it', () => {
  const b = vi.mocked(bridge);
  const theme = makeVault().data.theme;
  beforeEach(() => {
    vi.restoreAllMocks();
    resetBridgeMock();
    resetUIForTests();
    forgetOwnPicture();
    URL.createObjectURL = vi.fn(() => 'blob:own');
    URL.revokeObjectURL = vi.fn();
    act(() => useUI.setState({ phase: 'unlocked', vault: makeVault() }));
    b.wallpaperRead.mockResolvedValue(new ArrayBuffer(3));
    b.updateTheme.mockImplementation(async (next: typeof theme) => makeVault({ ...useUI.getState().vault!.data, theme: next }));
  });

  it('stores what was redrawn, wears it and remembers its tone', async () => {
    vi.spyOn(own, 'preparePicture').mockResolvedValue({ data: 'AAAA', hue: 195, light: 12 });
    b.wallpaperSet.mockResolvedValue(makeVault({ own_wallpaper: { id: 'p1' } }));
    render(<WallpaperPicker />);
    await userEvent.upload(screen.getByLabelText('Kendi resmini seç', { selector: 'input' }), new File(['x'], 'a.png', { type: 'image/png' }));
    await waitFor(() => expect(useUI.getState().vault?.data.theme.wallpaper).toMatchObject({ id: 'own', hue: 195, light: 12 }));
    expect(b.wallpaperSet).toHaveBeenCalledWith('AAAA');
    expect(screen.getByRole('radio', { name: 'Benim resmim' })).toBeChecked();
    // Another picture and back: the tone is still known.
    await userEvent.click(screen.getByRole('radio', { name: 'Dağ' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Benim resmim' }));
    expect(useUI.getState().vault?.data.theme.wallpaper).toMatchObject({ id: 'own', hue: 195, light: 12 });
  });

  it('says so when a file is no picture, and stores nothing', async () => {
    vi.spyOn(own, 'preparePicture').mockRejectedValue(new Error('bad'));
    render(<WallpaperPicker />);
    await userEvent.upload(screen.getByLabelText('Kendi resmini seç', { selector: 'input' }), new File(['x'], 'a.png', { type: 'image/png' }));
    await waitFor(() => expect(useUI.getState().toast).toMatch(/açılamadı/));
    expect(b.wallpaperSet).not.toHaveBeenCalled();
  });

  it('removes it, and forgets the decrypted copy when the vault is locked', async () => {
    act(() => useUI.setState({ vault: makeVault({ own_wallpaper: { id: 'p1' }, theme: { ...theme, wallpaper: { ...theme.wallpaper, id: 'own' } } }) }));
    b.wallpaperRemove.mockResolvedValue(makeVault());
    render(<WallpaperPicker />);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    forgetOwnPicture();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:own'));
    await userEvent.click(screen.getByRole('button', { name: 'Resmi kaldır' }));
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Benim resmim' })).toBeNull());
  });
});
