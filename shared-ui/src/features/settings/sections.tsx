import { useEffect, useState, type ReactNode } from 'react';
import { HelloSetting } from '../../components/HelloSetting';
import { LanguageSelect } from '../../components/LanguageSelect';
import { LauncherSetting } from '../../components/LauncherSetting';
import { RecoverySetting } from '../../components/RecoverySetting';
import { SharesSetting } from '../../components/SharesSetting';
import { DecoyVault, SnoozedList } from '../../components/SettingsExtras';
import { UsbKey } from '../../components/UsbKey';
import { Button } from '../../components/ui';
import { AppearanceSetting, SceneSetting, WallpaperSetting } from '../appearance/AppearanceSetting';
import { LayoutPicker } from '../appearance/LayoutPicker';
import { SavedLayouts } from '../appearance/SavedLayouts';
import { bridge } from '../../lib/bridge';
import { mark, tx } from '../../lib/lang';
import type { Settings } from '../../lib/types';
import { useUI } from '../../store';
import { About, DefaultBrowser } from '../about/About';
import { Channel, UpdatePage, WayBack } from '../updates/UpdatePage';
import { KeyMap } from '../keyboard/KeyMap';
import { AutoLockSetting } from '../autolock/AutoLockSetting';
import { WorkspaceSettings } from '../workspaces/WorkspaceSettings';
import { SiteRules } from '../workspaces/SiteRules';
import { NeverSleep } from './NeverSleep';
import { AtLockSetting, LIMITS, limitName } from '../downloads/AtLock';
import { GuestSetting, OnlyProtected, RecoveryCode, UsageSetting } from '../usage/UsageSetting';
import { DrawingSetting } from '../drawing/DrawingSetting';
import { OrderEditor } from '../appearance/OrderEditor';
import { ResetLook, Widths } from '../appearance/Widths';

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
  /** What belongs together, by the task it serves. The first group may go without a title. */
  groups: { title?: string; rows: Row[] }[];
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
  const [names, setNames] = useState<boolean | null>(null);
  useEffect(() => {
    void bridge.dpiRunning().then(setRunning, () => {});
    void bridge.dpiNames().then(setNames, () => {});
  }, []);
  return (
    <>
      <p className="py-2 text-xs leading-relaxed text-ink-dim">
        {tx('Açıkken site adresleri Cloudflare veya Google’a şifreli sorulur. VPN değildir; IP adresinizi gizlemez.')}
      </p>
      {running && wanted && (
        <p className={`pb-2 text-xs leading-relaxed ${names === false ? 'text-warn' : 'text-ink-dim'}`} role="status">
          {names === null
            ? tx('Çalışıyor. Henüz bir site adresi sorulmadı.')
            : names
              ? tx('Çalışıyor. Son sorulan adres şifreli yanıtlandı.')
              : tx('Şifreli ad sunucularına ulaşılamıyor; siteler açılmayabilir. Bu ayarı kapatıp yeniden başlatabilirsiniz.')}
        </p>
      )}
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
    groups: [
      {
        title: mark('Tema'),
        rows: [
          { kind: 'custom', id: 'appearance', label: mark('Tema ve renkler'), hint: mark('Açık, koyu, vurgu, yoğunluk, köşe, hareket, yazı boyutu, Tema Stüdyosu'), render: () => <AppearanceSetting /> },
        ],
      },
      {
        title: mark('Yeni sekme'),
        rows: [
          { kind: 'custom', id: 'wallpaper', label: mark('Yeni sekmenin duvar kâğıdı'), hint: mark('Arka plan resmi'), render: () => <WallpaperSetting /> },
          { kind: 'custom', id: 'atmosphere', label: mark('Yeni sekmenin ortamı'), hint: mark('Kar, yağmur, yapraklar, ışıklar, su ve sis'), render: () => <SceneSetting /> },
        ],
      },
      {
        title: mark('Okunurluk'),
        rows: [
          { kind: 'custom', id: 'language', label: mark('Dil'), render: () => <LanguageSelect /> },
          toggle('high_contrast', mark('Yüksek kontrast'), mark('Çizgiler ve yazılar daha belirgin olur')),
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
        ],
      },
    ],
  },
  {
    id: 'layout',
    title: mark('Sekmeler ve düzen'),
    groups: [
      {
        rows: [
          { kind: 'custom', id: 'layouts', label: mark('Hazır düzen'), hint: mark('Sade Lykia, Yalın, Dengeli, Kompakt, Verimlilik, Odak'), render: () => <LayoutPicker /> },
          { kind: 'custom', id: 'own_layouts', label: mark('Kendi düzenleriniz'), hint: mark('Çubuklar, düğmeler ve genişlikler saklanır; sayfalar ve sekmeler saklanmaz.'), render: () => <SavedLayouts /> },
        ],
      },
      {
        title: mark('Araç çubukları'),
        rows: [
          toggle('compact_bar', mark('Tek satırlı araç çubuğu'), mark('Sekmeler ve adres çubuğu tek satırda olur; az kullanılan araçlar “Diğer araçlar” menüsüne girer')),
          toggle('bookmarks_bar', mark('Yer imleri çubuğu'), mark('Kayıtlı sayfalar araç çubuğunun altında tek satırda durur · Ctrl+Shift+B')),
          toggle('show_status_bar', mark('Alt durum çubuğu'), mark('Kapatınca sayfa pencerenin altına kadar uzar')),
          { kind: 'custom', id: 'toolbar', label: mark('Araç çubuğu düğmeleri'), hint: mark('Sırala, ekle, çıkar'), render: () => <OrderEditor list="toolbar" label={tx('Araç çubuğu düğmeleri')} hint={tx('Sürükleyin veya okları kullanın. Çıkardığınız düğme “Diğer araçlar” menüsünde kalır.')} /> },
          { kind: 'custom', id: 'ring', label: mark('Komut halkası'), hint: mark('Sağ tuşu basılı tutunca açılan komutlar'), render: () => <OrderEditor list="ring" label={tx('Komut halkası')} hint={tx('Sağ tuşu basılı tutunca açılır; ilk komut en üsttedir. Üç ile sekiz komut.')} /> },
        ],
      },
      {
        title: mark('Sekmeler'),
        rows: [
          toggle('vertical_tabs', mark('Dikey sekmeler'), mark('Sekmeleri solda alt alta gösterir')),
          toggle('group_tabs', mark('Aynı siteyi grupla'), mark('Aynı sitenin sekmeleri renkli bir başlık altında toplanır')),
          toggle('tab_islands', mark('Grup öner'), mark('Aynı sayfadan üç ilgili sekme açılınca bir grupta toplamayı önerir')),
          toggle('restore_session', mark('Son sekmeleri geri aç'), mark('Kapalıyken yeni sekmede “Neredeydim?” kartıyla sorulur')),
          toggle('ask_many_tabs', mark('Çok sekme açıkken kapatmadan önce sor'), mark('On veya daha çok sekme varken pencere kapanmadan önce bir kez sorulur; kilit ve panikte sorulmaz')),
          toggle('auto_duck', mark('Sesleri sırayla duyur'), mark('Yeni bir sekme ses çıkarınca diğerleri kısılır')),
          toggle('peek_alt_click', mark('Alt+tıklama ile önizle'), mark('Bağlantı, sayfanın üstünde geçici olarak açılır; sağ tık menüsünde de vardır')),
          toggle('mini_links', mark('Dış bağlantılar küçük pencerede'), mark('Başka programların KUZGUN’a verdiği adresler için; varsayılan tarayıcınız değişmez')),
          toggle('duplicate_hint', mark('Açık sekmeyi hatırlat'), mark('Açtığınız adres aynı alandaki bir sekmede zaten açıksa oraya geçmeyi önerir')),
        ],
      },
      {
        title: mark('Ölçüler'),
        rows: [
          { kind: 'custom', id: 'widths', label: mark('Sekme, çubuk ve panel eni'), render: () => <Widths /> },
          { kind: 'custom', id: 'reset-look', label: mark('İlk görünüme dön'), hint: mark('Varsayılan, sıfırla'), render: () => <ResetLook /> },
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: mark('Gizlilik ve güvenlik'),
    groups: [
      {
        title: mark('Kullanım modu'),
        rows: [
          { kind: 'custom', id: 'usage', label: mark('Standart ve Korumalı kullanım'), hint: mark('KUZGUN açılırken parola sorulup sorulmayacağı'), render: () => <UsageSetting /> },
          { kind: 'custom', id: 'code', label: mark('Kurtarma kodu'), render: () => <RecoveryCode /> },
          { kind: 'custom', id: 'guest', label: mark('Misafir penceresi'), hint: mark('Bilgisayarı başkasına verirken'), render: () => <GuestSetting /> },
        ],
      },
      {
        title: mark('Siteler sizi izleyemesin'),
        rows: [
          toggle('shield_enabled', mark('Kalkan'), mark('Reklam ve izleyici engelleme')),
          toggle('block_third_party_cookies', mark('Üçüncü taraf çerezleri engelle'), mark('Değişiklik KUZGUN yeniden başlatıldığında geçerli olur')),
          toggle('fingerprint_guard', mark('Parmak izi koruması'), mark('Yeni açılan sayfalarda geçerli olur')),
          toggle('strip_tracking', mark('Takip kodlarını temizle'), mark('Bağlantılardaki sizi izleyen ekleri açmadan önce siler')),
          toggle('webrtc_guard', mark('Görüşmelerde ağ adresini gizle'), mark('Siteler ev ağınızdaki adresi göremez · yeniden başlatınca')),
        ],
      },
      {
        title: mark('Tuzaklara karşı uyarılar'),
        rows: [
          toggle('lookalike_warning', mark('Taklit adres uyarısı'), mark('Tanıdık bir siteyi taklit eden adresleri açmadan önce sorar')),
          toggle('public_wifi_shield', mark('Parolasız Wi-Fi koruması'), mark('Herkese açık ağda şifresiz sayfaları açmadan önce sorar')),
          toggle('clipboard_guard', mark('Ödeme adresi koruması'), mark('Kopyaladığınız IBAN veya cüzdan adresi değiştirilirse geri koyar')),
        ],
      },
      {
        title: mark('Ekran ve pano'),
        rows: [
          toggle('capture_guard', mark('Ekran görüntüsünden gizle'), mark('Kasa veya gizli sekme açıkken pencere kayıtlarda siyah görünür')),
          {
            kind: 'select',
            key: 'clipboard_clear_secs',
            label: mark('Panodaki parola ne kadar kalsın'),
            hint: mark('Kopyaladığınız parola, kart ve kod bu süre sonra panodan silinir'),
            options: () => [[0, tx('Hiç silinmesin')], [30, tx('{0} saniye', 30)], [300, tx('{0} dakika', 5)], [3600, tx('1 saat')], [7200, tx('{0} saat', 2)]],
          },
          toggle('daily_rates', mark('Adres alanında döviz çevir'), mark('Döviz yazdığınızda Merkez Bankası’nın (TCMB) günlük kur listesini alır; yazdığınız gönderilmez')),
          toggle('clipboard_links', mark('Kopyalanan bağlantıyı öner'), mark('KUZGUN’a döndüğünüzde panodaki web adresini açmayı önerir')),
          toggle('parcel_card', mark('Kargo numarasını tanı'), mark('Panodaki kargo takip numarasını ana sayfada gösterir')),
        ],
      },
      {
        title: mark('Bu bilgisayarda kalanlar'),
        rows: [
          toggle('save_history', mark('Geçmişi kaydet')),
          toggle('recall', mark('Yerel hafıza'), mark('Okuduğunuz sayfaların yazısını şifreli saklar; sonra içinde geçenle ararsınız. Gizli sekmeler girmez'), (s) => !s.save_history),
        ],
      },
    ],
  },
  {
    id: 'search',
    title: mark('Arama ve temizlik'),
    groups: [
      {
        rows: [
          toggle('search_cockpit', mark('KUZGUN Arama'), mark('Google sonuçlarını reklamsız KUZGUN görünümünde gösterir (kapalıyken DuckDuckGo)')),
          toggle('cookie_banners', mark('Çerez kutularını reddet'), mark('Onay vermez; reddeder veya gizler')),
          toggle('youtube_cleaner', mark('YouTube reklam kutularını gizle'), mark('Reklam kutularını gizler, video reklamının sesini kısar; reklamı atlamaz. Yeni açılan sayfalarda geçerli olur')),
        ],
      },
    ],
  },
  {
    id: 'browsing',
    title: mark('Gezinme'),
    note: mark('Yeni açılan sayfalarda geçerli olur.'),
    groups: [
      {
        title: mark('Klavye ve fare'),
        rows: [
          { kind: 'custom', id: 'launcher', label: mark('Hızlı çubuk'), render: () => <LauncherSetting /> },
          toggle('link_hints', mark('Klavyeyle bağlantı seçme'), mark('Sayfada "f" tuşuna basınca her bağlantının üstünde bir harf belirir')),
          toggle('keyboard_mode', mark('Klavye kipi'), mark('Yazı kutusu dışında tek tuş yeter; sitelerin tek tuş kısayolları kapanır')),
          toggle('mouse_gestures', mark('Fare hareketleri'), mark('Sağ tuşu basılı sürükleyin: sola geri, sağa ileri, aşağı-sağa sekmeyi kapatır')),
          { kind: 'custom', id: 'keymap', label: mark('Kısayol haritası'), render: () => <KeyMap /> },
        ],
      },
      {
        title: mark('Sayfalarda'),
        rows: [
          toggle('link_preview', mark('Bağlantı ön izlemesi'), mark('Alt tuşuyla bir bağlantının üzerine gelince nereye gittiğini gösterir')),
          toggle('link_preview_hover', mark('Beklerken de ön izle'), mark('Alt tuşu olmadan, imleci bağlantıda tutmak yeter'), (s) => !s.link_preview),
          toggle('form_recovery', mark('Yarım yazıları koru'), mark('Yenilenen sayfada yazınız geri gelir; parola ve kart hariç')),
          toggle('auto_pip', mark('Video sizinle gelsin'), mark('Sekme değiştirince sesli video küçük pencerede sürer; site izin vermezse söylenir')),
          toggle('zoom_memory', mark('Yakınlaştırmayı hatırla'), mark('Bir sitede seçtiğiniz boyutu kasada saklar. Gizli ve tünelli sekmelerinki saklanmaz.')),
          toggle('video_memory', mark('Video hızını hatırla'), mark('Bir sitede seçtiğiniz oynatma hızını sonraki videolarda da kullanır')),
          toggle('change_highlight', mark('Yeni eklenenleri işaretle'), mark('Sık baktığınız sayfalarda son ziyaretten beri eklenen yazıları sarıya boyar'), (s) => !s.save_history),
          toggle('dictionary', mark('Çift tıklayınca anlamını göster'), mark('Sözcüğün anlamını yerel modelinizden alır; metin internete gitmez')),
        ],
      },
    ],
  },
  {
    id: 'speed',
    title: mark('Performans'),
    groups: [
      {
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
          toggle('battery_saver', mark('Pilde daha erken uyut'), mark('Fişten çekilince arkadaki sekmeler en geç 10 dakikada uyur'), (s) => !s.memory_saver),
          { kind: 'custom', id: 'never-sleep', label: mark('Hiç uyutulmayan siteler'), hint: mark('Bellek tasarrufu, istisna, hariç tut'), render: () => <NeverSleep /> },
          toggle('heavy_alert', mark('Aşırı kullanım uyarısı'), mark('Arkadaki bir sayfa çok işlemci veya bellek kullanınca bir kez bildirir')),
          toggle('preconnect', mark('Hızlı ön-bağlantı'), mark('Adres yazarken alan adını önceden çözer (gizli sekmede asla)')),
          toggle('game_mode_auto', mark('Oyun Modu: otomatik'), mark('Tam ekran oyunda sekmeleri uyutur, indirmeleri yavaşlatır')),
          { kind: 'custom', id: 'drawing', label: mark('Sayfa çizimi'), hint: mark('Otomatik, Optimize veya Uyumluluk; ekran okuyucu, bellek'), render: () => <DrawingSetting /> },
        ],
      },
    ],
  },
  {
    id: 'network',
    title: mark('Ağ'),
    groups: [
      {
        rows: [
          toggle('dpi_optimize', mark('Bağlantı kararlılığı iyileştirmesi'), mark('Bazı ağlarda açılmayan sitelere ulaşmayı kolaylaştırır; yalnız tarayıcıyı etkiler, oyunları yavaşlatmaz.')),
          { kind: 'custom', id: 'proxy', label: mark('Bağlantı kararlılığı iyileştirmesi'), render: (s) => <ProxyNote wanted={s.dpi_optimize} /> },
        ],
      },
    ],
  },
  {
    id: 'workspaces',
    title: mark('Çalışma alanları'),
    note: mark('Her alanın kendi sekmeleri, favorileri ve görünümü vardır. Hesapları ayırmak için “Oturumlar ayrı kalsın” gerekir.'),
    groups: [
      {
        rows: [
          { kind: 'custom', id: 'workspaces', label: mark('Çalışma alanları'), render: () => <WorkspaceSettings /> },
        ],
      },
      {
        title: mark('Site kuralları'),
        rows: [{ kind: 'custom', id: 'site-rules', label: mark('Site kuralları'), hint: mark('Bir site hep aynı alanda veya hesapta açılsın'), render: () => <SiteRules /> }],
      },
    ],
  },
  {
    id: 'vault',
    title: mark('Kasa'),
    groups: [
      {
        title: mark('Kilit'),
        rows: [
          { kind: 'custom', id: 'autolock', label: mark('Otomatik kilit'), render: () => <OnlyProtected say><AutoLockSetting /></OnlyProtected> },
          { kind: 'custom', id: 'hello', label: mark('Parmak iziyle açma'), render: () => <OnlyProtected><HelloSetting /></OnlyProtected> },
          { kind: 'custom', id: 'usb', label: mark('USB anahtarı'), render: () => <UsbKey /> },
        ],
      },
      {
        title: mark('Kurtarma ve koruma'),
        rows: [
          { kind: 'custom', id: 'recovery', label: mark('Kurtarma paketi'), render: () => <RecoverySetting /> },
          { kind: 'custom', id: 'shares', label: mark('Parola kurtarma parçaları'), render: () => <OnlyProtected><SharesSetting /></OnlyProtected> },
          { kind: 'custom', id: 'decoy', label: mark('Zorlama altında ikinci parola'), render: () => <OnlyProtected><DecoyVault /></OnlyProtected> },
        ],
      },
    ],
  },
  {
    id: 'downloads',
    title: mark('İndirmeler'),
    groups: [
      {
        rows: [
          { kind: 'custom', id: 'atlock', label: mark('Kasa kilitlendiğinde indirmeler'), hint: mark('Devam et, duraklat veya iptal et'), render: () => <AtLockSetting /> },
          { kind: 'select', key: 'download_limit_kbps', label: mark('İndirme başına hız sınırı'), options: () => LIMITS.map((kb): [number, string] => [kb, limitName(kb)]) },
        ],
      },
    ],
  },
  {
    id: 'snoozed',
    title: mark('Ertelenen sekmeler'),
    groups: [
      {
        rows: [
          { kind: 'custom', id: 'snoozed', label: mark('Ertelenen sekmeler'), render: () => <SnoozedList /> },
        ],
      },
    ],
  },
  {
    id: 'app',
    title: mark('Uygulama'),
    groups: [
      {
        rows: [
          { kind: 'custom', id: 'default', label: mark('Varsayılan tarayıcı'), render: () => <DefaultBrowser /> },
          action('import', mark('Başka tarayıcıdan geçiş'), mark('İçe aktar'), () => useUI.getState().openTool({ kind: 'import' })),
          { kind: 'select', key: 'ghost_decoy', label: mark('Panik ekranı kılığı'), options: () => [['news', tx('Haber tarayıcısı')], ['weather', tx('Hava durumu')]] },
        ],
      },
    ],
  },
  {
    id: 'updates',
    title: mark('Yazılım güncelleme'),
    groups: [
      { rows: [{ kind: 'custom', id: 'version', label: mark('Güncellemeleri denetle'), render: () => <UpdatePage /> }] },
      {
        title: mark('Nasıl güncellensin'),
        rows: [
          toggle('auto_update', mark('Kendiliğinden denetle'), mark('Uygulama ve filtre listesi, birkaç saatte bir')),
          toggle('update_download', mark('Arka planda indir'), mark('Kurmadan önce her zaman size sorulur'), (s) => !s.auto_update),
          toggle('update_metered', mark('Ölçülü bağlantıda da indir'), undefined, (s) => !s.auto_update || !s.update_download),
          { kind: 'custom', id: 'channel', label: mark('Beta sürümleri'), hint: mark('Yenilikler erken gelir, hatalar çıkabilir'), render: () => <Channel /> },
          { kind: 'custom', id: 'back', label: mark('Önceki sürüme dön'), render: () => <WayBack /> },
        ],
      },
    ],
  },
  {
    id: 'about',
    title: mark('Hakkında'),
    groups: [{ rows: [{ kind: 'custom', id: 'about', label: mark('Sürüm ve lisans'), render: () => <About /> }] }],
  },
];
