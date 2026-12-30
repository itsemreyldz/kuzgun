import { handMoved } from '../lib/useMenuKeys';
import { SearchIcon } from './icons';
import { tx, mark } from '../lib/lang';
import { AMBIENTS } from '../lib/ambient';
import { CONTAINERS } from '../lib/containers';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { PRESETS } from '../lib/color';
import { EXAMPLE, firstChoice, searchPalette, type PaletteRow } from '../lib/palette';
import { isOn, isReady, runAction } from '../features/actions/run';
import { ACTIONS, keysOf, sayOf, wordsOf, type ActionId } from '../lib/actionList';
import { isPlain, wearPlainLykia } from '../features/appearance/PlainLykia';
import { TAGS } from '../lib/tags';
import { GHOST_SPACE, SPACES } from '../lib/spaces';
import { shortUrl } from '../lib/telemetry';
import { openUrl } from './BookmarksDrawer';
import { sendTabToDevice } from '../features/mesh/drop';
import { Kbd, useDialogFocus } from './ui';

export { searchPalette };

export interface PaletteItem extends PaletteRow {
  run: () => void;
}

/** Everything the palette can search: tabs, bookmarks, history, commands, themes. */
export function paletteItems(): PaletteItem[] {
  const s = useUI.getState();
  const data = s.vault?.data;
  const tab = activeTab(s);
  const items: PaletteItem[] = [];

  for (const t of s.tabs) {
    if (t.isPrivate && !tab?.isPrivate) continue;
    items.push({ id: `tab:${t.id}`, group: mark('Açık sekmeler'), title: t.title, detail: t.url ? shortUrl(t.url) : undefined, run: () => s.selectTab(t.id) });
  }
  for (const b of data?.bookmarks ?? []) {
    items.push({ id: `bm:${b.id}`, group: mark('Yer imleri'), title: b.title, detail: shortUrl(b.url), run: () => openUrl(b.url) });
  }
  for (const h of data?.history ?? []) {
    items.push({ id: `h:${h.url}`, group: mark('Geçmiş'), title: h.title || shortUrl(h.url), detail: shortUrl(h.url), run: () => openUrl(h.url) });
  }

  const cmd = (title: string, run: () => void, keys?: string, more?: Pick<PaletteRow, 'words' | 'danger'>) => items.push({ id: `cmd:${title}`, group: mark('Komutlar'), title, keys, run, ...more });
  const act = (...ids: ActionId[]) => {
    for (const id of ids) if (isReady(id, s)) cmd(tx(sayOf(id, isOn(id, s))), () => runAction(id), keysOf(id), { words: `${tx(ACTIONS[id].name)}, ${wordsOf(id)}`, danger: ACTIONS[id].danger });
  };
  act('new_tab', 'private', 'reopen', 'find', 'print', 'zoom_in', 'zoom_out', 'zoom_reset');
  if (tab) {
    if (/^https?:/i.test(tab.url) && !tab.isPrivate) cmd(tx('Sekmeyi diğer cihaza gönder'), () => void sendTabToDevice(tab.url, tab.title));
    cmd(tx('Sekmeyi kapat'), () => s.closeTab(tab.id), 'Ctrl+W');
    cmd(tab.pinned ? tx('Sekmenin sabitlemesini kaldır') : tx('Sekmeyi sabitle'), () => s.togglePin(tab.id));
  }
  if (tab?.url) {
    cmd(tx('Sayfayı yenile'), () => void s.pageAction('reload'), 'Ctrl+R');
    cmd(tx('Yer imi ekle'), () => void s.bookmarkCurrent(), 'Ctrl+D');
    cmd(tx('Sekme süpürgesi (bu konudaki diğer sekmeleri kapat)'), () => s.openSweep(tab.id));
    if (!tab.isPrivate) cmd(tx('Bu sayfayı Hızlı Dok’a ekle'), () => void s.pinToDock(tab.id));
  }
  cmd(tx('Adres çubuğuna git'), () => s.focusAddress(), 'Ctrl+L');
  for (const space of [...SPACES, GHOST_SPACE]) {
    if (space.id !== s.space) cmd(tx('Çalışma alanına geç: {0}', space.label), () => s.switchSpace(space.id));
  }
  act('player', 'mini');
  for (const c of CONTAINERS) cmd(c.id === 'temp' ? tx('Geçici sekme aç') : tx('{0} konteynerinde sekme aç', c.label), () => void s.newTab({ container: c.id }));
  for (const mode of AMBIENTS) {
    if (mode.id !== s.ambient) cmd(tx('Ortam modu: {0}', mode.label), () => s.setAmbient(mode.id));
  }
  if (data && !isPlain(data.settings)) cmd(tx('Sade Lykia düzenini uygula'), () => void wearPlainLykia());
  act('split', 'calm', 'bookmarks', 'bookmarks_bar', 'history', 'downloads', 'sessions', 'duplicates', 'passwords', 'records', 'redact');
  if (tab?.url) {
    cmd(tx('Ana sayfaya dön'), () => s.goHome(tab.id));
    cmd(tab.muted ? tx('Sekmenin sesini aç') : tx('Sekmeyi sessize al'), () => s.toggleMute(tab.id));
  }
  act('page_tools', 'ai', 'media', 'hush', 'find_sound', 'station', 'basket', 'bag', 'memory', 'agent', 'auto');
  s.vault?.data.macros.forEach((m, i) => cmd(tx('Makro: {0}', m.name), () => s.runMacro(i), i < 9 ? `Alt+Shift+${i + 1}` : undefined));
  act('open_copied', 'plain');
  if (tab?.url) {
    const modes = s.pageModes[tab.id] ?? {};
    cmd(modes.contents ? tx('İçindekiler menüsünü kapat') : tx('İçindekiler menüsünü aç'), () => void s.setPageMode('contents', !modes.contents));
    cmd(modes.ruler ? tx('Okuma perdesini kapat') : tx('Okuma perdesini aç'), () => void s.setPageMode('ruler', !modes.ruler));
    cmd(modes.cinema ? tx('Sinema perdesini kapat') : tx('Sinema perdesini aç'), () => void s.setPageMode('cinema', !modes.cinema));
  }
  act('sync', 'extensions', 'addons', 'settings', 'canvas', 'studio', 'health', 'overview', 'shield', 'xray', 'dark', 'read_area', 'qr', 'phone', 'compare');
  act('lens', 'translate_selection', 'persona', 'alias', 'copy_clean', 'share', 'screenshot', 'screenshot_region', 'screenshot_full', 'video_frame', 'identity', 'email', 'import', 'game', 'summarize', 'reading');
  if (s.restore) cmd(tx('Oturumu Geri Yükle'), () => s.restoreSession());
  act('ring', 'theme', 'clear_history', 'clear', 'updates', 'ghost', 'lock', 'guest');
  if (tab) {
    for (const tag of TAGS) cmd(tx('Sekme etiketi: {0}', tag.label), () => s.setTag(tab.id, tag.id));
    if (tab.tag) cmd(tx('Sekme etiketini kaldır'), () => s.setTag(tab.id, null));
  }

  if (data) {
    for (const p of PRESETS) {
      items.push({
        id: `theme:${p.name}`,
        group: mark('Tema'),
        title: tx('Tema: {0}', p.name),
        run: () => void s.saveTheme({ ...data.theme, accent_auto: false, accent: p.accent, ghost_accent: p.ghost }),
      });
    }
  }
  return items;
}

