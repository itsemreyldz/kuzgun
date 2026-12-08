// Ambient noise made on the spot: no sound files, nothing fetched.

export const NOISES = ['white', 'pink', 'brown'] as const;
export type Noise = (typeof NOISES)[number];

const LEVEL = 0.12;
const SECONDS = 10;

/** One loopable stretch of noise, within -1..1. */
export function samples(kind: Noise, length: number, random: () => number = Math.random): Float32Array {
  const out = new Float32Array(length);
  const b = [0, 0, 0];
  let low = 0;
  for (let i = 0; i < length; i += 1) {
    const white = random() * 2 - 1;
    if (kind === 'white') out[i] = white * LEVEL;
    else if (kind === 'pink') {
      // Paul Kellet's three-pole approximation.
      b[0] = 0.99765 * b[0]! + white * 0.099046;
      b[1] = 0.963 * b[1]! + white * 0.2965164;
      b[2] = 0.57 * b[2]! + white * 1.0526913;
      out[i] = (b[0] + b[1] + b[2] + white * 0.1848) * LEVEL * 0.3;
    } else {
      low = (low + 0.02 * white) / 1.02;
      out[i] = low * LEVEL * 8;
    }
  }
  // The end meets the beginning, so the loop does not click.
  const drift = length > 1 ? out[length - 1]! - out[0]! : 0;
  for (let i = 0; i < length; i += 1) out[i] = Math.max(-1, Math.min(1, out[i]! - (drift * i) / (length - 1 || 1)));
  return out;
}

let context: AudioContext | null = null;

export function stopNoise(): void {
  void context?.close();
  context = null;
}

export function playNoise(kind: Noise): void {
  stopNoise();
  context = new AudioContext();
  const buffer = context.createBuffer(1, context.sampleRate * SECONDS, context.sampleRate);
  buffer.getChannelData(0).set(samples(kind, buffer.length));
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(context.destination);
  source.start();
}
