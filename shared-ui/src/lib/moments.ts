// A note that belongs to a moment of a video. The moment stands in the note's own text, "[12:34 / 45:10] …", so it is
// readable anywhere the note is, and the length says whether the page still shows the same video.

import { bridge } from './bridge';
import { clockOf } from './telemetry';
import type { MediaPlayer } from './types';

export interface Moment {
  time: number;
  /** Whole length in seconds; 0 for one that has none, such as a live picture. */
  duration: number;
}

const SHAPE = /^\[(\d{1,3}(?::\d\d){1,2})(?: \/ (\d{1,3}(?::\d\d){1,2}))?\] /;
const seconds = (clock: string) => clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

export const withMoment = (at: Moment | null, text: string): string => (at ? `[${clockOf(at.time)}${at.duration ? ` / ${clockOf(at.duration)}` : ''}] ${text}` : text);

export function momentOf(body: string): { at: Moment | null; text: string } {
  const found = SHAPE.exec(body);
  if (!found) return { at: null, text: body };
  return { at: { time: seconds(found[1]!), duration: found[2] ? seconds(found[2]) : 0 }, text: body.slice(found[0].length) };
}

const films = async (id: string) => ((await bridge.paneTool<MediaPlayer[]>(id, 'media')) ?? []).filter((p) => p.video);
/** The one that plays; else the first that was started. */
const watched = (all: MediaPlayer[]) => all.find((p) => !p.paused) ?? all.find((p) => p.time > 0);

export async function momentNow(id: string): Promise<Moment | null> {
  const film = watched(await films(id));
  return film ? { time: film.time, duration: film.duration } : null;
}

/** False when the page no longer shows a video of that length. */
export async function goToMoment(id: string, at: Moment): Promise<boolean> {
  const film = (await films(id)).find((p) => (at.duration ? Math.abs(p.duration - at.duration) <= 1 : !p.duration));
  return !!film && !!(await bridge.paneTool<boolean>(id, 'control', [film.i, 'seek', at.time]));
}

export type Frame = { state: 'taken'; time: number; image: string } | { state: 'seen'; time: number; box: [number, number, number, number]; view: [number, number] } | { state: 'gone' | 'locked' | 'waiting' };

/** The picture the watched video stands at, or why there is none. */
export async function frameNow(id: string): Promise<Frame> {
  const film = watched(await films(id));
  return film ? ((await bridge.paneTool<Frame>(id, 'frame', [film.film])) ?? { state: 'gone' }) : { state: 'gone' };
}

/** Cut the video out of a picture of the page, for one that comes from another site. Null when part of it is out of sight. */
export async function cutOut(page: string, box: [number, number, number, number], view: [number, number]): Promise<string | null> {
  const [x, y, w, h] = box;
  if (x < -1 || y < -1 || x + w > view[0] + 1 || y + h > view[1] + 1 || w < 1 || h < 1) return null;
  const whole = await createImageBitmap(await (await fetch(`data:image/png;base64,${page}`)).blob());
  const scale = whole.width / view[0];
  const paper = document.createElement('canvas');
  paper.width = Math.round(w * scale);
  paper.height = Math.round(h * scale);
  paper.getContext('2d')!.drawImage(whole, -Math.round(x * scale), -Math.round(y * scale));
  whole.close();
  return paper.toDataURL('image/png').split(',')[1] ?? null;
}
