// What can be done with text the user pasted into the address field. Nothing here reads the clipboard.
import { isSearchUrl, normalizeInput, searchBase } from './url';

export interface PasteChoice {
  kind: 'open' | 'search' | 'clean';
  /** Where it goes, or the link to copy. */
  url: string;
  shown: string;
}

/** The first web address inside a longer text. */
function linkIn(text: string): string | null {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0].replace(/[).,;:!?\]]+$/, '');
  return found && URL.canParse(found) ? found : null;
}

export function pasteChoices(text: string, cockpit: boolean): PasteChoice[] {
  if (!text) return [];
  const search: PasteChoice = { kind: 'search', url: searchBase(cockpit) + encodeURIComponent(text), shown: text };
  const whole = normalizeInput(text);
  const link = whole && !isSearchUrl(whole) ? whole : linkIn(text);
  if (!link) return [search];
  return [{ kind: 'open', url: link, shown: link }, search, { kind: 'clean', url: link, shown: link }];
}
