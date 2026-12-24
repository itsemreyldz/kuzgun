import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installSpotlight } from './spotlight';

let dispose: () => void;
let spot: HTMLElement;
let reduced = false;
beforeEach(() => {
  vi.useFakeTimers();
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced; } }));
  spot = document.createElement('button');
  spot.className = 'kz-spot';
  document.body.append(spot);
  dispose = installSpotlight();
});
afterEach(() => {
  dispose();
  spot.remove();
  delete document.documentElement.dataset.effects;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function move(x: number) {
  spot.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x }));
}
it('reads the latest position only once per frame', () => {
  const read = vi.spyOn(spot, 'getBoundingClientRect');
  for (let i = 1; i <= 100; i++) move(i);
  vi.advanceTimersByTime(20);
  expect(read).toHaveBeenCalledTimes(1);
  expect(spot.style.getPropertyValue('--mx')).toBe('100px');
});
it('avoids layout under game mode, reduced motion and teardown', () => {
  const read = vi.spyOn(spot, 'getBoundingClientRect');
  document.documentElement.dataset.effects = 'off';
  move(1);
  vi.advanceTimersByTime(20);
  reduced = true;
  document.documentElement.dataset.effects = 'on';
  move(2);
  vi.advanceTimersByTime(20);
  reduced = false;
  move(3);
  dispose();
  vi.advanceTimersByTime(20);
  expect(read).not.toHaveBeenCalled();
});
