// Under "this site cannot be reached": what can still be read. The copy of this very page, or else the bag.
import { useEffect, useState } from 'react';
import { errorText } from '../i18n';
import { bridge, toCmdError } from '../lib/bridge';
import { tx } from '../lib/lang';
import type { Article, SnapshotMeta } from '../lib/types';
import { useUI } from '../store';
import { SavedArticle, when } from './SavedArticle';
import { FolderIcon } from './icons';
import { Button } from './ui';

export default function SavedHere({ url }: { url: string }) {
  const [copies, setCopies] = useState<SnapshotMeta[]>([]);
  const [article, setArticle] = useState<Article | null>(null);
  useEffect(() => {
    let here = true;
    // Without an answer nothing is offered: the page above has said what matters.
    void bridge.bagList().then((list) => here && setCopies(list), () => {});
    return () => {
      here = false;
    };
  }, [url]);
  if (!copies.length) return null;
  // Newest first, as the list arrives.
  const same = copies.find((c) => c.url === url);
  const read = (id: string) =>
    bridge.bagRead(id).then(setArticle, (e: unknown) => {
      const err = toCmdError(e);
      useUI.getState().showToast(errorText(err.code, err.message));
    });
  return (
    <div className="kz-tray mt-5 flex items-center gap-3 px-3 py-2.5" data-testid="saved-here">
      <FolderIcon width={18} height={18} className="shrink-0 text-ink-dim" />
      <p className="min-w-0 flex-1 text-[13px]">{same ? tx('Bu sayfanın {0} tarihli kopyası çantanızda.', when(same.saved_ms)) : tx('Çantanızdaki kayıtlı sayfalar internetsiz de okunur.')}</p>
      <Button onClick={() => (same ? void read(same.id) : useUI.getState().setPanel('bag'))}>{same ? tx('Kopyayı oku') : tx('Çantayı aç')}</Button>
      {article && <SavedArticle article={article} onClose={() => setArticle(null)} />}
    </div>
  );
}
