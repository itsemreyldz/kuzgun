import { tx } from './lang';
// A picture of a quotation with its source, drawn on this device.

const WIDTH = 1080;
const PAD = 88;
const SIZE = 40;
const LINE = 58;
const MAX_QUOTE = 900;

/** Greedy wrapping by measured width; a word longer than a line is split. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (measure(word) > width && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && measure(word.slice(0, cut)) > width) cut--;
      if (line) lines.push(line);
      line = '';
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export interface Card {
  quote: string;
  title: string;
  url: string;
}

/** PNG data URL of the card, in the colours of the current theme. */
export function drawCard({ quote, title, url }: Card): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('drawing is not available');
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string) => style.getPropertyValue(name).trim();
  const body = `${SIZE}px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif`;
  const small = `26px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif`;

  ctx.font = body;
  const short = quote.length > MAX_QUOTE ? `${quote.slice(0, MAX_QUOTE).trimEnd()}…` : quote;
  const lines = wrap(tx('“{0}”', short.trim()), WIDTH - PAD * 2, (s) => ctx.measureText(s).width);
  canvas.width = WIDTH;
  canvas.height = PAD * 2 + lines.length * LINE + 130;

  ctx.fillStyle = colour('--color-surface');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = colour('--color-accent');
  ctx.fillRect(PAD - 32, PAD, 6, lines.length * LINE);
  ctx.textBaseline = 'top';
  ctx.fillStyle = colour('--color-ink');
  ctx.font = body;
  lines.forEach((line, i) => ctx.fillText(line, PAD, PAD + i * LINE + 8));

  const foot = PAD + lines.length * LINE + 48;
  const fit = (s: string) => wrap(s, WIDTH - PAD * 2, (t) => ctx.measureText(t).width)[0] ?? '';
  ctx.font = small;
  ctx.fillText(fit(title), PAD, foot);
  ctx.fillStyle = colour('--color-ink-dim');
  ctx.fillText(fit(url), PAD, foot + 40);
  return canvas.toDataURL('image/png');
}
