import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartPage } from '../../components/StartPage';
import { ATMOSPHERES, NO_ATMOSPHERE } from '../../lib/atmosphere';
import { bridge } from '../../lib/bridge';
import { usePopupSession } from '../../lib/usePopupSession';
import { useUI } from '../../store';
import { makeVault } from '../../test/vaultFixture';
import { AtmospherePicker } from './AtmospherePicker';
import { forgetScene, keepScene, keptScene, useScene } from './scene';
import { EFFECTS, LOWEST, Show } from './show';
import { rain } from './rain';
import { snow } from './snow';
import { fireflies, stars } from './lights';
import { fog, lightAt, toneAt } from './veils';
import { ocean, SHORE } from './ocean';
import { autumn, sakura } from './drift';
import type { World } from './world';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

/** The same dice every time. */
const dice = (seed = 7) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const world = (over: Partial<World> = {}): World => ({ w: 1200, h: 700, dark: true, density: 0.6, speed: 1, wind: 0, pile: 0.5, melt: 0.35, grain: 0.5, quality: 1, touch: true, play: true, ledges: [{ key: 'shelf', x: 300, y: 300, w: 600, cap: 11 }], pointer: { x: 0, y: 0, vx: 0, vy: 0, inside: false }, random: dice(), ...over });
const run = (effect: { step: (dt: number) => void }, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) effect.step(1 / 30);
};
const point = (w: World, x: number, y: number, vx = 0, vy = 0) => Object.assign(w.pointer, { x, y, vx, vy, inside: true });
const sum = (heap: { snow: Float32Array }) => heap.snow.reduce((a, b) => a + b, 0);

