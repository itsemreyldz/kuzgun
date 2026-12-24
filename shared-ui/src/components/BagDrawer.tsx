// The offline bag: saved articles, with earlier copies of the same page kept.

import { tx, locale } from '../lib/lang';
import { useCallback, useEffect, useState } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { Article, DiffLine, SnapshotMeta } from '../lib/types';
import { sizeText } from '../lib/files';
import { hostOf } from '../lib/url';
import { Button, Drawer, Empty, IconButton, Modal } from './ui';
import { FolderIcon, TrashIcon } from './icons';

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};
const when = (ms: number) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

/** One entry per address; its copies newest first (the list arrives that way). */
export function byPage(copies: SnapshotMeta[]): [string, SnapshotMeta[]][] {
  const pages = new Map<string, SnapshotMeta[]>();
  for (const c of copies) pages.set(c.url, [...(pages.get(c.url) ?? []), c]);
  return [...pages];
}

function Reader({ article, onClose }: { article: Article; onClose: () => void }) {
  return (
    <Modal title={article.title || hostOf(article.url)} description={tx('{0} • {1} tarihli kopya', hostOf(article.url), when(article.saved_ms))} onClose={onClose} className="max-w-2xl">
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
          {tx('Kapat')}
        </Button>
      </div>
    </Modal>
  );
}

const MARKS = { added: 'border-accent bg-accent/15', removed: 'border-ghost bg-ghost/15 line-through', same: 'border-transparent text-ink-dim' };

/** The saved copy against the page as it is now. */
function Compare({ lines, onClose }: { lines: DiffLine[]; onClose: () => void }) {
  const count = (change: DiffLine['change']) => lines.filter((l) => l.change === change).length;
  const [added, removed] = [count('added'), count('removed')];
  const summary = added || removed ? tx('{0} satır eklenmiş, {1} satır kaldırılmış', added, removed) : tx('Sayfanın yazısı kaydedildiği günkü gibi.');
  return (
    <Modal title={tx('Kopya ile şimdiki sayfa')} description={summary} onClose={onClose} className="max-w-2xl">
      <ol className="mt-4 max-h-[60vh] space-y-1 overflow-y-auto text-[13px] leading-6">
        {lines.map((l, i) => (
          <li key={i} data-change={l.change} className={`border-l-2 px-3 ${MARKS[l.change]}`}>
            {l.change === 'added' ? '+ ' : l.change === 'removed' ? '− ' : ''}
            {l.text}
          </li>
        ))}
      </ol>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" onClick={onClose}>
          {tx('Kapat')}
        </Button>
      </div>
    </Modal>
  );
}

export default function BagDrawer() {
  const tab = useUI(activeTab);
  const [copies, setCopies] = useState<SnapshotMeta[]>([]);
  const [saving, setSaving] = useState(false);
  const [article, setArticle] = useState<Article | null>(null);
  const [compared, setCompared] = useState<DiffLine[] | null>(null);
  const reload = useCallback(() => void bridge.bagList().then(setCopies, complain), []);
  useEffect(reload, [reload]);
  const onPage = !!tab?.url?.startsWith('http');

  const save = async () => {
    setSaving(true);
    try {
      await bridge.bagSave(tab!.id);
      say(tx('Sayfa reklamsız haliyle çantaya kaydedildi.'));
      reload();
    } catch (e) {
      complain(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer title={tx('Çevrimdışı çanta')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="border-b border-line p-3">
        <Button variant="primary" className="w-full" disabled={!onPage || saving} aria-busy={saving} onClick={() => void save()}>
          {saving ? tx('Kaydediliyor…') : tx('Bu sayfayı çantaya kaydet')}
        </Button>
        <p className="mt-2 text-xs text-ink-dim">{tx('Yalnız yazı saklanır, şifreli olarak. Aynı sayfayı yeniden kaydederseniz eski kopyası da durur.')}</p>
        {copies.length > 0 && <p className="mt-1 text-xs text-ink-dim">{tx('{0} kopya bu bilgisayarda {1} yer tutuyor.', copies.length, sizeText(copies.reduce((sum, c) => sum + c.bytes, 0)))}</p>}
      </div>
      {copies.length > 0 && <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={tx('Kaydedilen sayfalar')}>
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
                    {tx('{0} kopyasını oku', when(c.saved_ms))}
                  </button>
                  <span className="shrink-0 text-[11px] text-ink-dim tabular-nums">{sizeText(c.bytes)}</span>
                  <Button
                    variant="quiet"
                    aria-label={tx('{0} kopyasını şimdiki sayfayla karşılaştır', when(c.saved_ms))}
                    title={tab?.url === url ? undefined : tx('Karşılaştırmak için önce bu sayfayı açın.')}
                    disabled={tab?.url !== url}
                    onClick={() => void bridge.bagCompare(tab!.id, c.id).then(setCompared, complain)}
                  >
                    {tx('Karşılaştır')}
                  </Button>
                  <IconButton label={tx('{0} kopyasını sil', c.title || hostOf(url))} onClick={() => void bridge.bagRemove(c.id).then(reload, complain)}>
                    <TrashIcon width={13} height={13} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>}
      {copies.length === 0 && <Empty icon={<FolderIcon width={24} height={24} />} title={tx('Henüz kaydedilmiş sayfa yok.')} />}
      {article && <Reader article={article} onClose={() => setArticle(null)} />}
      {compared && <Compare lines={compared} onClose={() => setCompared(null)} />}
    </Drawer>
  );
}
