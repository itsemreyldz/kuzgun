import { useState, type MouseEvent } from 'react';
import { bookmarksBarOn, chipsOf } from '../lib/bookmarksBar';
import { tx } from '../lib/lang';
import type { Bookmark } from '../lib/types';
import { activeTab, useUI } from '../store';
import { openUrl } from './BookmarksDrawer';
import { Menu, type MenuItem } from './Menu';
import { IconButton } from './ui';
import { FolderIcon, PlusIcon } from './icons';

/** Whether the bar is shown in the workspace that is open. */
export function useBookmarksBarOn(): boolean {
  return useUI((s) => !!s.vault && bookmarksBarOn(s.vault.data.settings, s.space));
}

const chip =
  'flex h-6 max-w-44 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-ink-dim transition-colors duration-150 ease-[var(--kz-spring)] hover:bg-wash/[0.08] hover:text-ink';

/** The saved pages in one thin line under the toolbar. */
export function BookmarksBar() {
  const bookmarks = useUI((s) => s.vault?.data.bookmarks ?? []);
  const hasPage = useUI((s) => !!activeTab(s)?.url);
  const [menu, setMenu] = useState<{ label: string; x: number; y: number; items: MenuItem[] } | null>(null);
  const chips = chipsOf(bookmarks);

  const below = (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };

  const linkMenu = (b: Bookmark): MenuItem[] => {
    const s = useUI.getState();
    return [
      { label: tx('Aç'), run: () => openUrl(b.url) },
      { label: tx('Yeni sekmede aç'), run: () => s.newTab({ url: b.url }) },
      {
        label: tx('Düzenle'),
        run: () => {
          s.setPanel('bookmarks');
          s.setEditingBookmark(b.id);
        },
      },
      { label: tx('Sil'), separated: true, run: () => void s.removeBookmark(b.id) },
    ];
  };

  return (
    <div data-testid="bookmarks-bar" role="toolbar" aria-label={tx('Yer imleri çubuğu')} className="flex h-8 items-center gap-1 border-t border-line px-2">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {chips.length === 0 && <span className="px-1 text-xs text-ink-faint">{tx('Henüz yer imi yok: adres çubuğundaki ★ ile ekleyin.')}</span>}
        {chips.map((c) =>
          c.kind === 'link' ? (
            <button
              key={c.bookmark.id}
              type="button"
              title={c.bookmark.url}
              onClick={(e) => openUrl(c.bookmark.url, e)}
              onAuxClick={(e) => e.button === 1 && openUrl(c.bookmark.url, e)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ label: c.bookmark.title, x: e.clientX, y: e.clientY, items: linkMenu(c.bookmark) });
              }}
              className={chip}
            >
              <span aria-hidden="true" className="grid h-4 w-4 shrink-0 place-items-center rounded bg-wash/10 font-mono text-[10px] font-semibold text-ink">
                {[...(c.bookmark.title || c.bookmark.url)][0]?.toUpperCase()}
              </span>
              <span className="truncate">{c.bookmark.title || c.bookmark.url}</span>
            </button>
          ) : (
            <button
              key={`folder:${c.name}`}
              type="button"
              aria-haspopup="menu"
              onClick={(e) =>
                setMenu({
                  label: c.name,
                  ...below(e),
                  items: c.items.map((b) => ({ label: b.title || b.url, run: () => openUrl(b.url) })),
                })
              }
              className={chip}
            >
              <FolderIcon width={13} height={13} aria-hidden="true" />
              <span className="truncate">{c.name}</span>
            </button>
          ),
        )}
      </div>
      <IconButton label={tx('Bu sayfayı yer imlerine ekle')} disabled={!hasPage} onClick={() => void useUI.getState().bookmarkCurrent()} className="h-6 min-w-6">
        <PlusIcon width={14} height={14} />
      </IconButton>
      {menu && <Menu label={menu.label} at={{ x: menu.x, y: menu.y }} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
