import { tx, mark } from '../lib/lang';
import { AMBIENTS } from '../lib/ambient';
import { CONTAINERS } from '../lib/containers';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { PRESETS } from '../lib/color';
import { matches } from '../lib/suggest';
import { TAGS } from '../lib/tags';
import { GHOST_SPACE, SPACES } from '../lib/spaces';
import { shortUrl } from '../lib/telemetry';
import { openUrl } from './BookmarksDrawer';
import { openRing } from './RadialCommandRing';
import { Kbd, useDialogFocus } from './ui';

export interface PaletteItem {
  id: string;
  group: 'Açık sekmeler' | 'Yer imleri' | 'Geçmiş' | 'Kasa' | 'Komutlar' | 'Tema';
  title: string;
  detail?: string;
  keys?: string;
  run: () => void;
}

const LIMIT_PER_GROUP = 6;

/** Everything the palette can search: tabs, bookmarks, history, commands, themes. */
export function paletteItems(): PaletteItem[] {
  const s = useUI.getState();
  const data = s.vault?.data;
  const tab = activeTab(s);
  const items: PaletteItem[] = [];

  for (const t of s.tabs) {
    items.push({ id: `tab:${t.id}`, group: mark('Açık sekmeler'), title: t.title, detail: t.url ? shortUrl(t.url) : undefined, run: () => s.selectTab(t.id) });
  }
  for (const b of data?.bookmarks ?? []) {
    items.push({ id: `bm:${b.id}`, group: mark('Yer imleri'), title: b.title, detail: shortUrl(b.url), run: () => openUrl(b.url) });
  }
  for (const h of data?.history ?? []) {
    items.push({ id: `h:${h.url}`, group: mark('Geçmiş'), title: h.title || shortUrl(h.url), detail: shortUrl(h.url), run: () => openUrl(h.url) });
  }

  const cmd = (title: string, run: () => void, keys?: string) => items.push({ id: `cmd:${title}`, group: mark('Komutlar'), title, keys, run });
  cmd(tx('Yeni sekme'), () => s.runShortcut('new_tab'), 'Ctrl T');
  cmd(tx('Yeni gizli sekme'), () => s.runShortcut('new_private_tab'), tx('Ctrl ⇧ N'));
  if (tab) {
    cmd(tx('Sekmeyi kapat'), () => s.closeTab(tab.id), 'Ctrl W');
    cmd(tab.pinned ? tx('Sekmenin sabitlemesini kaldır') : tx('Sekmeyi sabitle'), () => s.togglePin(tab.id));
    for (const tag of TAGS) cmd(tx('Sekme etiketi: {0}', tag.label), () => s.setTag(tab.id, tag.id));
    if (tab.tag) cmd(tx('Sekme etiketini kaldır'), () => s.setTag(tab.id, null));
  }
  if (tab?.url) {
    cmd(tx('Sayfayı yenile'), () => void s.pageAction('reload'), 'Ctrl R');
    cmd(tx('Yer imi ekle'), () => void s.bookmarkCurrent(), 'Ctrl D');
    cmd(tx('Sekme süpürgesi (bu konudaki diğer sekmeleri kapat)'), () => s.openSweep(tab.id));
    if (!tab.isPrivate) cmd(tx('Bu sayfayı Hızlı Dok’a ekle'), () => void s.pinToDock(tab.id));
  }
  cmd(tx('Adres çubuğuna git'), () => s.focusAddress(), 'Ctrl L');
  for (const space of [...SPACES, GHOST_SPACE]) {
    if (space.id !== s.space) cmd(tx('Çalışma alanına geç: {0}', space.label), () => s.switchSpace(space.id));
  }
  cmd(tx('Mini mod'), () => s.setMini(true));
  for (const c of CONTAINERS) cmd(c.id === 'temp' ? tx('Geçici sekme aç') : tx('{0} konteynerinde sekme aç', c.label), () => void s.newTab({ container: c.id }));
  for (const mode of AMBIENTS) {
    if (mode.id !== s.ambient) cmd(tx('Ortam modu: {0}', mode.label), () => s.setAmbient(mode.id));
  }
  cmd(s.split.enabled ? tx('Bölünmüş görünümü kapat') : tx('Bölünmüş görünüm'), () => s.toggleSplit());
  cmd(tx('Yer imlerini aç'), () => s.setPanel('bookmarks'), 'Ctrl B');
  cmd(tx('Geçmişi aç'), () => s.setPanel('history'), 'Ctrl H');
  cmd(tx('İndirmeleri aç'), () => s.setPanel('downloads'), 'Ctrl J');
  cmd(tx('Parolalar'), () => s.setPanel('passwords'));
  cmd(tx('Notlar, kartlar, belgeler'), () => s.setPanel('records'));
  cmd(tx('Hassas bilgileri gizle (metin temizleyici)'), () => s.openTool({ kind: 'redact' }));
  if (tab?.url) {
    cmd(tx('Ana sayfaya dön'), () => s.goHome(tab.id));
    cmd(tab.muted ? tx('Sekmenin sesini aç') : tx('Sekmeyi sessize al'), () => s.toggleMute(tab.id));
  }
  cmd(tx('Sayfa araçları (okuma, yazı, video, gizlenen öğeler)'), () => s.setPanel('page'));
  cmd(tx('Yerel yardımcı (özet, çeviri, soru, altyazı, sesli komut)'), () => s.setPanel('ai'));
  cmd(tx('Medya (çalanlar, kaydet, sesli dinle)'), () => s.setPanel('media'));
  cmd(tx('Dosya istasyonu (PDF, görsel, ses dönüştürme)'), () => s.setPanel('station'));
  cmd(tx('Sepet (topla ve sürükle)'), () => s.setPanel('basket'));
  cmd(tx('Çevrimdışı çanta (sayfayı sakla, eski kopyaları oku)'), () => s.setPanel('bag'));
  cmd(tx('Yerel hafıza (okuduklarınızda arayın)'), () => s.setPanel('memory'));
  cmd(tx('Sayfa ajanı'), () => s.setPanel('agent'));
  cmd(tx('Takip ve makrolar (fiyat gözcüsü, çoklu sayfa)'), () => s.setPanel('auto'));
  s.vault?.data.macros.forEach((m, i) => cmd(tx('Makro: {0}', m.name), () => s.runMacro(i), i < 9 ? `Alt ⇧ ${i + 1}` : undefined));
  cmd(tx('Panodaki biçimi temizle'), () => void s.plainClipboard());
  cmd(tx('Kapatılan sekmeyi geri aç'), () => s.reopenTab(), tx('Ctrl ⇧ T'));
  if (tab?.url) {
    const modes = s.pageModes[tab.id] ?? {};
    cmd(modes.contents ? tx('İçindekiler menüsünü kapat') : tx('İçindekiler menüsünü aç'), () => void s.setPageMode('contents', !modes.contents));
    cmd(modes.ruler ? tx('Okuma perdesini kapat') : tx('Okuma perdesini aç'), () => void s.setPageMode('ruler', !modes.ruler));
    cmd(modes.cinema ? tx('Sinema perdesini kapat') : tx('Sinema perdesini aç'), () => void s.setPageMode('cinema', !modes.cinema));
  }
  cmd(tx('Cihaz Eşitleme'), () => s.setPanel('sync'));
  cmd(tx('Eklentiler'), () => s.setPanel('extensions'));
  cmd(tx('Yerleşik eklentiler'), () => s.setPanel('addons'));
  cmd(tx('Ayarlar'), () => s.openSettings());
  cmd(tx('Çalışma tuvali'), () => s.openCanvas());
  cmd(tx('Stüdyo'), () => s.openStudio());
  cmd(tx('Sistem Durumu'), () => s.openHealth());
  cmd(tx('Kalkan denetimi'), () => s.setShieldOpen(true));
  cmd(tx('X-Ray aç/kapat'), () => s.toggleXray());
  if (tab?.url) {
    cmd(tab.dark ? tx('Gece modunu kapat') : tx('Gece modunu aç'), () => void s.toggleForceDark(), 'Alt D');
    cmd(tx('Ekrandaki alandan metin oku'), () => void s.readArea(), 'Alt S');
    cmd(tx('QR kod ile aktar'), () => void s.showQr(), 'Alt Q');
  cmd(tx('Telefona dosya veya metin gönder'), () => s.openTool({ kind: 'phone' }));
  cmd(tx('Karşılaştırma tahtası'), () => s.openTool({ kind: 'compare' }));
    cmd(tx('Sihirli mercek (alanı seçip çevir)'), () => void s.readArea(true));
    cmd(tx('Sahte kimlikle formu doldur'), () => void s.fillPersona());
    cmd(tx('Kayıt formunu takma kimlikle doldur'), () => void s.fillAlias());
    cmd(tx('Temiz paylaş (alıntı görseli, temiz bağlantı)'), () => void s.shareSelection());
    cmd(tx('Ekran görüntüsü: görünen alan'), () => void s.screenshot(false));
    cmd(tx('Ekran görüntüsü: tüm sayfa'), () => void s.screenshot(true));
  }
  cmd(tx('Yeni Donanım Profili Üret'), () => s.openTool({ kind: 'rotate' }));
  cmd(tx('@kuzgun.invalid Geçici E-Posta Üret'), () => s.openTool({ kind: 'email' }));
  cmd(tx('Başka tarayıcıdan geçiş (yer imi, sekme, parola)'), () => s.openTool({ kind: 'import' }));
  cmd(s.pulse.manual ? tx('Oyun Modunu kapat') : tx('Oyun Modunu aç'), () => void s.toggleGameMode());
  cmd(tx('Sayfayı özetle'), () => void s.summarize());
  cmd(tx('Okuma görünümü'), () => s.toggleReading());
  if (s.restore) cmd(tx('Oturumu Geri Yükle'), () => s.restoreSession());
  cmd(tx('Komut halkası'), () => openRing());
  cmd(tx('Tema Stüdyosu'), () => s.setThemeOpen(true));
  cmd(tx('Geçmişi temizle'), () => void s.clearHistory());
  cmd(tx('Oturumu Temizle'), () => s.setClearOpen(true));
  cmd(tx('Güncellemeleri denetle'), () => void s.checkUpdates());
  cmd(tx('Panik ekranı (bellekten sil)'), () => void s.setGhost(true), tx('Ctrl ⇧ X'));
  cmd(tx('Kasayı kilitle'), () => void s.lock());

  if (data) {
    for (const p of PRESETS) {
      items.push({
        id: `theme:${p.name}`,
        group: mark('Tema'),
        title: tx('Tema: {0}', p.name),
        run: () => void s.saveTheme({ ...data.theme, accent: p.accent, ghost_accent: p.ghost }),
      });
    }
  }
  return items;
}

