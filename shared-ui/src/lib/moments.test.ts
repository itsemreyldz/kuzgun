import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeModule, resetBridgeMock } from '../test/bridgeMock';
import { frameNow, goToMoment, momentNow, momentOf, withMoment } from './moments';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const bridgeMock = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;

const film = (over: object) => ({ i: 0, video: true, film: 1, paused: true, time: 0, duration: 600, out: false, src: '', ...over });
let players: object[];
beforeEach(() => {
  resetBridgeMock();
  players = [film({ video: false, paused: false }), film({ i: 1, film: 7, paused: false, time: 75 })];
  bridgeMock.paneTool!.mockImplementation(async (_id: string, name: string) => (name === 'media' ? players : name === 'control' ? true : { state: 'locked' }));
});

describe('a note at a moment of a video', () => {
  it.each([
    [{ time: 75, duration: 600 }, '[1:15 / 10:00] kaçış sahnesi'],
    [{ time: 3725, duration: 0 }, '[1:02:05] kaçış sahnesi'],
    [null, 'kaçış sahnesi'],
  ])('is written and read back (%o)', (at, body) => {
    expect(withMoment(at, 'kaçış sahnesi')).toBe(body);
    expect(momentOf(body)).toEqual({ at, text: 'kaçış sahnesi' });
  });

  it('leaves ordinary brackets alone', () => {
    for (const body of ['[x] süt al', '[12] madde', '12:30 toplantı', '[1:15]bitişik']) expect(momentOf(body)).toEqual({ at: null, text: body });
  });

  it('takes the video that plays, never a sound', async () => {
    expect(await momentNow('t')).toEqual({ time: 75, duration: 600 });
    players = [film({ video: false, paused: false })];
    expect(await momentNow('t')).toBeNull();
  });

  it('goes only to a video of the same length', async () => {
    expect(await goToMoment('t', { time: 30, duration: 601 })).toBe(true);
    expect(bridgeMock.paneTool).toHaveBeenLastCalledWith('t', 'control', [1, 'seek', 30]);
    expect(await goToMoment('t', { time: 30, duration: 90 })).toBe(false);
    expect(await goToMoment('t', { time: 30, duration: 0 })).toBe(false);
  });

  it('says why there is no picture', async () => {
    expect(await frameNow('t')).toEqual({ state: 'locked' });
    players = [];
    expect(await frameNow('t')).toEqual({ state: 'gone' });
  });
});