describe('environments', () => {
  it('each keep to their budget for ten minutes, on a small and a large page', () => {
    for (const { id } of ATMOSPHERES) {
      const water = id === 'ocean' || id === 'cove';
      for (const size of [{ w: 900, h: 550 }, { w: 3840, h: 2100 }]) {
        const w = world({ ...size, density: 1, ledges: [] });
        const effect = EFFECTS[id](w);
        point(w, 400, size.h * 0.8, 500, 100);
        let most = 0;
        for (let i = 0; i < (water ? 300 : 6000); i++) {
          effect.step(0.1);
          most = Math.max(most, effect.count());
        }
        expect(most, id).toBeLessThanOrEqual(water ? 168 * 58 : 420);
      }
    }
  });

  it('snow lies unevenly and never higher than its edge allows, melts and can be swept', () => {
    const w = world();
    const s = snow(w);
    run(s, 240);
    const shelf = s.heaps()[0]!;
    expect(sum(shelf)).toBeGreaterThan(50);
    expect(Math.max(...shelf.snow)).toBeLessThanOrEqual(11 * 1.2);
    expect(new Set(Array.from(shelf.snow, (v) => v.toFixed(1))).size).toBeGreaterThan(8);
    s.clear!();
    expect(s.heaps().every((h) => sum(h) === 0)).toBe(true);
  });

  it('the pointer parts the snow, carries a little of it and drops it when it hurries', () => {
    const w = world();
    const s = snow(w);
    run(s, 240);
    const before = sum(s.heaps()[0]!);
    for (let x = 500; x < 560; x += 4) {
      point(w, x, 295, 120, 0);
      s.step(1 / 30);
    }
    expect(sum(s.heaps()[0]!)).toBeLessThan(before);
    expect(s.held()).toBeGreaterThan(0);
    point(w, 700, 200, 1500, -300);
    s.step(1 / 30);
    expect(s.held()).toBe(0);
  });

  it('a snowball is thrown only where the game is on, and breaks where it lands', () => {
    for (const play of [true, false]) {
      const w = world({ play, density: 0 });
      const s = snow(w);
      point(w, 600, 100);
      s.press!(600, 100);
      s.step(0.1);
      s.release!();
      const calmly = s.count();
      let most = 0;
      for (let i = 0; i < 60; i++) {
        s.step(1 / 60);
        most = Math.max(most, s.count());
      }
      expect(most > calmly + 5).toBe(play);
    }
  });

  it('snow goes over the end of a ledge, stays through a pause and a new size, and falls when its ledge is gone', () => {
    const w = world({ pile: 1, melt: 0, density: 1 });
    const s = snow(w);
    run(s, 200);
    const lay = sum(s.heaps()[0]!);
    const flakes = s.count();
    let most = 0;
    for (let i = 0; i < 300; i++) {
      s.step(1 / 30);
      most = Math.max(most, s.count());
    }
    expect(most).toBeGreaterThan(flakes);
    // The window was made wider: the same snow, spread over the same shelf.
    w.ledges = [{ key: 'shelf', x: 340, y: 300, w: 800, cap: 11 }];
    s.resize!();
    const mean = (h: { snow: Float32Array }) => sum(h) / h.snow.length;
    expect(mean(s.heaps()[0]!)).toBeCloseTo(lay / 150, 0);
    // Out of sight and back again: another scene takes it up where it was.
    const again = snow(world({ pile: 1, ledges: w.ledges }));
    again.take!(s.keep!());
    expect(sum(again.heaps()[0]!)).toBeCloseTo(sum(s.heaps()[0]!), 1);
    const before = s.count();
    w.ledges = [];
    s.resize!();
    expect(s.heaps()).toHaveLength(1);
    expect(s.count()).toBeGreaterThan(before);
  });

  it('melts by its dial, and every dial can be turned while it lies there', () => {
    const left = [0, 1].map((melt) => {
      const w = world({ density: 1, melt: 0, pile: 1 });
      const s = snow(w);
      run(s, 150);
      Object.assign(w, { melt, density: 0, pile: 0.9 });
      s.dialled!();
      const lying = sum(s.heaps()[0]!);
      expect(lying).toBeGreaterThan(20);
      run(s, 60);
      return sum(s.heaps()[0]!) / lying;
    });
    expect(left[1]).toBeLessThan(left[0]! * 0.8);
  });

  it('a shaken globe throws snow up once and then snows as before', () => {
    const w = world();
    const s = snow(w);
    run(s, 120);
    const lying = sum(s.heaps()[0]!);
    s.shake!();
    expect(sum(s.heaps()[0]!)).toBeLessThan(lying * 0.7);
    const calmly = s.count();
    run(s, 6);
    expect(s.count()).toBeLessThanOrEqual(calmly);
  });

  it('the small discoveries answer only where the game is on', () => {
    for (const play of [true, false]) {
      const w = world({ play, touch: false });
      const leaves = autumn(w);
      const near = leaves.leaves()[0]!;
      Object.assign(near, { x: 700, y: 300, vx: 0, vy: 0 });
      leaves.press!(600, 300);
      leaves.step(0.05);
      expect(Math.abs(near.vy) > 20).toBe(play);
      const petals = sakura(w);
      const petal = petals.leaves()[0]!;
      Object.assign(petal, { x: 600, y: 320, vx: 0, vy: 0 });
      petals.press!(600, 300);
      petals.step(0.05);
      expect(petal.vy < -20).toBe(play);
      const sea = ocean(world({ play, touch: false, density: 0, speed: 0 }));
      sea.press!(500, 640);
      const one = sea.energy();
      run(sea, 0.5);
      expect(one > 0).toBe(play);
      const night = stars(w);
      for (let x = 100; x < 1100; x += 60) night.press!(x, 150);
      expect(night.figure() > 1).toBe(play);
      expect(night.figure()).toBeLessThanOrEqual(9);
      run(night, 15);
      expect(night.figure()).toBe(0);
      const glass = rain(w);
      for (let x = 100; x < 500; x += 20) {
        point(w, x, 300, 300, 0);
        glass.step(1 / 30);
      }
      expect(glass.opened() > 5).toBe(play);
      w.pointer.inside = false;
      run(glass, 8);
      expect(glass.opened()).toBe(0);
    }
  });

  it('drops grow together, run down, and are wiped by the pointer', () => {
    const w = world({ density: 1, ledges: [] });
    const r = rain(w);
    run(r, 40);
    expect(r.drops().some((d) => d.vy > 0)).toBe(true);
    const at = r.drops().find((d) => d.y > 60 && d.y < 600)!;
    point(w, at.x, at.y, 300, 0);
    r.step(1 / 30);
    expect(r.drops().filter((d) => Math.hypot(d.x - w.pointer.x, d.y - w.pointer.y) < 14)).toHaveLength(0);
  });

  it('petals are pushed along by the pointer, fireflies come to it but keep their distance', () => {
    const w = world();
    const p = sakura(w) as ReturnType<typeof sakura>;
    const one = p.leaves()[0]!;
    Object.assign(one, { x: 600, y: 300, vx: 0 });
    point(w, 590, 300, 900, 0);
    p.step(1 / 30);
    expect(one.vx).toBeGreaterThan(20);

    const f = fireflies(w);
    const fly = f.flies()[0]!;
    Object.assign(fly, { x: 600, y: 400, vx: 0, vy: 0 });
    point(w, 780, 400);
    run(f, 3);
    expect(fly.x).toBeGreaterThan(610);
    Object.assign(fly, { x: 770, y: 400, vx: 0, vy: 0 });
    f.step(0.1);
    expect(fly.vx).toBeLessThan(0);
  });

  it('water rings fade, fog closes again, stars shift by a few pixels', () => {
    const w = world({ density: 0, speed: 1 });
    const o = ocean({ ...w, pointer: w.pointer, random: dice() });
    point(w, 600, 700 * SHORE + 120, 800, 0);
    o.step(0.03);
    const hit = o.energy();
    expect(hit).toBeGreaterThan(0);
    w.pointer.inside = false;
    run(o, 3);
    expect(o.energy()).toBeLessThan(hit);

    const g = fog(w);
    const puff = g.puffs()[0]!;
    point(w, puff.x * 1200 - 20, puff.y * 700);
    run(g, 0.6);
    const pushed = Math.hypot(puff.dx, puff.dy);
    expect(pushed).toBeGreaterThan(20);
    w.pointer.inside = false;
    run(g, 12);
    expect(Math.hypot(puff.dx, puff.dy)).toBeLessThan(pushed * 0.05);

    const s = stars(w);
    point(w, 0, 350);
    run(s, 5);
    expect(s.shift()).toBeGreaterThan(8);
    expect(s.shift()).toBeLessThanOrEqual(13);
  });

  it('the light of the hour has no steps between any two minutes', () => {
    for (const dark of [true, false]) {
      let last = toneAt(0, dark);
      for (let m = 1; m <= 24 * 60; m++) {
        const now = toneAt(m / 60, dark);
        expect(Math.abs(now.strength - last.strength)).toBeLessThan(0.002);
        now.top.forEach((v, i) => expect(Math.abs(v - last.top[i]!)).toBeLessThan(3));
        // On a light page every hour stays light: evening is a colour there, not a grey film over the picture.
        if (!dark) for (const c of [now.top, now.foot]) expect(0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!).toBeGreaterThan(178);
        last = now;
      }
      expect(toneAt(24, dark)).toEqual(toneAt(0, dark));
    }
  });

  it('the sun crosses the page from morning to evening and the moon follows it', () => {
    expect(lightAt(6)).toMatchObject({ sun: true });
    expect(lightAt(18)).toMatchObject({ sun: false });
    expect(lightAt(9).x).toBeLessThan(lightAt(15).x);
    expect(lightAt(12).x).toBeCloseTo(0.5);
    expect(lightAt(12).y).toBeLessThan(lightAt(7).y);
    expect(lightAt(0)).toMatchObject({ x: expect.closeTo(0.5), sun: false });
  });
});

