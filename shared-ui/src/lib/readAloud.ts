import { language } from './lang';
// "Listen to this page": the article read by the voices installed in Windows.
// Runs only while the user asked it to; no sound leaves the computer.

import { create } from 'zustand';

interface Reader {
  state: 'idle' | 'speaking' | 'paused';
  title: string;
  rate: number;
  voice: string;
}

export const useReadAloud = create<Reader>(() => ({ state: 'idle', title: '', rate: 1, voice: '' }));

/** Long utterances are cut off by the engine, so text is spoken in sentences. */
export function sentences(blocks: string[], limit = 220): string[] {
  const out: string[] = [];
  for (const block of blocks) {
    let piece = '';
    for (const sentence of block.split(/(?<=[.!?…])\s+/)) {
      if (piece && piece.length + sentence.length > limit) {
        out.push(piece);
        piece = '';
      }
      piece = piece ? `${piece} ${sentence}` : sentence;
      while (piece.length > limit) {
        const cut = piece.lastIndexOf(' ', limit);
        out.push(piece.slice(0, cut > 0 ? cut : limit));
        piece = piece.slice(cut > 0 ? cut + 1 : limit);
      }
    }
    if (piece.trim()) out.push(piece);
  }
  return out;
}

/** Voices that work without the internet; Turkish ones first. */
export function localVoices(): SpeechSynthesisVoice[] {
  const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService) ?? [];
  return voices.sort((a, b) => Number(b.lang.startsWith(language())) - Number(a.lang.startsWith(language())));
}

let current = 0;

export function speak(title: string, blocks: string[]): boolean {
  const synth = window.speechSynthesis;
  const parts = sentences(blocks);
  if (!synth || !parts.length) return false;
  stop();
  const run = ++current;
  const { rate, voice } = useReadAloud.getState();
  const chosen = localVoices().find((v) => v.name === voice) ?? localVoices()[0];
  // Left to itself the engine may pick a voice that sends the text to a server.
  if (!chosen) return false;
  parts.forEach((text, i) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = chosen;
    utterance.rate = rate;
    if (i === parts.length - 1) {
      utterance.onend = () => {
        if (run === current) useReadAloud.setState({ state: 'idle' });
      };
    }
    synth.speak(utterance);
  });
  useReadAloud.setState({ state: 'speaking', title });
  return true;
}

export function pause(): void {
  window.speechSynthesis?.pause();
  useReadAloud.setState({ state: 'paused' });
}

export function resume(): void {
  window.speechSynthesis?.resume();
  useReadAloud.setState({ state: 'speaking' });
}

export function stop(): void {
  current++;
  window.speechSynthesis?.cancel();
  if (useReadAloud.getState().state !== 'idle') useReadAloud.setState({ state: 'idle', title: '' });
}
