// Flashcards from text, without a model: sentences that define something or give
// a figure, with the telling part left blank. With a local model, its questions.

export interface Draft {
  front: string;
  back: string;
}

const BLANK = '_____';
const MAX = 12;

/** A number with its unit, a year, or a name of two or more capitalised words. */
const FACT = /(%\s?\d[\d.,]*|\d[\d.,]*\s?%|\b\d[\d.,]*(?:\s?(?:milyon|milyar|bin|million|billion|km|kg|°C|TL|USD|EUR))?(?![\p{L}\d])|(?<![\p{L}])\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)+)/gu;
/** "X, … is/are …", "X …dır/dir", "X: …". */
const DEFINES = /^(.{3,60}?)(?:\s+(?:is|are|was|means|ist|es|est|это)\s+|:\s+|,?\s+(?=[^.]*(?:d[ıiuü]r|t[ıiuü]r)\.?$))(.{15,})$/u;

export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=\p{Lu}|\d)|\n+/u)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 30 && s.length <= 280);
}

export function cardsFrom(text: string): Draft[] {
  const cards: Draft[] = [];
  const used = new Set<string>();
  for (const sentence of sentences(text)) {
    if (cards.length >= MAX) break;
    // The first fact that is not simply how the sentence starts.
    const fact = [...sentence.matchAll(FACT)].find((m) => (m.index > 0 || /\d/.test(m[0])) && !used.has(m[0]));
    if (fact) {
      used.add(fact[0]);
      cards.push({ front: sentence.slice(0, fact.index) + BLANK + sentence.slice(fact.index + fact[0].length), back: fact[0] });
      continue;
    }
    const defined = DEFINES.exec(sentence);
    const [, term = '', meaning = ''] = defined ?? [];
    if (term && !used.has(term)) {
      used.add(term);
      cards.push({ front: `${term} — ?`, back: meaning });
    }
  }
  return cards;
}

/** The model is asked for one `question | answer` per line; anything else is dropped. */
export function parseCards(reply: string): Draft[] {
  return reply
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').split('|'))
    .map(([front = '', back = '', ...more]) => (more.length ? { front: '', back: '' } : { front: front.trim(), back: back.trim() }))
    .filter((card) => card.front && card.back)
    .slice(0, MAX);
}

const cell = (value: string) => {
  // A leading = + - @ would be run as a formula by a spreadsheet.
  const safe = /^[=+\-@\t]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Front, back, page: what Anki and spreadsheets import. */
export function toCsv(cards: { front: string; back: string; url: string }[]): string {
  return cards.map((c) => [c.front, c.back, c.url].map(cell).join(',')).join('\r\n') + '\r\n';
}
