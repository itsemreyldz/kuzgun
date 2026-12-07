// The offline bag: saved articles, with earlier copies of the same page kept.

import { useCallback, useEffect, useState } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { Article, SnapshotMeta } from '../lib/types';
import { hostOf } from '../lib/url';
import { Button, Drawer, IconButton, Modal } from './ui';
import { TrashIcon } from './icons';

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};
const when = (ms: number) => new Date(ms).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

/** One entry per address; its copies newest first (the list arrives that way). */
export function byPage(copies: SnapshotMeta[]): [string, SnapshotMeta[]][] {
  const pages = new Map<string, SnapshotMeta[]>();
  for (const c of copies) pages.set(c.url, [...(pages.get(c.url) ?? []), c]);
  return [...pages];
}

function Reader({ article, onClose }: { article: Article; onClose: () => void }) {
  return (
    <Modal title={article.title || hostOf(article.url)} description={`${hostOf(article.url)} • ${when(article.saved_ms)} tarihli kopya`} onClose={onClose} className="max-w-2xl">
      <article className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto text-[15px] leading-7">
        {article.blocks.map((b, i) =>
          /^h[1-4]$/.test(b.tag) ? (
            <h3 key={i} className="text-base font-semibold">
              {b.text}
            </h3>
          ) : b.tag === 'li' ? (
            <p key={i} className="pl-4">
              • {b.text}
            </p>
          ) : (
            <p key={i} className={b.tag === 'blockquote' ? 'border-l-2 border-accent pl-3 text-ink-dim' : ''}>
              {b.text}
            </p>
          ),
        )}
      </article>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" onClick={onClose}>
          Kapat
        </Button>
      </div>
    </Modal>
  );
}

export default function BagDrawer() {
  const tab = useUI(activeTab);
  const [copies, setCopies] = useState<SnapshotMeta[]>([]);
  const [article, setArticle] = useState<Article | null>(null);
  const reload = useCallback(() => void bridge.bagList().then(setCopies, complain), []);
  useEffect(reload, [reload]);
  const onPage = !!tab?.url?.startsWith('http');

  const save = async () => {
    try {
      await bridge.bagSave(tab!.id);
      say('Sayfa reklamsız haliyle çantaya kaydedildi.');
      reload();
    } catch (e) {
      complain(e);
    }
  };

  return (
    <Drawer title="Çevrimdışı çanta" onClose={() => useUI.getState().setPanel(null)}>
      <div className="border-b border-line p-3">
        <Button variant="primary" className="w-full" disabled={!onPage} onClick={() => void save()}>
          Bu sayfayı çantaya kaydet
        </Button>
        <p className="mt-2 text-xs text-ink-dim">Yalnız yazı saklanır, şifreli olarak. Aynı sayfayı yeniden kaydederseniz eski kopyası da durur.</p>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Kaydedilen sayfalar">
        {byPage(copies).map(([url, list]) => (
          <li key={url} className="border-b border-line px-4 py-2">
            <p className="truncate text-[13px] font-medium" title={url}>
              {list[0]!.title || hostOf(url)}
            </p>
            <p className="truncate text-xs text-ink-faint">{list[0]!.excerpt}</p>
            <ul className="mt-1">
              {list.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs text-ink-dim underline-offset-2 hover:underline"
                    onClick={() => void bridge.bagRead(c.id).then(setArticle, complain)}
                  >
                    {when(c.saved_ms)} kopyasını oku
                  </button>
                  <IconButton label={`${c.title || hostOf(url)} kopyasını sil`} onClick={() => void bridge.bagRemove(c.id).then(reload, complain)}>
                    <TrashIcon width={13} height={13} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </li>
        ))}
        {copies.length === 0 && <li className="p-4 text-[13px] text-ink-dim">Henüz kaydedilmiş sayfa yok.</li>}
      </ul>
      {article && <Reader article={article} onClose={() => setArticle(null)} />}
    </Drawer>
  );
}
