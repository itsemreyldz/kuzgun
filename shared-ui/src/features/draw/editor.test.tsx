import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShotEditor from '../../components/ShotEditor';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import DrawStudio from './DrawStudio';
import * as exporting from './exporting';
import * as files from './files';
import { keepDrawing, keptDrawing } from './kept';
import { picturedDoc } from './model';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
vi.mock('./exporting', async (original) => ({ ...(await original<typeof exporting>()), save: vi.fn() }));

const b = vi.mocked(bridge);
const shapes = () => keptDrawing()!.history.now.shapes;
const stage = () => screen.getByRole('application', { name: 'Çizim alanı' });
/** The empty sheet is 1280×720 in a room of 800×600: scale 0.5875, from 24,88.5. */
const to = (x: number, y: number) => ({ clientX: 24 + x * 0.5875, clientY: 88.5 + y * 0.5875, button: 0, pointerId: 1 });
const drag = (from: [number, number], ...path: [number, number][]) => {
  fireEvent.pointerDown(stage(), to(...from));
  for (const p of path) fireEvent.pointerMove(stage(), to(...p));
  fireEvent.pointerUp(stage(), to(...path.at(-1)!));
};
const begin = async () => {
  const user = userEvent.setup();
  render(<DrawStudio />);
  await user.click(screen.getByRole('button', { name: /Geniş/ }));
  return user;
};

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  keepDrawing(null);
  vi.mocked(exporting.save).mockReset();
});

describe('drawing editor', () => {
  it('draws, chooses, moves, undoes and does again', async () => {
    const user = await begin();
    await user.click(screen.getByRole('button', { name: 'Dikdörtgen' }));
    drag([100, 100], [200, 150], [300, 200]);
    expect(shapes()[0]).toMatchObject({ kind: 'rect', x: expect.closeTo(100), w: expect.closeTo(200), h: expect.closeTo(100) });
    // Back to choosing, with the new shape chosen; pulling its edge moves it.
    drag([100, 150], [160, 150], [170, 157]);
    expect(shapes()[0]!.x).toBeCloseTo(170, 0);
    await user.click(screen.getByRole('button', { name: 'Geri al' }));
    expect(shapes()[0]!.x).toBeCloseTo(100);
    stage().focus();
    await user.keyboard('{Control>}y{/Control}');
    expect(shapes()[0]!.x).toBeCloseTo(170, 0);
    await user.keyboard('{Delete}');
    expect(shapes()).toHaveLength(0);
  });

  it('is usable with the keyboard alone', async () => {
    const user = await begin();
    stage().focus();
    await user.keyboard('r{Enter}{ArrowRight}{Shift>}{ArrowDown}{/Shift}');
    const [r] = shapes();
    expect(r!.x + r!.w / 2).toBeCloseTo(641);
    expect(r!.y + r!.h / 2).toBeCloseTo(370);
    await user.keyboard('{Control>}d{/Control}{Control>}a{/Control}{Control>}g{/Control}');
    expect(new Set(shapes().map((s) => s.group)).size).toBe(1);
    expect(useUI.getState().toast).toBeNull();
    await user.keyboard('{Escape}t{Enter}');
    await user.type(await screen.findByRole('textbox', { name: 'Yazı' }), 'Merhaba');
    await user.keyboard('{Escape}');
    expect(shapes().at(-1)).toMatchObject({ kind: 'text', text: 'Merhaba' });
    // Typing is one step.
    await user.keyboard('{Control>}z{/Control}');
    expect(shapes().at(-1)).toMatchObject({ kind: 'text', text: '' });
  });

  it('joins two shapes, erases with the line, and gives up a drag with Escape', async () => {
    const user = await begin();
    for (const x of [100, 600]) {
      await user.click(within(screen.getByRole('toolbar', { name: 'Çizim araçları' })).getByRole('button', { name: 'Yapışkan not' }));
      drag([x, 100], [x + 200, 250]);
      fireEvent.blur(screen.getByRole('textbox', { name: 'Yazı' }));
    }
    await user.click(screen.getByRole('button', { name: 'Bağlantı çizgisi' }));
    drag([200, 180], [500, 180], [700, 180]);
    expect(shapes()[2]).toMatchObject({ kind: 'link', from: shapes()[0]!.id, to: shapes()[1]!.id });
    await user.click(screen.getByRole('button', { name: 'Silgi' }));
    drag([200, 180], [200, 181]);
    expect(shapes().map((s) => s.kind)).toEqual(['sticky']);
    await user.click(screen.getByRole('button', { name: 'Elips' }));
    fireEvent.pointerDown(stage(), to(10, 10));
    fireEvent.pointerMove(stage(), to(90, 90));
    fireEvent.keyDown(stage(), { key: 'Escape' });
    fireEvent.pointerUp(stage(), to(90, 90));
    expect(shapes()).toHaveLength(1);
  });

  it('sets a polygon point by point and closes it at its first', async () => {
    const user = await begin();
    await user.click(screen.getByRole('button', { name: 'Çokgen' }));
    for (const p of [[100, 100], [300, 100], [200, 300], [101, 101]] as [number, number][]) {
      fireEvent.pointerDown(stage(), to(...p));
      fireEvent.pointerUp(stage(), to(...p));
    }
    expect(shapes()[0]!.pts).toHaveLength(3);
  });

  it('says that a blur hides nothing, and never lets a redaction be hidden', async () => {
    const user = await begin();
    await user.click(screen.getByRole('button', { name: 'Bulanıklaştır' }));
    expect(screen.getByText(/bilgi gizlemez/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Karart' }));
    drag([10, 10], [90, 90]);
    const layers = screen.getByRole('region', { name: 'Katmanlar' });
    expect(within(layers).getByRole('button', { name: 'Gizle: Karart' })).toBeDisabled();
    expect(within(layers).getByRole('button', { name: 'Kilitle: Karart' })).toBeEnabled();
  });

  it('keeps an unsaved drawing when its page is left, and forgets it with a lock', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<DrawStudio />);
    await user.click(screen.getByRole('button', { name: /Kare/ }));
    stage().focus();
    await user.keyboard('o{Enter}');
    unmount();
    const again = render(<DrawStudio />);
    expect(within(screen.getByRole('region', { name: 'Katmanlar' })).getByText('Elips')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kapat' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Çizime dön' }));
    expect(stage()).toBeInTheDocument();
    again.unmount();
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    b.vaultLock.mockResolvedValue(undefined);
    await act(() => useUI.getState().lock());
    expect(keptDrawing()).toBeNull();
  });
});

