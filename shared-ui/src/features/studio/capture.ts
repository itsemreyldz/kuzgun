// The screen recorder lives outside any component: it goes on while the user works
// in other tabs. The recording stays in memory until it is saved, and is dropped
// when the vault is locked.

import { create } from 'zustand';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { useUI } from '../../store';

export const MAX_BYTES = 300 * 1024 * 1024;

export const useRecording = create<{ since: number | null }>(() => ({ since: null }));

let stopper: ((keep: boolean) => void) | null = null;
let starting = false;
const open = (s: { phase: string; ghost: boolean }) => s.phase === 'unlocked' && !s.ghost;

export const stopRecording = (keep = true) => stopper?.(keep);

async function save(chunks: Blob[]) {
  const say = (message: string) => useUI.getState().showToast(message);
  try {
    const path = await bridge.recordingSave(new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()));
    if (path) say(tx('Kaydedildi: {0}', path));
  } catch (e) {
    const err = toCmdError(e);
    say(errorText(err.code, err.message));
  }
}

/** Windows asks what to share; refusing there rejects. */
export async function startRecording(sound: boolean): Promise<void> {
  if (stopper || starting) return;
  starting = true;
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: sound }).finally(() => (starting = false));
  // Locked while Windows was asking: nothing starts.
  if (!open(useUI.getState())) return stream.getTracks().forEach((t) => t.stop());
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
  const chunks: Blob[] = [];
  let bytes = 0;
  let kept = true;

  const stop = (keep: boolean) => {
    kept = keep;
    stopper = null;
    useRecording.setState({ since: null });
    unwatch();
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
  };
  const unwatch = useUI.subscribe((s) => {
    if (!open(s)) stop(false);
  });

  recorder.ondataavailable = (e) => {
    if (!e.data.size) return;
    chunks.push(e.data);
    bytes += e.data.size;
    if (bytes > MAX_BYTES && stopper) {
      useUI.getState().showToast(tx('Kayıt 300 MB’ye ulaştı ve durduruldu.'));
      stop(true);
    }
  };
  recorder.onstop = () => {
    if (kept && chunks.length) void save(chunks);
  };
  // "Stop sharing" in Windows' own bar.
  stream.getVideoTracks()[0]?.addEventListener('ended', () => stopper && stop(true));

  stopper = stop;
  recorder.start(1000);
  useRecording.setState({ since: Date.now() });
}

/** One still picture of something on the screen, chosen in Windows' own window. */
export async function grabScreen(): Promise<{ png: string; width: number; height: number }> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
  try {
    const frame = await new ImageCapture(stream.getVideoTracks()[0]!).grabFrame();
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    canvas.getContext('2d')!.drawImage(frame, 0, 0);
    return { png: canvas.toDataURL('image/png').split(',')[1]!, width: frame.width, height: frame.height };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** The part of a picture inside `region` (fractions), as PNG. */
export async function cut(png: string, region: { x: number; y: number; w: number; h: number }): Promise<string> {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.w * image.naturalWidth));
  canvas.height = Math.max(1, Math.round(region.h * image.naturalHeight));
  canvas.getContext('2d')!.drawImage(image, region.x * image.naturalWidth, region.y * image.naturalHeight, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1]!;
}