describe('the show', () => {
  let area: HTMLDivElement;
  const start = (still = false) => new Show(area.appendChild(document.createElement('canvas')), area, { ...NO_ATMOSPHERE, id: 'snow' }, { dark: true, still }, dice());
  beforeEach(() => {
    area = document.body.appendChild(document.createElement('div'));
    Object.defineProperties(area, { clientWidth: { value: 1280 }, clientHeight: { value: 752 } });
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });
  afterEach(() => {
    area.remove();
    vi.restoreAllMocks();
  });

  it('moves only while it is seen and in front, and leaves nothing running when it ends', () => {
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const show = start();
    expect(show.running).toBe(true);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.blur(window);
    expect(show.running).toBe(false);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    fireEvent.focus(window);
    expect(show.running).toBe(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(show.running).toBe(false);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    show.end();
    expect(cancel).toHaveBeenCalled();
    fireEvent.focus(window);
    fireEvent(document, new Event('visibilitychange'));
    expect(show.running).toBe(false);
  });

  it("goes on behind KUZGUN's own menu, and stops when that closes and another program is in front", async () => {
    vi.mocked(bridge.popupOpen).mockResolvedValue(7);
    vi.mocked(bridge.onPopupAction).mockResolvedValue(() => {});
    let closed: (serial: number) => void = () => {};
    vi.mocked(bridge.onPopupClosed).mockImplementation(async (cb) => ((closed = cb), () => {}));
    const show = start();
    const Session = () => (usePopupSession({ kind: 'menu', anchor: { x: 0, y: 0, w: 1, h: 1 }, payload: () => ({}), onAction: () => true, onEnd: () => {} }), null);
    const { unmount } = render(<Session />);
    await vi.waitFor(() => expect(bridge.popupOpen).toHaveBeenCalled());
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.blur(window);
    expect(show.running).toBe(true);
    closed(7);
    fireEvent.blur(window);
    expect(show.running).toBe(false);
    unmount();
    show.end();
  });

  it('is one finished picture for who wants no motion', () => {
    const show = start(true);
    expect(show.running).toBe(false);
    fireEvent.pointerMove(area, { clientX: 5, clientY: 5 });
    expect(show.running).toBe(false);
    show.end();
  });

  it('a dial, a pause and the other side of the theme keep the same scene and what lies in it', () => {
    const show = start();
    const { effect } = show;
    show.tune({ ...NO_ATMOSPHERE, id: 'snow', density: 90, wind: -60 });
    expect(show.world).toMatchObject({ density: 0.9, wind: -0.6 });
    show.rest(true);
    expect(show.running).toBe(false);
    fireEvent.focus(window);
    fireEvent.pointerMove(area);
    expect(show.running).toBe(false);
    show.rest(false);
    expect(show.running).toBe(true);
    show.dress(false);
    expect(show.effect).toBe(effect);
    show.end();
  });

  it('a hundred comings and goings leave one loop, and none at the end', () => {
    const loops = new Set<number>();
    const ask = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => (loops.add(ask.mock.calls.length), ask.mock.calls.length));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void loops.delete(id));
    const show = start();
    for (let i = 0; i < 100; i++) {
      show.rest(i % 2 === 0);
      fireEvent.focus(window);
      show.tune({ ...NO_ATMOSPHERE, id: 'snow', density: i });
      expect(loops.size).toBeLessThanOrEqual(1);
    }
    show.end();
    expect(loops.size).toBe(0);
  });

  it('snow is kept in memory for a page out of sight, and forgotten when the vault closes', () => {
    useUI.setState({ phase: 'unlocked', ghost: false });
    keepScene('snow', new Map([['ground', new Float32Array(3)]]));
    expect(keptScene('snow')?.size).toBe(1);
    expect(keptScene('rain')).toBeNull();
    useUI.setState({ ghost: true });
    expect(keptScene('snow')).toBeNull();
    keepScene('snow', new Map());
    expect(keptScene('snow')).toBeNull();
    useUI.setState({ ghost: false });
    forgetScene();
  });

  it('gets smaller on a computer that cannot keep up, down to a floor', () => {
    const show = start();
    const all = show.effect.count();
    for (let i = 0; i < 600; i++) show.afford(20);
    expect(show.world.quality).toBe(LOWEST);
    expect(show.effect.count()).toBeLessThan(all / 2);
    show.end();
  });

  it('stands still while the computer is busy with something else, and gets another chance when it is looked at again', () => {
    const show = start();
    for (let i = 0; i < 600; i++) show.afford(25);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.blur(window);
    expect(show.running).toBe(false);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    fireEvent.focus(window);
    expect(show.running).toBe(true);
    // Still busy: one second later it is a resting picture again, not a stutter.
    for (let i = 0; i < 30; i++) show.afford(25);
    show.rest(true);
    show.rest(false);
    expect(show.running).toBe(true);
    show.end();
  });
});

