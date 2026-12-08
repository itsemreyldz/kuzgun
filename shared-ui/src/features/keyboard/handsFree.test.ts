import { describe, expect, it, vi } from 'vitest';
import { afterWakeWord, listen, segmenter } from '../../lib/handsFree';

describe('the wake word', () => {
  it('is needed, in any of its spellings', () => {
    expect(afterWakeWord('Kuzgun, yeni sekme.')).toBe('yeni sekme.');
    expect(afterWakeWord('Hey kuzgun sayfayı özetle')).toBe('sayfayı özetle');
    expect(afterWakeWord('Кузгун, новая вкладка')).toBe('новая вкладка');
    for (const overheard of ['yeni sekme', 'bunu bir ara bana', 'kuzgunlar zeki kuşlardır', 'Kuzgun.', '']) {
      expect(afterWakeWord(overheard), overheard).toBeNull();
    }
  });
});

describe('cutting speech into sentences', () => {
  it('starts on sound and ends after silence or when too long', () => {
    const next = segmenter({ loud: 0.1, quietMs: 500, maxMs: 3000 });
    expect(next(0.01, 0)).toBeNull();
    expect(next(0.5, 100)).toBe('start');
    expect(next(0.01, 300)).toBeNull();
    expect(next(0.5, 400)).toBeNull();
    expect(next(0.01, 899)).toBeNull();
    expect(next(0.01, 900)).toBe('stop');

    expect(next(0.5, 1000)).toBe('start');
    for (let t = 1100; t < 4000; t += 100) expect(next(0.5, t)).toBeNull();
    expect(next(0.5, 4000)).toBe('stop');
  });
});

describe('listening', () => {
  it('releases the microphone when switched off', async () => {
    const stop = vi.fn();
    const close = vi.fn(async () => {});
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
    vi.stubGlobal(
      'AudioContext',
      class {
        createMediaStreamSource = () => ({ connect: () => {} });
        createAnalyser = () => ({ fftSize: 4, getFloatTimeDomainData: () => {} });
        close = close;
      },
    );
    vi.stubGlobal(
      'MediaRecorder',
      class {
        state = 'inactive';
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
        }
      },
    );
    const off = await listen(() => {});
    off();
    expect(stop).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
