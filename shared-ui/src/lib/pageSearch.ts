// Answering a question about a page without a model: the sentences that share
// the most words with it. Words are compared by their first letters, so that
// endings (Turkish, German, Russian) do not hide a match.

const STEM = 5;
const MOST = 3;

/** Words that are in every question and say nothing about its subject. */
const ASKING = new Set(
  [
    'ne', 'neden', 'nasıl', 'nerede', 'nereye', 'kim', 'hangi', 'kaç', 'zaman', 'mi', 'mı', 'mu', 'mü', 'bir', 'bu', 'şu', 'için', 've', 'ile', 'var', 'yok',
    'the', 'is', 'are', 'was', 'what', 'when', 'where', 'who', 'how', 'why', 'which', 'does', 'and', 'for', 'this',
    'der', 'die', 'das', 'wann', 'was', 'wie', 'wer', 'und', 'ist',
    'что', 'когда', 'где', 'кто', 'как', 'это',
    'que', 'cuando', 'donde', 'como', 'quien', 'los', 'las',
    'quand', 'où', 'qui', 'comment', 'les', 'des', 'est',
  ].map((w) => w.slice(0, STEM)),
);

const stems = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 1)
      .map((w) => w.slice(0, STEM))
      .filter((w) => !ASKING.has(w)),
  );

/** The sentences of `blocks` that best match `question`, best first; none rather than a guess. */
export function searchPage(question: string, blocks: string[]): string[] {
  const asked = [...stems(question)];
  return blocks
    .flatMap((block) => block.split(/(?<=[.!?…])\s+/))
    .map((sentence) => {
      const has = stems(sentence);
      return { sentence: sentence.trim(), score: asked.filter((w) => has.has(w)).length };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST)
    .map((s) => s.sentence);
}
