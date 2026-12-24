import { userMedia } from './bridge';
// Listening without a button. The microphone stays open only while the user has this
// on; sentences are cut at silences and only those that begin with "Kuzgun" are
// used, so that nothing else overheard can become a command or a web search.

const WAKE = /^[^\p{L}\p{N}]*(?:(?:hey|ey)[\s,]+)?(?:kuzgun|kuzgün|кузгун)(?!\p{L})[\s,.!:]*(.*)$/iu;

/** What follows the wake word; null when it was not said or nothing follows. */
export function afterWakeWord(said: string): string | null {
  const rest = WAKE.exec(said.trim())?.[1]?.trim();
  return rest || null;
}

/** Feed it loudness readings; it says when a sentence starts and ends. */
export function segmenter({ loud = 0.04, quietMs = 900, maxMs = 8000 } = {}) {
  let since: number | null = null;
  let heard = 0;
  return (level: number, now: number): 'start' | 'stop' | null => {
    if (since === null) {
      if (level < loud) return null;
      since = heard = now;
      return 'start';
    }
    if (level >= loud) heard = now;
    if (now - heard < quietMs && now - since < maxMs) return null;
    since = null;
    return 'stop';
  };
}

const TICK_MS = 100;
/** Silence kept before a sentence, so that its first sound is not cut off. */
const LEAD_MS = 4000;

/** Open the microphone and hand over each sentence. Returns the way to stop. */
export async function listen(onSentence: (audio: Blob) => void): Promise<() => void> {
  const stream = await userMedia({ audio: true });
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const next = segmenter();

  let recorder: MediaRecorder | null = null;
  let began = 0;
  let speaking = false;
  const finish = (keep: boolean) => {
    const done = recorder;
    if (!done) return;
    recorder = null;
    done.onstop = keep ? done.onstop : null;
    if (done.state !== 'inactive') done.stop();
  };
  const start = () => {
    const parts: Blob[] = [];
    const fresh = new MediaRecorder(stream);
    fresh.ondataavailable = (e) => parts.push(e.data);
    fresh.onstop = () => onSentence(new Blob(parts, { type: 'audio/webm' }));
    fresh.start();
    recorder = fresh;
    began = Date.now();
  };
  start();

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
    const change = next(level, Date.now());
    if (change === 'start') speaking = true;
    if (change === 'stop') {
      speaking = false;
      finish(true);
      start();
    } else if (!speaking && Date.now() - began > LEAD_MS) {
      finish(false);
      start();
    }
  }, TICK_MS);

  return () => {
    clearInterval(timer);
    finish(false);
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
}
