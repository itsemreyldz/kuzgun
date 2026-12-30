import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rowLength, showIn, useFlip } from './flip';
import { motionNow } from './moves';

/** Where each tab stands now, and how far a slide under way has it from there. jsdom lays nothing out. */
let places: Record<string, number>;
let under: Record<string, number>;
let slides: { id: string; from: string; cancel: ReturnType<typeof vi.fn> }[];

function Row({ round }: { round: number }) {
  const list = useRef<HTMLDivElement>(null);
  useFlip(list);
  return (
    <div ref={list} data-round={round}>
      {Object.keys(places).map((id) => (
        <div key={id} data-flip={id} />
      ))}
    </div>
  );
}

const own = { left: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft'), box: Element.prototype.getBoundingClientRect, animate: Element.prototype.animate };

beforeEach(() => {
  [places, under, slides] = [{ a: 0, b: 40, c: 80 }, {}, []];
  motionNow.tabs = true;
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get(this: HTMLElement) { return places[this.dataset.flip ?? ''] ?? 0; } });
  Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const id = this.dataset.flip;
    return id ? new DOMRect(places[id]! + (under[id] ?? 0), 0, 40, 30) : new DOMRect(0, 0, 1000, 30);
  };
  Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const slide = { id: this.dataset.flip!, from: String(frames[0]!.transform), cancel: vi.fn() };
    slides.push(slide);
    return slide as unknown as Animation;
  } as typeof Element.prototype.animate;
});
afterEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', own.left!);
  Element.prototype.getBoundingClientRect = own.box;
  Element.prototype.animate = own.animate;
});

describe('the slide of a tab', () => {
  it('goes on from where the eye has it, and never stands beside an older one', () => {
    // Two movements of one element cannot be given to the compositor: the page then draws every picture of both itself.
    const { rerender } = render(<Row round={0} />);
    places = { a: 0, b: 200, c: 240 };
    act(() => rerender(<Row round={1} />));
    expect(slides.map((s) => [s.id, s.from])).toEqual([['b', 'translate(-160px, 0px)'], ['c', 'translate(-160px, 0px)']]);

    // The row settles in a second step while they are on their way.
    under = { b: -150, c: -150 };
    places = { a: 0, b: 202, c: 240 };
    act(() => rerender(<Row round={2} />));
    expect(slides.map((s) => [s.id, s.from]).slice(2)).toEqual([['b', 'translate(-152px, 0px)']]);
    expect(slides.map((s) => s.cancel.mock.calls.length)).toEqual([1, 0, 0]);
  });

  it('does not move the row, nor count as length, while a tab is only passing outside it', () => {
    // A row that followed the picture was cut back in every frame of the slide, and the key of a full row came and went.
    const row = document.createElement('div');
    for (const [id, at] of Object.entries((places = { a: 0, b: 114, c: 160 }))) row.append(Object.assign(document.createElement('div'), { textContent: `${id}${at}` }));
    [...row.children].forEach((el, i) => { (el as HTMLElement).dataset.flip = ['a', 'b', 'c'][i]; Object.defineProperty(el, 'offsetWidth', { value: 198 }); });
    const width = (value: number) => Object.defineProperty(row, 'clientWidth', { configurable: true, value });
    const last = row.lastElementChild as HTMLElement;
    under = { c: 158 };
    width(358);
    showIn(row, last);
    expect([row.scrollLeft, rowLength(row)]).toEqual([0, 358]);
    width(300);
    showIn(row, last);
    expect(row.scrollLeft).toBe(58);
    showIn(row, row.firstElementChild as HTMLElement);
    expect(row.scrollLeft).toBe(0);
  });
});
