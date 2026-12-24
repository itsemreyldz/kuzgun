/** Lines of the release notes that begin a language. Notes without them are shown to everyone. */
const TONGUES: [RegExp, 'tr' | 'en'][] = [
  [/^#{1,2}\s*Türkçe\s*$/i, 'tr'],
  [/^#{1,2}\s*English\s*$/i, 'en'],
];

export interface NoteGroup {
  title: string;
  points: string[];
}

/** The part of the notes meant for this reader: Turkish for the Turkish interface, English for the others. */
export function spoken(notes: string | null, lang: string): string {
  const parts: Partial<Record<'tr' | 'en', string[]>> = {};
  const before: string[] = [];
  let into = before;
  for (const line of (notes ?? '').split(/\r?\n/)) {
    const tongue = TONGUES.find(([mark]) => mark.test(line.trim()))?.[1];
    if (tongue) into = parts[tongue] = [];
    else into.push(line);
  }
  const chosen = lang === 'tr' ? (parts.tr ?? parts.en) : (parts.en ?? parts.tr);
  return (chosen ?? before).join('\n').trim();
}

const bare = (line: string) => line.replace(/^\s*(#{1,6}|[-*•]|\d+\.)\s*/, '').replace(/[*_`]/g, '').trim();

/** Headings and the points under them, as plain words: whatever else a note contains stays text. */
export function grouped(notes: string, most = 60): NoteGroup[] {
  const out: NoteGroup[] = [];
  let left = most;
  for (const line of notes.split('\n')) {
    const text = bare(line).slice(0, 300);
    if (!text || left-- <= 0) continue;
    if (/^\s*#{1,6}\s/.test(line)) out.push({ title: text, points: [] });
    else (out.at(-1) ?? (out.push({ title: '', points: [] }), out[0]!)).points.push(text);
  }
  return out.filter((g) => g.points.length);
}

/** The first points of the release notes, without their headings. */
export function summary(notes: string, lines = 3): string[] {
  return grouped(notes)
    .flatMap((g) => g.points)
    .slice(0, lines);
}

/** The notes name a security fix under a heading of its own. */
export const fixesSecurity = (notes: string | null) => /^#{1,6}\s*(güvenlik|security)\b/im.test(notes ?? '');

export const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;
