import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../../lib/bridge';
import { useUI } from '../../../store';
import { makeVault } from '../../../test/vaultFixture';
import { useScene } from '../scene';
import type { World } from '../world';
import { TARGET, targetAt } from './draw';
import { yardLayer } from './layer';
import { draw, downAt, easyStep, EMPTY, fromStored, handful, place, placeNearest, refill, remove, roll, scaleAt, seat, smooth, toggle, toStored, wear, wipe, type Yard } from './model';
import { loadYard, useYard } from './state';
import Workshop from './Workshop';

vi.mock('../../../lib/bridge', async () => (await import('../../../test/bridgeMock')).bridgeModule);

const WIDE = 1.7;
const total = (y: Yard) => y.depth.reduce((a, b) => a + b, 0);
/** Back and forth over fresh snow. */
const rolled = (yard: Yard, id: number, y = 0.5) => [0.1, 0.9, 0.2].reduce((now, x, i) => roll(now, id, x, y + i * 0.15, WIDE), yard);
const two = (): Yard => ({ ...EMPTY, next: 3, balls: [{ id: 1, x: 0.4, y: 0.5, r: 0.08 }, { id: 2, x: 0.7, y: 0.5, r: 0.05 }] });
const over = (yard: Yard, id: number) => seat(yard, id, 0.4, downAt(0.5) - 0.17 * scaleAt(0.5), WIDE);

describe('snow to build with', () => {
  it('a rolled ball grows by what it takes up, and leaves a furrow and less snow', () => {
    const begun = handful(EMPTY);
    const after = rolled(begun, 1);
    expect(after.balls[0]!.r).toBeGreaterThan(begun.balls[0]!.r * 1.3);
    expect(total(after)).toBeLessThan(total(begun));
    // One furrow, in pieces that get wider with the ball.
    expect(after.tracks.map((t) => t.r)).toEqual([...after.tracks.map((t) => t.r)].sort((a, b) => a - b));
    // The same way again: the snow there is gone, so it hardly grows.
    const fresh = roll(handful(EMPTY), 1, 0.9, 0.62, WIDE).balls[0]!.r;
    const bare = roll({ ...handful(EMPTY), depth: EMPTY.depth.map(() => 0) }, 1, 0.9, 0.62, WIDE).balls[0]!.r;
    expect(bare).toBeLessThan(fresh);
    expect(total(refill(after, 0.1))).toBeGreaterThan(total(after));
  });

  it('a ball shows its seat above a larger one, is pressed as it settles, and rolls off when it is too heavy', () => {
    const at = over(two(), 2)!;
    expect(at).toMatchObject({ on: 1, heavy: false });
    const built = place(two(), 2, at);
    expect(built.balls).toHaveLength(0);
    expect(built.statues[0]!.balls[1]).toBeLessThan(0.05);
    const heavy = { ...two(), balls: two().balls.map((b) => (b.id === 2 ? { ...b, r: 0.1 } : b)) };
    const off = place(heavy, 2, over(heavy, 2)!);
    expect(off.statues).toHaveLength(0);
    expect(Math.abs(off.balls[1]!.x - 0.4)).toBeGreaterThan(0.1);
    // Beside it on the ground is no seat.
    expect(seat(two(), 2, 0.4, downAt(0.5), WIDE)).toBeNull();
  });

  it('without dragging: to the nearest that bears it, or in three easy steps', () => {
    expect(placeNearest(two(), 2).statues).toHaveLength(1);
    expect(placeNearest(two(), 1).statues).toHaveLength(0);
    const man = easyStep(easyStep(easyStep(EMPTY)));
    expect(man.statues[0]!.balls).toHaveLength(3);
    expect([...man.statues[0]!.balls].sort((a, b) => b - a)).toEqual(man.statues[0]!.balls);
  });

  it('has its limits: four balls, three statues, forty-eight tracks', () => {
    let yard: Yard = EMPTY;
    for (let i = 0; i < 9; i++) yard = handful(yard);
    expect(yard.balls).toHaveLength(4);
    expect(new Set(yard.balls.map((b) => b.x)).size).toBe(4);
    for (let i = 0; i < 40; i++) yard = easyStep(yard);
    expect(yard.statues.length).toBeLessThanOrEqual(3);
    for (let i = 0; i < 90; i++) yard = draw(yard, i % 2 ? 'thin' : 'wide', { x: 0, y: i / 90 }, { x: 1, y: i / 90 });
    expect(yard.tracks).toHaveLength(48);
  });

  it('extras are put on and taken off, and clearing the snow is not removing the statue', () => {
    let yard = place(two(), 2, over(two(), 2)!);
    yard = toggle(toggle(yard, 1, 'nose'), 1, 'hat');
    yard = wear(yard, 1, 'shore');
    expect(yard.statues[0]).toMatchObject({ extras: ['nose', 'hat', 'scarf'], scarf: 'shore' });
    expect(toggle(yard, 1, 'nose').statues[0]!.extras).toEqual(['hat', 'scarf']);
    const drawn = draw(yard, 'thin', { x: 0.1, y: 0.5 }, { x: 0.2, y: 0.5 });
    expect(smooth(drawn)).toMatchObject({ tracks: [], statues: yard.statues });
    expect(remove(drawn, 1)).toMatchObject({ statues: [], tracks: drawn.tracks });
  });

  it('the eraser parts a line where it crosses it', () => {
    let yard = EMPTY;
    for (let i = 0; i < 20; i++) yard = draw(yard, 'thin', { x: i / 20, y: 0.5 }, { x: (i + 1) / 20, y: 0.5 });
    expect(yard.tracks).toHaveLength(1);
    expect(wipe(yard, 0.5, 0.5, WIDE).tracks).toHaveLength(2);
    expect(wipe(yard, 0.5, 0.05, WIDE)).toBe(yard);
  });

  it('what is kept comes back, and anything odd in it is left out', () => {
    const yard = wear(place(two(), 2, over(two(), 2)!), 1, 'dawn');
    const back = fromStored(toStored(yard));
    expect(back.statues[0]).toMatchObject({ x: 0.4, scarf: 'dawn', extras: ['scarf'] });
    const bad = { v: 1, statues: [{ x: 5000, y: 0, balls: [80, 60], extras: [], scarf: 'iris' }, { x: 1, y: 1, balls: [80, 60], extras: ['<b>'], scarf: 'url(x)' }] } as never;
    expect(fromStored(bad).statues).toEqual([expect.objectContaining({ extras: [], scarf: 'iris' })]);
    expect(fromStored(null)).toEqual(EMPTY);
  });
});

