/** The clipboard text, if it is one web address and nothing else. */
export function copiedLink(text: string): string | null {
  const one = text.trim();
  if (one.length > 2048 || /\s/.test(one) || !/^https?:\/\//i.test(one)) return null;
  try {
    return new URL(one).hostname ? one : null;
  } catch {
    return null;
  }
}