/** With no query: open tabs and commands. With one: every source, a few rows each. */
export function searchPalette(items: PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim();
  if (!q) return items.filter((i) => i.group === 'Açık sekmeler' || i.group === 'Komutlar');
  const used = new Map<string, number>();
  return items.filter((i) => {
    if (!matches(q, i.title, i.detail ?? '', tx(i.group))) return false;
    const n = (used.get(i.group) ?? 0) + 1;
    used.set(i.group, n);
    return n <= LIMIT_PER_GROUP;
  });
}

export function CommandPalette() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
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
  const results = useMemo(() => searchPalette([...all, ...logins], query), [all, logins, query]);

  useEffect(() => {
    box.current?.querySelector(`#palette-${index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    item.run();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setIndex((i) => (i + 1) % Math.max(1, results.length));
    else if (e.key === 'ArrowUp') setIndex((i) => (i - 1 + results.length) % Math.max(1, results.length));
    else if (e.key === 'Enter') run(results[index]);
    else return;
    e.preventDefault();
  };

  return (
    <div className="kz-fade fixed inset-0 z-[55] flex justify-center bg-black/60 px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={tx('Komut paleti')} className="glass kz-pop flex h-fit max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg shadow-2xl">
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
            setIndex(0);
          }}
          onKeyDown={onKey}
          className="h-12 shrink-0 border-b border-line bg-transparent px-4 text-sm outline-none placeholder:text-ink-faint"
        />
        <ul id="palette-list" role="listbox" aria-label={tx('Sonuçlar')} className="min-h-0 flex-1 overflow-y-auto p-1">
          {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-dim">{tx('Eşleşen sonuç yok.')}</li>}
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
                onMouseMove={() => index !== i && setIndex(i)}
                className={`flex min-h-8 cursor-pointer items-center gap-3 rounded-md px-2.5 text-[13px] ${i === index ? 'bg-white/[0.09]' : ''}`}
              >
                <span className="min-w-0 truncate">{item.title}</span>
                <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-ink-faint">{item.detail}</span>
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