describe('a screenshot', () => {
  const open = async (region = false) => {
    vi.spyOn(files, 'docOfPng').mockResolvedValue(picturedDoc('data:image/png;base64,AAAA', 1280, 720));
    vi.spyOn(files, 'pictureOf').mockResolvedValue(new Image());
    useUI.setState({ tool: { kind: 'shot', image: 'AAAA', name: 'Sayfa', region } });
    render(<ShotEditor image="AAAA" name="Sayfa" region={region} />);
    await screen.findByRole('application');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kaydet' })).toBeEnabled());
    return userEvent.setup();
  };

  it('begins with the part to keep when a region was asked for', async () => {
    await open(true);
    expect(screen.getByRole('button', { name: 'Kırp' })).toHaveAttribute('aria-pressed', 'true');
    drag([100, 100], [500, 400]);
    await waitFor(() => expect(screen.getByTestId('shot-canvas')).toHaveAttribute('data-page', '400x300'));
  });

  it('asks before unsaved marks are lost, and closes once they are saved', async () => {
    const user = await open();
    await user.keyboard('{Escape}');
    expect(useUI.getState().tool).toBeNull();
    useUI.setState({ tool: { kind: 'shot', image: 'AAAA', name: 'Sayfa' } });
    await user.click(screen.getByRole('button', { name: 'Ok' }));
    drag([100, 100], [300, 300]);
    await user.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(useUI.getState().tool).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Çizime dön' }));
    vi.mocked(exporting.save).mockResolvedValue('C:/r.png');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(useUI.getState().toast).toBe('Kaydedildi: C:/r.png'));
    expect(useUI.getState().tool).toBeNull();
  });
});
