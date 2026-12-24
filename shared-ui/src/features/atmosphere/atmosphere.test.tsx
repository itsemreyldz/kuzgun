import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartPage } from '../../components/StartPage';
import { ATMOSPHERES, NO_ATMOSPHERE } from '../../lib/atmosphere';
import { useUI } from '../../store';
import { makeVault } from '../../test/vaultFixture';
import { AtmospherePicker } from './AtmospherePicker';
import { useScene } from './scene';
import { EFFECTS, LOWEST, Show } from './show';
import { rain } from './rain';
import { snow } from './snow';
import { fireflies, stars } from './lights';
import { fog, lightAt, toneAt } from './veils';
import { ocean, SHORE } from './ocean';
import { sakura } from './drift';
import type { World } from './world';

/** The same dice every time. */
const dice = (seed = 7) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const world = (over: Partial<World> = {}): World => ({ w: 1200, h: 700, dark: true, density: 0.6, speed: 1, wind: 0, quality: 1, touch: true, play: true, ledges: [{ x: 300, y: 300, w: 600, cap: 11 }], pointer: { x: 0, y: 0, vx: 0, vy: 0, inside: false }, random: dice(), ...over });
const run = (effect: { step: (dt: number) => void }, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) effect.step(1 / 30);
};
const point = (w: World, x: number, y: number, vx = 0, vy = 0) => Object.assign(w.pointer, { x, y, vx, vy, inside: true });
const sum = (heap: { snow: Float32Array }) => heap.snow.reduce((a, b) => a + b, 0);

describe('environments', () => {
  it('each keep to their budget for ten minutes, on a small and a large page', () => {
    for (const { id } of ATMOSPHERES) {
      for (const size of [{ w: 900, h: 550 }, { w: 3840, h: 2100 }]) {
        const w = world({ ...size, density: 1, ledges: [] });
        const effect = EFFECTS[id](w);
        point(w, 400, size.h * 0.8, 500, 100);
        let most = 0;
        for (let i = 0; i < (id === 'ocean' ? 300 : 6000); i++) {
          effect.step(0.1);
          most = Math.max(most, effect.count());
        }
        expect(most, id).toBeLessThanOrEqual(id === 'ocean' ? 168 * 58 : 420);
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

  it('is one finished picture for who wants no motion', () => {
    const show = start(true);
    expect(show.running).toBe(false);
    fireEvent.pointerMove(area, { clientX: 5, clientY: 5 });
    expect(show.running).toBe(false);
    show.end();
  });

  it('gets smaller on a computer that cannot keep up, down to a floor', () => {
    const show = start();
    const all = show.effect.count();
    for (let i = 0; i < 600; i++) show.afford(20);
    expect(show.world.quality).toBe(LOWEST);
    expect(show.effect.count()).toBeLessThan(all / 2);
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
    expect(screen.getAllByRole('slider')).toHaveLength(3);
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
    useUI.setState({ activeTabId: 'a', tabs: [{ ...tab, isPrivate: true }] });
    view.rerender(<StartPage tabId="a" />);
    expect(screen.queryByTestId('atmosphere')).toBeNull();
  });
});
