import { userMedia } from './bridge';
// A short recording from the microphone, started and stopped by the user. The
// microphone is released as soon as the recording ends.

export interface Recording {
  /** The recording as base64; stops the microphone. */
  stop: () => Promise<{ audio: string; mime: string }>;
  cancel: () => void;
}

/** A forgotten recording ends by itself. */
export const MAX_SECONDS = 90;
const MIME = 'audio/webm';

export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function record(): Promise<Recording> {
  const stream = await userMedia({ audio: true });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  const parts: Blob[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: MIME });
  } catch (e) {
    release();
    throw e;
  }
  const ended = new Promise<void>((done) => {
    recorder.onstop = () => {
      release();
      done();
    };
  });
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.start();
  const limit = setTimeout(() => finish(), MAX_SECONDS * 1000);
  const finish = () => {
    clearTimeout(limit);
    if (recorder.state !== 'inactive') recorder.stop();
  };
  return {
    async stop() {
      finish();
      await ended;
      return { audio: await base64(new Blob(parts, { type: MIME })), mime: MIME };
    },
    cancel: finish,
  };
}
