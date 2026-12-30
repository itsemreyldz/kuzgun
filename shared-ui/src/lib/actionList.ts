// Every command there is a button for, once: the More menu, the command palette, the quick bar, the command
// ring and the toolbar all take their names from here. What a command does is in features/actions/run.tsx.
// No store in this file, so the quick bar's own window can use it.

import { mark, tx } from './lang';

export interface ActionRecord {
  /** The short name, for menus and buttons. */
  name: string;
  /** What the palette calls it, when a sentence helps. */
  say?: string;
  /** The same two while it is on. */
  nameOn?: string;
  sayOn?: string;
  /** As in "Ctrl+Shift+N". */
  keys?: string;
  /** What else people call it; only for searching. */
  words?: string;
  /** Needs an open web page. */
  page?: true;
  danger?: true;
  /** Destroys something or needs this window: not offered by the quick bar. */
  inside?: true;
}

const records = {
  new_tab: { name: mark('Yeni sekme'), keys: 'Ctrl+T', words: mark('sayfa aç') },
  private: { name: mark('Yeni gizli sekme'), keys: 'Ctrl+Shift+N', words: mark('gizli gezinme, iz bırakma, incognito') },
  guest: { name: mark('Misafir penceresi'), say: mark('Misafir penceresi aç'), inside: true, words: mark('misafir, konuk, başkası kullansın, geçici, guest') },
  reopen: { name: mark('Kapatılan sekmeyi geri aç'), keys: 'Ctrl+Shift+T', words: mark('kapanan sekme, geri getir, son kapatılan') },
  overview: { name: mark('Tüm sekmeleri göster'), inside: true, words: mark('sekmelerim, sekme listesi, sekme ara') },
  bookmarks: { name: mark('Yer imleri'), say: mark('Yer imlerini aç'), keys: 'Ctrl+B', words: mark('favoriler, kaydettiklerim, sık kullanılanlar') },
  history: { name: mark('Geçmiş'), say: mark('Geçmişi aç'), keys: 'Ctrl+H', words: mark('önceki siteler, ziyaret ettiklerim') },
  downloads: { name: mark('İndirmeler'), say: mark('İndirmeleri aç'), keys: 'Ctrl+J', words: mark('indirilenler, inen dosyalar, klasörde aç, dosyam nerede') },
  sessions: { name: mark('Kayıtlı oturumlar'), words: mark('sekmeleri kaydet, oturum') },
  duplicates: { name: mark('Yinelenen sekmeleri toparla'), words: mark('aynı sekmeler, çift sekme') },
  passwords: { name: mark('Parolalar'), words: mark('şifreler, kayıtlı girişler, parola yöneticisi') },
  records: { name: mark('Notlar, kartlar, belgeler') },
  palette: { name: mark('Komut paleti'), keys: 'Ctrl+K', inside: true },
  split: { name: mark('Bölünmüş görünüm'), sayOn: mark('Bölünmüş görünümü kapat'), words: mark('yan yana, iki sayfa, ekranı böl, sekmeleri karşılaştır') },
  bookmarks_bar: { name: mark('Yer imleri çubuğu'), say: mark('Yer imleri çubuğunu aç/kapat'), keys: 'Ctrl+Shift+B' },
  calm: { name: mark('Sade görünüm'), say: mark('Sade görünüm (yalnız sayfa)'), sayOn: mark('Araçları göster'), keys: 'Ctrl+Shift+F', words: mark('odak, araçları gizle') },
  reading: { name: mark('Okuma görünümü'), words: mark('okuma modu, makale, reklamsız oku') },
  dark: { name: mark('Gece modu (bu sekme)'), say: mark('Gece modunu aç'), sayOn: mark('Gece modunu kapat'), keys: 'Alt+D', page: true, words: mark('karanlık mod, koyu sayfa') },
  theme: { name: mark('Tema Stüdyosu'), words: mark('renk, görünüm, arka plan') },
  player: { name: mark('Küçük oynatıcı (video)'), say: mark('Küçük oynatıcı (video köşede oynar)'), page: true, words: mark('küçük video, küçük ekran, pencere içinde video, mini oynatıcı, köşede izle, resim içinde resim, PiP, picture in picture') },
  mini: { name: mark('Mini mod (tüm tarayıcı)'), say: mark('Mini mod (tüm tarayıcı köşede küçük bir şerit olur)'), words: mark('tarayıcıyı küçült, şerit, her zaman üstte') },
  find: { name: mark('Sayfada bul'), keys: 'Ctrl+F', page: true, words: mark('sayfada ara, metin ara, kelime bul') },
  print: { name: mark('Yazdır'), keys: 'Ctrl+P', page: true, words: mark('yazıcı, çıktı al, PDF olarak kaydet') },
  zoom_in: { name: mark('Sayfayı büyüt'), keys: 'Ctrl++', page: true, words: mark('yakınlaştır, yazılar küçük, zoom') },
  zoom_out: { name: mark('Sayfayı küçült'), keys: 'Ctrl+-', page: true, words: mark('uzaklaştır, zoom') },
  zoom_reset: { name: mark('Sayfayı gerçek boyuta getir'), keys: 'Ctrl+0', page: true, words: mark('yüzde yüz, yakınlaştırmayı sıfırla, zoom') },
  page_tools: { name: mark('Sayfa araçları'), say: mark('Sayfa araçları (okuma, yazı, video, gizlenen öğeler)') },
  summarize: { name: mark('Sayfayı özetle') },
  media: { name: mark('Medya ve sesli dinle'), say: mark('Medya (çalanlar, kaydet, sesli dinle)'), words: mark('video indir, müzik, ses, dinle') },
  hush: { name: mark('Diğer sekmeleri sustur'), nameOn: mark('Susturulan sekmelerin sesini geri ver'), words: mark('sessize al, sesi kes, geçici sustur') },
  find_sound: { name: mark('Ses çalan sekmeye git'), words: mark('hangi sekme, müzik nerede, sesi bul') },
  screenshot: { name: mark('Ekran görüntüsü'), say: mark('Ekran görüntüsü: görünen alan'), page: true, words: mark('ekran alıntısı, ekran resmi, yakala') },
  screenshot_region: { name: mark('Ekran görüntüsü: bölge seç'), page: true, words: mark('ekran alıntısı, kırp') },
  screenshot_full: { name: mark('Ekran görüntüsü: tüm sayfa'), page: true, words: mark('ekran alıntısı, uzun sayfa') },
  video_frame: { name: mark('Videodan kare al'), page: true, words: mark('video karesi, video ekran görüntüsü') },
  read_area: { name: mark('Alandan metin oku'), say: mark('Ekrandaki alandan metin oku'), keys: 'Alt+S', page: true, inside: true },
  translate_selection: { name: mark('Seçili metni çevir'), page: true, words: mark('çeviri, tercüme, dil') },
  lens: { name: mark('Sihirli mercek (alanı seçip çevir)'), page: true, inside: true },
  qr: { name: mark('QR ile aktar'), say: mark('QR kod ile aktar'), keys: 'Alt+Q', page: true, words: mark('telefona gönder, telefonda aç') },
  agent: { name: mark('Sayfa ajanı') },
  xray: { name: mark('X-Ray aç/kapat'), nameOn: mark('X-Ray Kapat') },
  shield: { name: mark('Kalkan denetimi'), words: mark('reklam, reklam engelleyici, izleyici, takip') },
  persona: { name: mark('Sahte kimlikle formu doldur'), page: true, inside: true },
  alias: { name: mark('Kayıt formunu takma kimlikle doldur'), page: true, inside: true },
  copy_clean: { name: mark('Temiz bağlantıyı kopyala'), page: true },
  share: { name: mark('Temiz paylaş (alıntı görseli, temiz bağlantı)'), page: true, inside: true },
  canvas: { name: mark('Çalışma tuvali') },
  studio: { name: mark('Stüdyo') },
  ai: { name: mark('Yerel yardımcı'), say: mark('Yerel yardımcı (özet, çeviri, soru, altyazı, sesli komut)'), words: mark('yapay zekâ, çevir, sor') },
  memory: { name: mark('Yerel hafıza'), say: mark('Yerel hafıza (okuduklarınızda arayın)') },
  basket: { name: mark('Sepet'), say: mark('Sepet (topla ve sürükle)') },
  bag: { name: mark('Çevrimdışı çanta'), say: mark('Çevrimdışı çanta (sayfayı sakla, eski kopyaları oku)') },
  station: { name: mark('Dosya istasyonu'), say: mark('Dosya istasyonu (PDF, görsel, ses dönüştürme)') },
  auto: { name: mark('Takip ve makrolar'), say: mark('Takip ve makrolar (fiyat gözcüsü, çoklu sayfa)') },
  phone: { name: mark('Telefona dosya veya metin gönder'), words: mark('telefona gönder, telefona aktar') },
  compare: { name: mark('Karşılaştırma tahtası') },
  redact: { name: mark('Hassas bilgileri gizle (metin temizleyici)') },
  open_copied: { name: mark('Panodaki bağlantıyı aç'), words: mark('kopyalanan adres, link, yapıştır') },
  plain: { name: mark('Panodaki biçimi temizle'), inside: true },
  ring: { name: mark('Komut halkası'), inside: true },
  game: { name: mark('Oyun Modu'), say: mark('Oyun Modunu aç'), sayOn: mark('Oyun Modunu kapat'), words: mark('gamer, oyun') },
  health: { name: mark('Sistem Durumu'), words: mark('hata raporu, çökme, kapandı, bellek, işlemci, yavaş, görev yöneticisi') },
  sync: { name: mark('Cihaz Eşitleme'), words: mark('cihazlar, telefon eşleştir') },
  extensions: { name: mark('Eklentiler'), words: mark('uzantı, eklenti mağazası') },
  addons: { name: mark('Yerleşik eklentiler') },
  identity: { name: mark('Yeni Donanım Profili Üret'), inside: true },
  email: { name: mark('@kuzgun.invalid Geçici E-Posta Üret') },
  import: { name: mark('Başka tarayıcıdan geçiş (yer imi, sekme, parola)') },
  updates: { name: mark('Güncellemeleri denetle'), inside: true, words: mark('güncelle, yeni sürüm') },
  settings: { name: mark('Ayarlar'), words: mark('seçenekler, tercihler') },
  clear_history: { name: mark('Geçmişi temizle'), danger: true, inside: true, words: mark('temizle, sil, geçmişi sil') },
  clear: { name: mark('Oturumu temizle'), danger: true, inside: true, words: mark('temizle, çerezleri sil, önbelleği sil') },
  ghost: { name: mark('Hayalet Mod (bellekten sil)'), say: mark('Panik ekranı (bellekten sil)'), keys: 'Ctrl+Shift+X', danger: true, inside: true, words: mark('panik, her şeyi gizle') },
  lock: { name: mark('Kasayı kilitle'), inside: true, words: mark('kilitle, çıkış') },
} satisfies Record<string, ActionRecord>;

export type ActionId = keyof typeof records;
export const ACTIONS: Record<ActionId, ActionRecord> = records;
export const isAction = (id: string): id is ActionId => Object.hasOwn(ACTIONS, id);

/** What a stored list still means: unknown commands of another version are left out. */
export const known = (ids: readonly string[]): ActionId[] => ids.filter(isAction);

export const nameOf = (id: ActionId, on = false): string => (on ? ACTIONS[id].nameOn : undefined) ?? ACTIONS[id].name;
export const sayOf = (id: ActionId, on = false): string => (on ? ACTIONS[id].sayOn : undefined) ?? ACTIONS[id].say ?? ACTIONS[id].name;
/** "Ctrl+Shift+N", written the same way wherever a key is named. */
export const keysOf = (id: ActionId): string | undefined => ACTIONS[id].keys;

/** What a command is found by besides its name. */
export const wordsOf = (id: ActionId): string => (ACTIONS[id].words ? tx(ACTIONS[id].words) : '');

export const DEFAULT_RING: readonly ActionId[] = ['private', 'summarize', 'xray', 'ghost'];
export const DEFAULT_TOOLBAR: readonly ActionId[] = ['passwords', 'palette', 'clear', 'lock'];
