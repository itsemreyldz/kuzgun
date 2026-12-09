import { useEffect, useState, type ReactNode } from 'react';
import { HelloSetting } from '../../components/HelloSetting';
import { LanguageSelect } from '../../components/LanguageSelect';
import { LauncherSetting } from '../../components/LauncherSetting';
import { RecoverySetting } from '../../components/RecoverySetting';
import { SharesSetting } from '../../components/SharesSetting';
import { DecoyVault, SnoozedList } from '../../components/SettingsExtras';
import { UsbKey } from '../../components/UsbKey';
import { Button } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { mark, tx } from '../../lib/lang';
import type { Settings } from '../../lib/types';
import { useUI } from '../../store';
import { UpdateSettings } from '../updates/UpdateSettings';
import { KeyMap } from '../keyboard/KeyMap';
import { AutoLockSetting } from '../autolock/AutoLockSetting';
import { WorkspaceSettings } from '../workspaces/WorkspaceSettings';

type Key<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

/** One line of the settings page. `label` and `hint` are also what the search reads. */
export type Row =
  | { kind: 'switch'; key: Key<boolean>; label: string; hint?: string; off?: (s: Settings) => boolean }
  | { kind: 'select'; key: Key<string | number>; label: string; hint?: string; options: (s: Settings) => [string | number, string][]; off?: (s: Settings) => boolean }
  | { kind: 'custom'; id: string; label: string; hint?: string; render: (s: Settings) => ReactNode };

export interface Section {
  id: string;
  title: string;
  note?: string;
  rows: Row[];
}

const toggle = (key: Key<boolean>, label: string, hint?: string, off?: (s: Settings) => boolean): Row => ({ kind: 'switch', key, label, hint, off });

const action = (id: string, label: string, button: string, run: () => void): Row => ({
  kind: 'custom',
  id,
  label,
  render: () => (
    <div className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
      {tx(label)}
      <Button onClick={run}>{tx(button)}</Button>
    </div>
  ),
});

const SLEEP_CHOICES = [5, 15, 30, 60, 120];

/** The network note, and the restart the switch needs when this run does not match it. */
function ProxyNote({ wanted }: { wanted: boolean }) {
  const [running, setRunning] = useState<boolean | null>(null);
  useEffect(() => {
    void bridge.dpiRunning().then(setRunning, () => {});
  }, []);
  return (
    <>
      <p className="py-2 text-xs leading-relaxed text-ink-dim">
        {tx('Açıkken site adresleri Cloudflare veya Google’a şifreli sorulur. VPN değildir; IP adresinizi gizlemez.')}
      </p>
      {running !== null && running !== wanted && (
        <div className="flex min-h-11 items-center justify-between gap-3" role="status">
          <span className="text-xs text-warn">{tx('Yeniden başlatınca geçerli olur')}</span>
          <Button onClick={() => void bridge.appRelaunch()}>{tx('Şimdi yeniden başlat')}</Button>
        </div>
      )}
    </>
  );
}

