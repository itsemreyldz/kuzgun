/** The first points of the release notes, without Markdown marks. */
export function summary(notes: string | null, lines = 3): string[] {
  return (notes ?? '')
    .split('\n')
    .map((line) => line.replace(/^\s*(#{1,6}|[-*•]|\d+\.)\s*/, '').replace(/[*_`]/g, '').trim())
    .filter(Boolean)
    .slice(0, lines);
}

/** "42%" when the size is known, otherwise how much has arrived: never an invented share. */
export function arrived(received: number, total: number | null): string {
  if (total && total > 0) return `%${Math.min(100, Math.floor((received / total) * 100))}`;
  return `${(received / 1_048_576).toFixed(1)} MB`;
}
