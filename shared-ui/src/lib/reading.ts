import { useUI } from '../store';
import { mark, tx } from './lang';
import type { Tab } from './types';

/** The bookmark folder the reading list is; kept under this name in every language. */
export const READING_FOLDER = mark('Okuma listesi');

/** A folder as it is shown. */
export const folderTitle = (name: string): string => (name === READING_FOLDER ? tx('Okuma listesi') : name);

/** Keep a page for later. A page that is a bookmark already stays in the folder it was put in. */
export async function readLater(tab: Tab): Promise<void> {
  const s = useUI.getState();
  const known = s.vault?.data.bookmarks.find((b) => b.url === tab.url);
  if (known) return void useUI.setState({ toast: known.folder === READING_FOLDER ? tx('Bu sayfa okuma listenizde.') : tx('Bu sayfa zaten yer imlerinizde.') });
  if (await s.addBookmark(tab.title, tab.url, READING_FOLDER)) useUI.setState({ toast: tx('Okuma listesine eklendi.') });
}