export const SECTIONS: Section[] = [
  {
    id: 'look',
    title: mark('Görünüm'),
    rows: [
      { kind: 'custom', id: 'language', label: mark('Dil'), render: () => <LanguageSelect /> },
      action('theme', mark('Tema ve renkler'), mark('Temayı seç'), () => useUI.getState().setThemeOpen(true)),
      toggle('high_contrast', mark('Yüksek kontrast'), mark('Çizgiler ve yazılar daha belirgin olur')),
      toggle('show_status_bar', mark('Alt durum çubuğu'), mark('Kapatınca sayfa pencerenin altına kadar uzar')),
      toggle('compact_bar', mark('Tek satırlı araç çubuğu'), mark('Sekmeler ve adres çubuğu tek satırda olur; az kullanılan araçlar “Diğer araçlar” menüsüne girer')),
      toggle('bookmarks_bar', mark('Yer imleri çubuğu'), mark('Kayıtlı sayfalar araç çubuğunun altında tek satırda durur · Ctrl+Shift+B')),
      toggle('vertical_tabs', mark('Dikey sekmeler'), mark('Sekmeleri solda alt alta gösterir')),
      toggle('group_tabs', mark('Aynı siteyi grupla'), mark('Aynı sitenin sekmeleri renkli bir başlık altında toplanır')),
      toggle('restore_session', mark('Son sekmeleri geri aç'), mark('Kapalıyken yeni sekmede “Neredeydim?” kartıyla sorulur')),
      toggle('auto_dark', mark('Siteleri koyu aç'), mark('Açık renkli sayfaları koyulaştırır · yeni sayfalarda')),
      {
        kind: 'select',
        key: 'warm_filter',
        label: mark('Göz dinlendirme'),
        hint: mark('Sayfalardaki mavi ışığı azaltır'),
        options: () => [
          [0, tx('Kapalı')],
          [12, tx('Hafif')],
          [22, tx('Orta')],
          [35, tx('Güçlü')],
        ],
      },
      {
        kind: 'select',
        key: 'sunset_at',
        label: mark('Dijital gün batımı'),
        hint: mark('Sabah 06:00’ya kadar sıcak ton; uyarılar sessizce birikir'),
        options: () => [['', tx('Kapalı')], ...['18:00', '19:00', '20:00', '21:00', '22:00', '23:00'].map((t): [string, string] => [t, t])],
      },
      toggle('auto_duck', mark('Sesleri sırayla duyur'), mark('Yeni bir sekme ses çıkarınca diğerleri kısılır')),
    ],
  },
  {
    id: 'privacy',
    title: mark('Gizlilik'),
    rows: [
      toggle('shield_enabled', mark('Kalkan'), mark('Reklam ve izleyici engelleme')),
      toggle('block_third_party_cookies', mark('Üçüncü taraf çerezleri engelle'), mark('Değişiklik KUZGUN yeniden başlatıldığında geçerli olur')),
      toggle('fingerprint_guard', mark('Parmak izi koruması'), mark('Yeni açılan sayfalarda geçerli olur')),
      toggle('parcel_card', mark('Kargo numarasını tanı'), mark('Panodaki kargo takip numarasını ana sayfada gösterir')),
      toggle('clipboard_links', mark('Kopyalanan bağlantıyı öner'), mark('KUZGUN’a döndüğünüzde panodaki web adresini açmayı önerir')),
      toggle('clipboard_guard', mark('Ödeme adresi koruması'), mark('Kopyaladığınız IBAN veya cüzdan adresi değiştirilirse geri koyar')),
      toggle('webrtc_guard', mark('Görüşmelerde ağ adresini gizle'), mark('Siteler ev ağınızdaki adresi göremez · yeniden başlatınca')),
      toggle('strip_tracking', mark('Takip kodlarını temizle'), mark('Bağlantılardaki sizi izleyen ekleri açmadan önce siler')),
      toggle('lookalike_warning', mark('Taklit adres uyarısı'), mark('Tanıdık bir siteyi taklit eden adresleri açmadan önce sorar')),
      toggle('public_wifi_shield', mark('Parolasız Wi-Fi koruması'), mark('Herkese açık ağda şifresiz sayfaları açmadan önce sorar')),
      toggle('capture_guard', mark('Ekran görüntüsünden gizle'), mark('Kasa veya gizli sekme açıkken pencere kayıtlarda siyah görünür')),
      {
        kind: 'select',
        key: 'clipboard_clear_secs',
        label: mark('Panodaki parola ne kadar kalsın'),
        hint: mark('Kopyaladığınız parola, kart ve kod bu süre sonra panodan silinir'),
        options: () => [[0, tx('Hiç silinmesin')], [30, tx('{0} saniye', 30)], [300, tx('{0} dakika', 5)], [3600, tx('1 saat')], [7200, tx('{0} saat', 2)]],
      },
      toggle('save_history', mark('Geçmişi kaydet')),
      toggle('recall', mark('Yerel hafıza'), mark('Okuduğunuz sayfaların yazısını şifreli saklar; sonra içinde geçenle ararsınız. Gizli sekmeler girmez'), (s) => !s.save_history),
    ],
  },
  {
    id: 'search',
    title: mark('Arama ve temizlik'),
    rows: [
      toggle('search_cockpit', mark('KUZGUN Arama'), mark('Google sonuçlarını reklamsız KUZGUN görünümünde gösterir (kapalıyken DuckDuckGo)')),
      toggle('cookie_banners', mark('Çerez kutularını reddet'), mark('Onay vermez; reddeder veya gizler')),
      toggle('youtube_cleaner', mark('YouTube reklamlarını atla'), mark('Yeni açılan sayfalarda geçerli olur')),
    ],
  },
  {
    id: 'browsing',
    title: mark('Gezinme'),
    note: mark('Yeni açılan sayfalarda geçerli olur.'),
    rows: [
      { kind: 'custom', id: 'launcher', label: mark('Hızlı çubuk (Alt+Space)'), render: () => <LauncherSetting /> },
      toggle('link_hints', mark('Klavyeyle bağlantı seçme'), mark('Sayfada "f" tuşuna basınca her bağlantının üstünde bir harf belirir')),
      toggle('keyboard_mode', mark('Klavye kipi'), mark('Yazı kutusu dışında tek tuş yeter; sitelerin tek tuş kısayolları kapanır')),
      { kind: 'custom', id: 'keymap', label: mark('Kısayol haritası'), render: () => <KeyMap /> },
      toggle('mouse_gestures', mark('Fare hareketleri'), mark('Sağ tuşu basılı sürükleyin: sola geri, sağa ileri, aşağı-sağa sekmeyi kapatır')),
      toggle('link_preview', mark('Bağlantı ön izlemesi'), mark('Alt tuşuyla bir bağlantının üzerine gelince nereye gittiğini gösterir')),
      toggle('link_preview_hover', mark('Beklerken de ön izle'), mark('Alt tuşu olmadan, imleci bağlantıda tutmak yeter'), (s) => !s.link_preview),
      toggle('form_recovery', mark('Yarım yazıları koru'), mark('Yenilenen sayfada yazınız geri gelir; parola ve kart hariç')),
      toggle('video_memory', mark('Video hızını hatırla'), mark('Bir sitede seçtiğiniz oynatma hızını sonraki videolarda da kullanır')),
      toggle('change_highlight', mark('Yeni eklenenleri işaretle'), mark('Sık baktığınız sayfalarda son ziyaretten beri eklenen yazıları sarıya boyar'), (s) => !s.save_history),
      toggle('dictionary', mark('Çift tıklayınca anlamını göster'), mark('Sözcüğün anlamını yerel modelinizden alır; metin internete gitmez')),
    ],
  },
  {
    id: 'speed',
    title: mark('Performans'),
    rows: [
      toggle('memory_saver', mark('Sekme uyutma'), mark('Pasif sekmelerin belleğini boşaltır; seçince yeniden yüklenir')),
      {
        kind: 'select',
        key: 'sleep_after_minutes',
        label: mark('Uyutma süresi'),
        off: (s) => !s.memory_saver,
        options: (s) =>
          (SLEEP_CHOICES.includes(s.sleep_after_minutes) ? SLEEP_CHOICES : [...SLEEP_CHOICES, s.sleep_after_minutes].sort((a, b) => a - b)).map((m) => [m, tx('{0} dakika', m)]),
      },
      toggle('preconnect', mark('Hızlı ön-bağlantı'), mark('Adres yazarken alan adını önceden çözer (gizli sekmede asla)')),
      toggle('game_mode_auto', mark('Oyun Modu: otomatik'), mark('Tam ekran oyunda sekmeleri uyutur, indirmeleri yavaşlatır')),
    ],
  },
  {
    id: 'network',
    title: mark('Ağ'),
    rows: [
      toggle('dpi_optimize', mark('Bağlantı kararlılığı iyileştirmesi'), mark('Bazı ağlarda açılmayan sitelere ulaşmayı kolaylaştırır; yalnız tarayıcıyı etkiler, oyunları yavaşlatmaz.')),
      { kind: 'custom', id: 'proxy', label: mark('Bağlantı kararlılığı iyileştirmesi'), render: (s) => <ProxyNote wanted={s.dpi_optimize} /> },
    ],
  },
  {
    id: 'workspaces',
    title: mark('Çalışma alanları'),
    note: mark('Her alan çubuğu, rengi ve oturumları için kendi seçimini yapabilir.'),
    rows: [{ kind: 'custom', id: 'workspaces', label: mark('Çalışma alanları'), render: () => <WorkspaceSettings /> }],
  },
  {
    id: 'vault',
    title: mark('Kasa'),
    rows: [
      { kind: 'custom', id: 'autolock', label: mark('Otomatik kilit'), render: () => <AutoLockSetting /> },
      { kind: 'custom', id: 'hello', label: mark('Parmak iziyle açma'), render: () => <HelloSetting /> },
      { kind: 'custom', id: 'recovery', label: mark('Kurtarma paketi'), render: () => <RecoverySetting /> },
      { kind: 'custom', id: 'shares', label: mark('Parola kurtarma parçaları'), render: () => <SharesSetting /> },
      { kind: 'custom', id: 'decoy', label: mark('Zorlama altında ikinci parola'), render: () => <DecoyVault /> },
      { kind: 'custom', id: 'usb', label: mark('USB anahtarı'), render: () => <UsbKey /> },
    ],
  },
  {
    id: 'snoozed',
    title: mark('Ertelenen sekmeler'),
    rows: [{ kind: 'custom', id: 'snoozed', label: mark('Ertelenen sekmeler'), render: () => <SnoozedList /> }],
  },
  {
    id: 'app',
    title: mark('Uygulama'),
    rows: [
      action('import', mark('Başka tarayıcıdan geçiş'), mark('İçe aktar'), () => useUI.getState().openTool({ kind: 'import' })),
      toggle('auto_update', mark('Otomatik güncelleme'), mark('İmzalı sürümler ve filtre listesi')),
      { kind: 'select', key: 'ghost_decoy', label: mark('Panik ekranı kılığı'), options: () => [['news', tx('Haber tarayıcısı')], ['weather', tx('Hava durumu')]] },
      { kind: 'custom', id: 'version', label: mark('Güncellemeleri denetle'), render: () => <UpdateSettings /> },
    ],
  },
];
