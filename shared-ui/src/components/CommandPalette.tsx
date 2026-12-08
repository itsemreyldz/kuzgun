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
    items.push({ id: `tab:${t.id}`, group: 'Açık sekmeler', title: t.title, detail: t.url ? shortUrl(t.url) : undefined, run: () => s.selectTab(t.id) });
  }
  for (const b of data?.bookmarks ?? []) {
    items.push({ id: `bm:${b.id}`, group: 'Yer imleri', title: b.title, detail: shortUrl(b.url), run: () => openUrl(b.url) });
  }
  for (const h of data?.history ?? []) {
    items.push({ id: `h:${h.url}`, group: 'Geçmiş', title: h.title || shortUrl(h.url), detail: shortUrl(h.url), run: () => openUrl(h.url) });
  }

  const cmd = (title: string, run: () => void, keys?: string) => items.push({ id: `cmd:${title}`, group: 'Komutlar', title, keys, run });
  cmd('Yeni sekme', () => s.runShortcut('new_tab'), 'Ctrl T');
  cmd('Yeni gizli sekme', () => s.runShortcut('new_private_tab'), 'Ctrl ⇧ N');
  if (tab) {
    cmd('Sekmeyi kapat', () => s.closeTab(tab.id), 'Ctrl W');
    cmd(tab.pinned ? 'Sekmenin sabitlemesini kaldır' : 'Sekmeyi sabitle', () => s.togglePin(tab.id));
    for (const tag of TAGS) cmd(`Sekme etiketi: ${tag.label}`, () => s.setTag(tab.id, tag.id));
    if (tab.tag) cmd('Sekme etiketini kaldır', () => s.setTag(tab.id, null));
  }
  if (tab?.url) {
    cmd('Sayfayı yenile', () => void s.pageAction('reload'), 'Ctrl R');
    cmd('Yer imi ekle', () => void s.bookmarkCurrent(), 'Ctrl D');
    cmd('Sekme süpürgesi (bu konudaki diğer sekmeleri kapat)', () => s.openSweep(tab.id));
    if (!tab.isPrivate) cmd('Bu sayfayı Hızlı Dok’a ekle', () => void s.pinToDock(tab.id));
  }
  cmd('Adres çubuğuna git', () => s.focusAddress(), 'Ctrl L');
  for (const space of [...SPACES, GHOST_SPACE]) {
    if (space.id !== s.space) cmd(`Çalışma alanına geç: ${space.label}`, () => s.switchSpace(space.id));
  }
  cmd('Mini mod', () => s.setMini(true));
  for (const c of CONTAINERS) cmd(c.id === 'temp' ? 'Geçici sekme aç' : `${c.label} konteynerinde sekme aç`, () => void s.newTab({ container: c.id }));
  for (const mode of AMBIENTS) {
    if (mode.id !== s.ambient) cmd(`Ortam modu: ${mode.label}`, () => s.setAmbient(mode.id));
  }
  cmd(s.split.enabled ? 'Bölünmüş görünümü kapat' : 'Bölünmüş görünüm', () => s.toggleSplit());
  cmd('Yer imlerini aç', () => s.setPanel('bookmarks'), 'Ctrl B');
  cmd('Geçmişi aç', () => s.setPanel('history'), 'Ctrl H');
  cmd('İndirmeleri aç', () => s.setPanel('downloads'), 'Ctrl J');
  cmd('Parolalar', () => s.setPanel('passwords'));
  cmd('Notlar, kartlar, belgeler', () => s.setPanel('records'));
  cmd('Hassas bilgileri gizle (metin temizleyici)', () => s.openTool({ kind: 'redact' }));
  if (tab?.url) {
    cmd('Ana sayfaya dön', () => s.goHome(tab.id));
    cmd(tab.muted ? 'Sekmenin sesini aç' : 'Sekmeyi sessize al', () => s.toggleMute(tab.id));
  }
  cmd('Sayfa araçları (okuma, yazı, video, gizlenen öğeler)', () => s.setPanel('page'));
  cmd('Yerel yardımcı (özet, çeviri, soru, altyazı, sesli komut)', () => s.setPanel('ai'));
  cmd('Medya (çalanlar, kaydet, sesli dinle)', () => s.setPanel('media'));
  cmd('Dosya istasyonu (PDF, görsel, ses dönüştürme)', () => s.setPanel('station'));
  cmd('Sepet (topla ve sürükle)', () => s.setPanel('basket'));
  cmd('Çevrimdışı çanta (sayfayı sakla, eski kopyaları oku)', () => s.setPanel('bag'));
  cmd('Takip ve makrolar (fiyat gözcüsü, çoklu sayfa)', () => s.setPanel('auto'));
  s.vault?.data.macros.forEach((m, i) => cmd(`Makro: ${m.name}`, () => s.runMacro(i), i < 9 ? `Alt ⇧ ${i + 1}` : undefined));
  cmd('Panodaki biçimi temizle', () => void s.plainClipboard());
  cmd('Kapatılan sekmeyi geri aç', () => s.reopenTab(), 'Ctrl ⇧ T');
  if (tab?.url) {
    const modes = s.pageModes[tab.id] ?? {};
    cmd(modes.contents ? 'İçindekiler menüsünü kapat' : 'İçindekiler menüsünü aç', () => void s.setPageMode('contents', !modes.contents));
    cmd(modes.ruler ? 'Okuma perdesini kapat' : 'Okuma perdesini aç', () => void s.setPageMode('ruler', !modes.ruler));
    cmd(modes.cinema ? 'Sinema perdesini kapat' : 'Sinema perdesini aç', () => void s.setPageMode('cinema', !modes.cinema));
  }
  cmd('Cihaz Eşitleme', () => s.setPanel('sync'));
  cmd('Eklentiler', () => s.setPanel('extensions'));
  cmd('Ayarlar', () => s.setPanel('settings'));
  cmd('Kalkan denetimi', () => s.setShieldOpen(true));
  cmd('X-Ray aç/kapat', () => s.toggleXray());
  if (tab?.url) {
    cmd(tab.dark ? 'Gece modunu kapat' : 'Gece modunu aç', () => void s.toggleForceDark(), 'Alt D');
    cmd('Alandan metin oku (OCR)', () => void s.readArea(), 'Alt S');
    cmd('QR kod ile aktar', () => void s.showQr(), 'Alt Q');
  cmd('Telefona dosya veya metin gönder', () => s.openTool({ kind: 'phone' }));
  cmd('Karşılaştırma tahtası', () => s.openTool({ kind: 'compare' }));
    cmd('Sihirli mercek (alanı seçip çevir)', () => void s.readArea(true));
    cmd('Sahte kimlikle formu doldur', () => void s.fillPersona());
    cmd('Temiz paylaş (alıntı görseli, temiz bağlantı)', () => void s.shareSelection());
    cmd('Ekran görüntüsü: görünen alan', () => void s.screenshot(false));
    cmd('Ekran görüntüsü: tüm sayfa', () => void s.screenshot(true));
  }
  cmd('Yeni Donanım Profili Üret', () => s.openTool({ kind: 'rotate' }));
  cmd('@kuzgun.invalid Geçici E-Posta Üret', () => s.openTool({ kind: 'email' }));
  cmd('Başka tarayıcıdan geçiş (yer imi, sekme, parola)', () => s.openTool({ kind: 'import' }));
  cmd(s.pulse.manual ? 'Oyun Modunu kapat' : 'Oyun Modunu aç', () => void s.toggleGameMode());
  cmd('Sayfayı özetle', () => void s.summarize());
  cmd('Komut halkası', () => openRing());
  cmd('Tema Stüdyosu', () => s.setThemeOpen(true));
  cmd('Geçmişi temizle', () => void s.clearHistory());
  cmd('Oturumu Temizle', () => s.setClearOpen(true));
  cmd('Güncellemeleri denetle', () => void s.checkUpdates());
  cmd('Panik ekranı (RAM yak)', () => void s.setGhost(true), 'Ctrl ⇧ X');
  cmd('Kasayı kilitle', () => void s.lock());

  if (data) {
    for (const p of PRESETS) {
      items.push({
        id: `theme:${p.name}`,
        group: 'Tema',
        title: `Tema: ${p.name}`,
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
    if (!matches(q, i.title, i.detail ?? '', i.group)) return false;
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
            group: 'Kasa' as const,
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
      <div ref={box} role="dialog" aria-modal="true" aria-label="Komut paleti" className="glass kz-pop flex h-fit max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg shadow-2xl">
        <input
          data-autofocus
          role="combobox"
          aria-label="Sekme, yer imi, geçmiş veya komut ara"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={results[index] ? `palette-${index}` : undefined}
          placeholder="Sekme, yer imi, geçmiş veya komut ara…"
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
        <ul id="palette-list" role="listbox" aria-label="Sonuçlar" className="min-h-0 flex-1 overflow-y-auto p-1">
          {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-dim">Eşleşen sonuç yok.</li>}
          {results.map((item, i) => (
            <li key={item.id} role="presentation">
              {item.group !== results[i - 1]?.group && (
                <p className="telemetry px-2.5 pb-1 pt-2 text-ink-faint" aria-hidden="true">
                  {item.group}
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
            <Kbd>↑↓</Kbd> gez
          </span>
          <span>
            <Kbd>Enter</Kbd> çalıştır
          </span>
          <span>
            <Kbd>Esc</Kbd> kapat
          </span>
        </p>
      </div>
    </div>
  );
}