describe('the layer in the snow', () => {
  const world = (): World => ({ w: 1200, h: 700, dark: true, density: 0.6, speed: 1, wind: 0, pile: 0.5, melt: 0.3, grain: 0.5, quality: 1, touch: true, play: false, ledges: [], pointer: { x: 0, y: 0, vx: 0, vy: 0, inside: false }, random: () => 0.4 });
  afterEach(() => useYard.setState({ yard: EMPTY, thrown: null, touched: null }));

  it('a snowball breaks on a drawn target and on nothing else, and its crumbs are few', () => {
    const w = world();
    const layer = yardLayer(w, () => {});
    useYard.getState().set({ thrown: { x: 0.33, down: 0.3, nth: 1 } });
    for (let i = 0; i < 60; i++) layer.step(1 / 60);
    expect(layer.standing()).toEqual([true, true, true]);
    const at = targetAt(1, w);
    useYard.getState().set({ thrown: { x: at.x / w.w, down: (at.y + TARGET * 100) / w.h, nth: 2 } });
    for (let i = 0; i < 40; i++) layer.step(1 / 60);
    expect(layer.standing()).toEqual([true, false, true]);
    expect(layer.crumbs()).toBeGreaterThan(5);
    for (let i = 0; i < 60; i++) useYard.getState().set({ touched: { id: 9, nth: i } });
    expect(layer.crumbs()).toBeLessThanOrEqual(60);
    for (let i = 0; i < 300; i++) layer.step(1 / 60);
    expect(layer.standing()).toEqual([true, true, true]);
    expect(layer.crumbs()).toBe(0);
    layer.end();
  });
});

describe('the workshop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.setState({ phase: 'unlocked', ghost: false, vault: makeVault() });
    useYard.setState({ yard: EMPTY, back: [], ahead: [], chosen: null, loaded: false, tool: 'roll' });
    useScene.setState({ building: true });
  });
  afterEach(() => useUI.setState({ phase: 'unlocked', ghost: false }));
  const click = (name: string | RegExp, role = 'button') => fireEvent.click(screen.getByRole(role, { name }));

  it('is built with the keyboard and buttons alone, and every step can be taken back', () => {
    render(<Workshop />);
    click('Bir avuç kar ekle');
    const field = screen.getByTestId('snow-field');
    for (let i = 0; i < 12; i++) fireEvent.keyDown(field, { key: 'ArrowRight' });
    const [first] = useYard.getState().yard.balls;
    expect(first!.x).toBeGreaterThan(0.8);
    click('Bir avuç kar ekle');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(useYard.getState().yard.statues).toHaveLength(1);
    click('Havuç burun', 'checkbox');
    click('Atkı', 'checkbox');
    click('Atkı rengi: Şafak');
    expect(useYard.getState().yard.statues[0]).toMatchObject({ extras: ['nose', 'scarf'], scarf: 'dawn' });
    click('Heykeli sil');
    expect(useYard.getState().yard.statues).toHaveLength(0);
    click('Geri al');
    expect(useYard.getState().yard.statues[0]).toMatchObject({ scarf: 'dawn' });
    click('Yinele');
    expect(useYard.getState().yard.statues).toHaveLength(0);
  });

  it('Escape leaves at once, and only the switch writes anything', async () => {
    const save = vi.mocked(bridge.updateSettings).mockImplementation(async (settings) => ({ ...makeVault(), data: { ...makeVault().data, settings } }));
    const first = render(<Workshop />);
    click('Kolay kur');
    click('Kolay kur');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useScene.getState().building).toBe(false);
    first.unmount();
    expect(save).not.toHaveBeenCalled();
    const second = render(<Workshop />);
    click('Düzenimi sakla', 'switch');
    second.unmount();
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]![0].snow_yard).toMatchObject({ v: 1, statues: [{ balls: [expect.any(Number), expect.any(Number)] }] });
  });

  it('a locked vault, the panic screen and a guest leave nothing behind', () => {
    const view = render(<Workshop />);
    click('Kolay kur');
    click('Kolay kur');
    click('Düzenimi sakla', 'switch');
    useUI.setState({ phase: 'locked' });
    expect(useYard.getState().yard).toEqual(EMPTY);
    expect(useScene.getState().building).toBe(false);
    view.unmount();
    expect(bridge.updateSettings).not.toHaveBeenCalled();
    useUI.setState({ phase: 'unlocked', info: { ...useUI.getState().info!, guest: true } });
    loadYard();
    render(<Workshop />);
    expect(screen.queryByRole('switch', { name: 'Düzenimi sakla' })).toBeNull();
  });
});