describe('choosing one', () => {
  it('shows only the dials that mean something, and one at a time', () => {
    const chosen = vi.fn();
    const { rerender } = render(<AtmospherePicker value={NO_ATMOSPHERE} onChange={chosen} />);
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Aurora' }));
    expect(chosen).toHaveBeenLastCalledWith({ ...NO_ATMOSPHERE, id: 'aurora' });
    rerender(<AtmospherePicker value={{ ...NO_ATMOSPHERE, id: 'aurora' }} onChange={chosen} />);
    expect(screen.getAllByRole('slider')).toHaveLength(2);
    expect(screen.queryByRole('switch', { name: /Kar topu/ })).toBeNull();
    rerender(<AtmospherePicker value={{ ...NO_ATMOSPHERE, id: 'snow' }} onChange={chosen} />);
    expect(screen.getAllByRole('slider')).toHaveLength(6);
    expect(screen.getByRole('switch', { name: /Kar topu/ })).toBeInTheDocument();
  });

  it('is off in a new vault, and never behind a private tab or a tab in the back', async () => {
    const vault = makeVault();
    expect(vault.data.theme.atmosphere.id).toBe('');
    const tab = { ...useUI.getState().tabs[0]!, id: 'a', url: '', isPrivate: false };
    useUI.setState({ phase: 'unlocked', vault, tabs: [tab], activeTabId: 'a' });
    const view = render(<StartPage tabId="a" />);
    expect(screen.queryByTestId('atmosphere')).toBeNull();
    const on = { ...vault, data: { ...vault.data, theme: { ...vault.data.theme, atmosphere: { ...NO_ATMOSPHERE, id: 'fog' as const } } } };
    useUI.setState({ vault: on });
    view.rerender(<StartPage tabId="a" />);
    expect(await screen.findByTestId('atmosphere')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Ortamı durdur' }));
    expect(screen.getByTestId('atmosphere')).toHaveAttribute('data-still');
    useScene.getState().pause(false);
    useUI.setState({ activeTabId: 'b' });
    view.rerender(<StartPage tabId="a" />);
    expect(screen.queryByTestId('atmosphere')).toBeNull();
    // Beside another page it is still seen, whichever of the two has the frame: Settings must not empty it.
    useUI.setState({ split: { ...useUI.getState().split, enabled: true, left: 'a', right: 'b' } });
    view.rerender(<StartPage tabId="a" />);
    expect(await screen.findByTestId('atmosphere')).toBeInTheDocument();
    useUI.setState({ split: { ...useUI.getState().split, enabled: false, left: null, right: null } });
    useUI.setState({ activeTabId: 'a', tabs: [{ ...tab, isPrivate: true }] });
    view.rerender(<StartPage tabId="a" />);
    expect(screen.queryByTestId('atmosphere')).toBeNull();
  });
});
