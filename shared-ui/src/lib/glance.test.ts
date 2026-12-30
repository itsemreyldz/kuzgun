import { beforeEach, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { glance } from './glance';
import { resetBridgeMock } from '../test/bridgeMock';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const read = vi.mocked(bridge).clipboardRead;
beforeEach(() => resetBridgeMock());

it('looks one at a time, and all who ask meanwhile share the look that follows', async () => {
  let answer = (_: string) => {};
  read.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  read.mockResolvedValueOnce('copied meanwhile');
  const asked = [glance(), glance(), glance(), glance()];
  expect(read).toHaveBeenCalledTimes(1);
  answer('before');
  expect(await Promise.all(asked)).toEqual(['before', ...Array(3).fill('copied meanwhile')]);
  expect(read).toHaveBeenCalledTimes(2);

  read.mockResolvedValueOnce('newer');
  expect(await glance()).toBe('newer');
  expect(read).toHaveBeenCalledTimes(3);
});

it('takes a clipboard that cannot be read for an empty one, and looks again next time', async () => {
  read.mockRejectedValueOnce({ code: 'io', message: 'busy' });
  expect(await glance()).toBe('');
  read.mockResolvedValueOnce('there');
  expect(await glance()).toBe('there');
});
