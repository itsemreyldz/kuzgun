// @vitest-environment jsdom
// The small player's cross and its way back, as the page script tells them apart. The engine tells of a pressed cross in
// either order: the video stops and then leaves the player, or it leaves and then stops (about one press in five came the first way).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import source from '../../../core-vault/src/page_scripts/tools.js?raw';

// Nothing but the engine can make a trusted event.
const script = (0, eval)(source.replaceAll('!e.isTrusted || ', '')) as (send: (name: string) => void, cfg: unknown) => void;
const sent: string[] = [];
let film: HTMLVideoElement;
let paused = false;
const tell = (kind: string) => film.dispatchEvent(new Event(kind));
const stop = () => {
  paused = true;
  tell('pause');
};
const leave = () => film.dispatchEvent(new Event('leavepictureinpicture', { bubbles: true }));

// Once per document, as in a page.
beforeAll(() => script((name) => sent.push(name), {}));
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<video></video>';
  film = document.querySelector('video')!;
  paused = false;
  Object.defineProperty(film, 'paused', { get: () => paused });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  sent.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const home = () => {
  vi.advanceTimersByTime(200);
  return sent.splice(0).includes('home');
};
/** A page that starts its video again as soon as it is stopped. */
const stubborn = () => film.addEventListener('pause', () => (paused = false));

describe('leaving the small player', () => {
  it('is the way back when the video plays on', () => {
    leave();
    expect(home()).toBe(true);
  });

  it('is the cross when the video stops, in whichever order the engine says so', () => {
    leave();
    stop();
    expect(home()).toBe(false);
    paused = false;
    stop();
    leave();
    expect(home()).toBe(false);
  });

  it('stays the cross when the page starts its video again at once, in either order', () => {
    stubborn();
    leave();
    stop();
    expect(home()).toBe(false);
    stop();
    leave();
    expect(home()).toBe(false);
  });

  it('is the way back again for a video that was stopped and started before', () => {
    stubborn();
    stop();
    vi.advanceTimersByTime(1000);
    leave();
    expect(home()).toBe(true);
  });
});
