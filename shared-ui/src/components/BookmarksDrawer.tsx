import { folderTitle } from '../lib/reading';
import { tx } from '../lib/lang';
import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { activeTab, useUI } from '../store';
import { useKept, useReturn } from '../lib/places';
import { matches } from '../lib/suggest';
import { shortUrl } from '../lib/telemetry';
import { bridge } from '../lib/bridge';
import { pngBlob, toCover } from '../lib/cover';
import { panes } from '../lib/panes';
import type { Bookmark } from '../lib/types';
import { Button, Drawer, Empty, Field, IconButton, inputClass } from './ui';
import { Monogram } from './Monogram';
import { CloseIcon, EditIcon, FolderIcon, GridIcon, PlusIcon, StarIcon } from './icons';

/** Open in the current tab; Ctrl/⌘-click or middle click opens a new one. */
export function openUrl(url: string, e?: MouseEvent) {
  const s = useUI.getState();
  const tab = activeTab(s);
  if (!tab || e?.ctrlKey || e?.metaKey || e?.button === 1) s.newTab({ url });
  else void s.navigate(tab.id, url);
  s.setPanel(null);
}

function EditForm({ bookmark, folders }: { bookmark: Bookmark; folders: string[] }) {
  const [title, setTitle] = useState(bookmark.title);
  const [url, setUrl] = useState(bookmark.url);
  const [folder, setFolder] = useState(bookmark.folder);
  const [note, setNote] = useState(bookmark.note ?? '');
  const [cover, setCover] = useState(bookmark.cover ?? '');
  const page = useUI(activeTab);
  const done = () => useUI.getState().setEditingBookmark(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const s = useUI.getState();
    if (!(await s.updateBookmark(bookmark.id, title, url, folder))) return;
    const changed = note.trim() !== (bookmark.note ?? '') || cover !== (bookmark.cover ?? '');
    if (!changed || (await s.describeBookmark(bookmark.id, note, cover))) done();
  };

  const fromPicture = async (source: () => Promise<Blob>) => {
    try {
      setCover(await toCover(await source()));
    } catch {
      useUI.getState().showToast(tx('Kapak görseli hazırlanamadı.'));
    }
  };

  return (
    <form onSubmit={save} className="space-y-2 rounded-md border border-line-strong bg-obsidian p-3" aria-label={tx('Yer imini düzenle')}>
      <Field label={tx('Başlık')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
      <Field label={tx('Adres')} value={url} onChange={(e) => setUrl(e.target.value)} />
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {tx('Klasör')}
        <select value={folder} onChange={(e) => setFolder(e.target.value)} className={inputClass}>
          <option value="">{tx('Klasörsüz')}</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {folderTitle(f)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {tx('Not')}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className={`${inputClass} h-auto py-1.5`} />
      </label>
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium">{tx('Kart kapağı')}</p>
        {cover && <img src={cover} alt={tx('Seçilen kapak')} className="aspect-[8/5] w-40 rounded-md border border-line object-cover" />}
        <div className="flex flex-wrap gap-1.5">
          <Button
            disabled={page?.url !== bookmark.url}
            title={tx('Yer imi şu an açık sayfaysa kullanılabilir')}
            onClick={() =>
              void fromPicture(async () => {
                await panes.whenShown();
                return pngBlob(await bridge.paneScreenshot(page!.id, false));
              })
            }
          >
            {tx('Sayfanın görüntüsünü kullan')}
          </Button>
          <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-line-strong px-3 text-[13px] hover:bg-wash/[0.08]">
            {tx('Resim seç')}
            <input
              type="file"
              accept="image/*"
              aria-label={tx('Kapak resmi seç')}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void fromPicture(async () => file);
                e.target.value = '';
              }}
            />
          </label>
          {cover && (
            <Button variant="quiet" onClick={() => setCover('')}>
              {tx('Kapağı kaldır')}
            </Button>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={done}>
          {tx('Vazgeç')}
        </Button>
        <Button type="submit" variant="primary" disabled={!url.trim()}>
          {tx('Kaydet')}
        </Button>
      </div>
    </form>
  );
}

function FolderHeader({ name, count }: { name: string; count: number }) {
  const [renaming, setRenaming] = useState<string | null>(null);

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (renaming !== null && (await useUI.getState().renameFolder(name, renaming))) setRenaming(null);
  };

  if (renaming !== null) {
    return (
      <form onSubmit={rename} className="flex gap-1 px-2 py-1">
        <input
          aria-label={tx('{0} klasörünün yeni adı', name)}
          value={renaming}
          maxLength={60}
          autoFocus
          onChange={(e) => setRenaming(e.target.value)}
          className={inputClass}
        />
        <Button type="submit" variant="primary" disabled={!renaming.trim()}>
          {tx('Adlandır')}
        </Button>
        <Button variant="quiet" onClick={() => setRenaming(null)}>
          {tx('Vazgeç')}
        </Button>
      </form>
    );
  }
  return (
    <div className="group flex items-center gap-2 px-2 pt-3">
      <FolderIcon width={13} height={13} className="text-ink-faint" />
      <h3 className="kz-list-heading flex-1 truncate text-ink-dim">
        {folderTitle(name)} • {count}
      </h3>
      <IconButton label={tx('{0} klasörünü yeniden adlandır', name)} onClick={() => setRenaming(name)} className="h-6 min-w-6">
        <EditIcon width={13} height={13} />
      </IconButton>
      <IconButton
        label={tx('{0} klasörünü sil (yer imleri korunur)', name)}
        onClick={() => void useUI.getState().removeFolder(name)}
        className="h-6 min-w-6"
      >
        <CloseIcon width={13} height={13} />
      </IconButton>
    </div>
  );
}

/** The same bookmarks as picture cards; folders are the collections. */
function Cards({ items, folders, editing }: { items: Bookmark[]; folders: string[]; editing: string | null }) {
  return (
    <ul className="grid grid-cols-2 gap-2 p-2">
      {items.map((b) =>
        editing === b.id ? (
          <li key={b.id} className="col-span-2">
            <EditForm bookmark={b} folders={folders} />
          </li>
        ) : (
          <li key={b.id} data-row={b.id} className="relative overflow-hidden rounded-lg border border-line bg-surface hover:border-line-strong">
            <button type="button" onClick={(e) => openUrl(b.url, e)} onAuxClick={(e) => openUrl(b.url, e)} className="block w-full cursor-pointer text-left">
              {b.cover ? (
                <img src={b.cover} alt="" className="aspect-[8/5] w-full object-cover" />
              ) : (
                <Monogram site={b} className="aspect-[8/5] w-full text-2xl" />
              )}
              <span className="block truncate px-2 pt-1.5 text-[13px]">{b.title}</span>
              <span className="mx-2 mb-1.5 line-clamp-2 min-h-[1.9rem] [overflow-wrap:anywhere] text-[11px] text-ink-dim">{b.note || shortUrl(b.url)}</span>
            </button>
            <IconButton
              label={tx('{0} yer imini düzenle', b.title)}
              onClick={() => useUI.getState().setEditingBookmark(b.id)}
              className="absolute right-1 top-1 h-6 min-w-6 bg-obsidian/80"
            >
              <EditIcon width={13} height={13} />
            </IconButton>
          </li>
        ),
      )}
    </ul>
  );
}

/** Folders, search, edit and delete. Everything lives in the encrypted vault. */
export function BookmarksDrawer() {
  const data = useUI((s) => s.vault?.data);
  const editing = useUI((s) => s.editingBookmark);
  const tab = useUI(activeTab);
  const [query, setQuery] = useKept('bookmarks', 'query', '');
  const [folderName, setFolderName] = useState<string | null>(null);
  const [cards, setCards] = useKept('bookmarks', 'cards', false);
  const list = useRef<HTMLDivElement>(null);
  useReturn('bookmarks', list);

  const bookmarks = data?.bookmarks ?? [];
  const folders = data?.folders ?? [];
  const found = query.trim() ? bookmarks.filter((b) => matches(query, b.title, b.url, b.folder)) : bookmarks;
  const groups = ['', ...folders]
    .map((name) => ({ name, items: found.filter((b) => (folders.includes(b.folder) ? b.folder : '') === name) }))
    .filter((g) => g.items.length > 0 || (g.name && !query.trim()));

  const addFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (folderName?.trim() && (await useUI.getState().createFolder(folderName))) setFolderName(null);
  };

  return (
    <Drawer
      title={tx('Yer imleri')}
      onClose={() => useUI.getState().setPanel(null)}
      actions={
        <>
          <IconButton label={tx('Bu sayfayı yer imlerine ekle')} disabled={!tab?.url} onClick={() => void useUI.getState().bookmarkCurrent()}>
            <PlusIcon width={16} height={16} />
          </IconButton>
          <IconButton label={tx('Kart görünümü')} pressed={cards} onClick={() => setCards(!cards)}>
            <GridIcon width={16} height={16} />
          </IconButton>
          <IconButton label={tx('Yeni klasör')} onClick={() => setFolderName('')}>
            <FolderIcon width={16} height={16} />
          </IconButton>
        </>
      }
    >
      <div className="space-y-2 border-b border-line p-3">
        <input
          type="search"
          data-autofocus
          aria-label={tx('Yer imlerinde ara')}
          placeholder={tx('Yer imlerinde ara')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={inputClass}
        />
        {folderName !== null && (
          <form onSubmit={addFolder} className="flex gap-1">
            <input
              aria-label={tx('Klasör adı')}
              placeholder={tx('Klasör adı')}
              value={folderName}
              maxLength={60}
              autoFocus
              onChange={(e) => setFolderName(e.target.value)}
              className={inputClass}
            />
            <Button type="submit" variant="primary" disabled={!folderName.trim()}>
              {tx('Oluştur')}
            </Button>
          </form>
        )}
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {groups.length === 0 ? (
          <Empty icon={<StarIcon width={24} height={24} />} title={query ? tx('Eşleşen yer imi yok') : tx('Henüz yer imi yok')}>
            {query ? tx('Farklı bir arama deneyin.') : tx('Adres çubuğundaki yıldıza veya Ctrl+D’ye basın. Yer imleri kasanızda şifreli saklanır.')}
          </Empty>
        ) : (
          groups.map((g) => (
            <section key={g.name || 'root'} aria-label={g.name ? folderTitle(g.name) : tx('Klasörsüz yer imleri')}>
              {g.name && <FolderHeader name={g.name} count={g.items.length} />}
              {cards ? <Cards items={g.items} folders={folders} editing={editing} /> : <ul>
                {g.items.map((b) => (
                  <li key={b.id} data-row={b.id} className="rounded-[10px]">
                    {editing === b.id ? (
                      <EditForm bookmark={b} folders={folders} />
                    ) : (
                      <div className="kz-menu-row group flex items-center rounded-[10px] hover:bg-wash/[0.05]">
                        <button
                          type="button"
                          onClick={(e) => openUrl(b.url, e)}
                          onAuxClick={(e) => openUrl(b.url, e)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-left"
                        >
                          <Monogram site={b} className="h-7 w-7 rounded-lg text-[13px]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px]">{b.title}</span>
                            <span className="block truncate text-xs text-ink-faint">{shortUrl(b.url)}</span>
                          </span>
                        </button>
                        <IconButton label={tx('{0} yer imini düzenle', b.title)} onClick={() => useUI.getState().setEditingBookmark(b.id)} className="h-7 min-w-7">
                          <EditIcon width={14} height={14} />
                        </IconButton>
                        <IconButton label={tx('{0} yer imini sil', b.title)} onClick={() => void useUI.getState().removeBookmark(b.id)} className="mr-1 h-7 min-w-7">
                          <CloseIcon width={14} height={14} />
                        </IconButton>
                      </div>
                    )}
                  </li>
                ))}
              </ul>}
            </section>
          ))
        )}
      </div>
    </Drawer>
  );
}