/** Where there are no native pages the palette is drawn inside the window. */
export function CommandPaletteInPage() {
  const [query, setQuery] = useState('');
  const [chosen, setIndex] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => useUI.getState().setPalette(false);
  useDialogFocus(box, close);

  // Snapshot at open time: the list must not shift under the cursor.
  const all = useMemo(paletteItems, []);
  // Saved logins by name only; secrets stay in the core.
  const [logins, setLogins] = useState<PaletteItem[]>([]);
  useEffect(() => {
    void bridge.passwordsList('').then(
      (found) =>
        setLogins(
          found.map((m) => ({
            id: `login:${m.id}`,
            group: mark('Kasa'),
            title: m.title || m.url,
            detail: m.username,
            run: () => useUI.getState().setPanel('passwords'),
          })),
        ),
      () => {},
    );
  }, []);
  const [settings, setSettings] = useState<PaletteItem[]>([]);
  useEffect(() => void import('../features/settings/found').then((m) => setSettings(m.settingItems())), []);
  const results = useMemo(() => searchPalette([...all, ...logins, ...settings], query), [all, logins, settings, query]);
  const index = chosen ?? firstChoice(results);

  useEffect(() => {
    box.current?.querySelector(`#palette-${index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    item.run();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') setIndex((index + 1) % Math.max(1, results.length));
    else if (e.key === 'ArrowUp') setIndex((Math.max(index, 0) - 1 + results.length) % Math.max(1, results.length));
    else if (e.key === 'Enter') run(results[index]);
    else return;
    e.preventDefault();
  };

  return (
    <div className="kz-fade fixed inset-0 z-[55] flex justify-center bg-[var(--kz-shade)] px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={tx('Komut paleti')} className="glass kz-palette kz-pop relative flex h-fit max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg shadow-2xl">
        <SearchIcon width={18} height={18} aria-hidden="true" className="kz-query-icon" />
        <input
          data-autofocus
          role="combobox"
          aria-label={tx('Sekme, yer imi, geçmiş veya komut ara')}
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={results[index] ? `palette-${index}` : undefined}
          placeholder={tx('Sekme, yer imi, geçmiş veya komut ara…')}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(null);
          }}
          onKeyDown={onKey}
          className="h-12 shrink-0 border-b border-line bg-transparent pr-4 pl-11 text-sm outline-none placeholder:text-ink-faint"
        />
        <ul id="palette-list" role="listbox" aria-label={tx('Sonuçlar')} className="min-h-0 flex-1 overflow-y-auto p-1">
          {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-dim"><p>{tx('Eşleşen sonuç yok.')}</p><p className="mt-1">{tx(EXAMPLE)}</p></li>}
          {results.map((item, i) => (
            <li key={item.id} role="presentation">
              {item.group !== results[i - 1]?.group && (
                <p className="telemetry px-2.5 pb-1 pt-2 text-ink-faint" aria-hidden="true">
                  {tx(item.group)}
                </p>
              )}
              <div
                id={`palette-${i}`}
                role="option"
                aria-selected={i === index}
                onClick={() => run(item)}
                onMouseMove={(e) => index !== i && handMoved(e) && setIndex(i)}
                className={`flex min-h-8 cursor-pointer items-center gap-3 rounded-md px-2.5 text-[13px] ${i === index ? 'bg-wash/[0.09]' : ''}`}
              >
                <span className="min-w-0 truncate">{item.title}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-faint">{item.detail}</span>
                {item.keys && <Kbd>{item.keys}</Kbd>}
              </div>
            </li>
          ))}
        </ul>
        <p className="flex shrink-0 gap-3 border-t border-line px-3 py-1.5 text-[11px] text-ink-faint">
          <span>
            <Kbd>↑↓</Kbd>{' '}{tx('gez')}
          </span>
          <span>
            <Kbd>{tx('Enter')}</Kbd>{' '}{tx('çalıştır')}
          </span>
          <span>
            <Kbd>{tx('Esc')}</Kbd>{' '}{tx('kapat')}
          </span>
        </p>
      </div>
    </div>
  );
}
