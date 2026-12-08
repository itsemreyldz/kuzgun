import { useEffect, useState } from 'react';
import { UsbKey } from './UsbKey';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import type { DecoyKind, Settings } from '../lib/types';
import { Button, Drawer, inputClass, Switch } from './ui';
import { HelloSetting } from './HelloSetting';
import { RecoverySetting } from './RecoverySetting';
import { DecoyVault, SnoozedList } from './SettingsExtras';

const SLEEP_CHOICES = [5, 15, 30, 60, 120];

export function SettingsDrawer() {
  const settings = useUI((s) => s.vault?.data.settings);
  const info = useUI((s) => s.info);
  // What this run actually does; the switch takes effect after a restart.
  const [proxied, setProxied] = useState<boolean | null>(null);
  useEffect(() => {
    void bridge.dpiRunning().then(setProxied, () => {});
  }, []);
  if (!settings) return null;
  const set = (patch: Partial<Settings>) => void useUI.getState().saveSettings({ ...settings, ...patch });
  const minutes = SLEEP_CHOICES.includes(settings.sleep_after_minutes)
    ? SLEEP_CHOICES
    : [...SLEEP_CHOICES, settings.sleep_after_minutes].sort((a, b) => a - b);

  const group = 'divide-y divide-line px-4';
  const heading = 'telemetry px-4 pt-4 pb-1 text-ink-faint';
  return (
    <Drawer title="Ayarlar" onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <h3 className={heading}>GÖRÜNÜM</h3>
        <div className={group}>
          <div className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            Tema ve renkler
            <Button onClick={() => useUI.getState().setThemeOpen(true)}>Temayı seç</Button>
          </div>
          <Switch label="Alt durum çubuğu" description="Kapatınca sayfa pencerenin altına kadar uzar" checked={settings.show_status_bar} onChange={(v) => set({ show_status_bar: v })} />
          <Switch label="Dikey sekmeler" description="Sekmeleri solda alt alta gösterir" checked={settings.vertical_tabs} onChange={(v) => set({ vertical_tabs: v })} />
          <Switch label="Aynı siteyi grupla" description="Aynı sitenin sekmeleri renkli bir başlık altında toplanır" checked={settings.group_tabs} onChange={(v) => set({ group_tabs: v })} />
          <Switch label="Siteleri koyu aç" description="Açık renkli sayfaları resimleri bozmadan koyulaştırır; yeni açılan sayfalarda geçerli olur" checked={settings.auto_dark} onChange={(v) => set({ auto_dark: v })} />
          <label className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            <span>
              Göz dinlendirme
              <span className="block text-xs font-normal text-ink-dim">Sayfalardaki mavi ışığı azaltır</span>
            </span>
            <select value={settings.warm_filter} onChange={(e) => set({ warm_filter: Number(e.target.value) })} className={`${inputClass} !w-32`}>
              <option value={0}>Kapalı</option>
              <option value={12}>Hafif</option>
              <option value={22}>Orta</option>
              <option value={35}>Güçlü</option>
            </select>
          </label>
          <label className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            <span>
              Dijital gün batımı
              <span className="block text-xs font-normal text-ink-dim">Bu saatten sabah 06:00'ya kadar ekranı sıcak tona çeker, değer uyarılarını sessizce biriktirir</span>
            </span>
            <select value={settings.sunset_at} onChange={(e) => set({ sunset_at: e.target.value })} className={`${inputClass} !w-32`}>
              <option value="">Kapalı</option>
              {['18:00', '19:00', '20:00', '21:00', '22:00', '23:00'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <Switch label="Sesleri sırayla duyur" description="Yeni bir sekme ses çıkarınca diğerleri kısılır" checked={settings.auto_duck} onChange={(v) => set({ auto_duck: v })} />
        </div>

        <h3 className={heading}>GİZLİLİK</h3>
        <div className={group}>
          <Switch label="Kalkan" description="Reklam ve izleyici engelleme" checked={settings.shield_enabled} onChange={(v) => set({ shield_enabled: v })} />
          <Switch
            label="Üçüncü taraf çerezleri engelle"
            description="Değişiklik KUZGUN yeniden başlatıldığında geçerli olur"
            checked={settings.block_third_party_cookies}
            onChange={(v) => set({ block_third_party_cookies: v })}
          />
          <Switch
            label="Parmak izi koruması"
            description="Yeni açılan sayfalarda geçerli olur"
            checked={settings.fingerprint_guard}
            onChange={(v) => set({ fingerprint_guard: v })}
          />
          <Switch label="Kargo numarasını tanı" description="Ana sayfa açıkken panodaki metne bakar, kargo takip numarası varsa kart gösterir; hiçbir yere göndermez" checked={settings.parcel_card} onChange={(v) => set({ parcel_card: v })} />
          <Switch label="Ödeme adresi koruması" description="Kopyaladığınız IBAN veya cüzdan adresi başka bir programca değiştirilirse geri koyar" checked={settings.clipboard_guard} onChange={(v) => set({ clipboard_guard: v })} />
          <Switch label="Görüşmelerde ağ adresini gizle" description="Görüntülü görüşme siteleri ev ağınızdaki adresleri öğrenemez; yeniden başlatınca geçerli olur" checked={settings.webrtc_guard} onChange={(v) => set({ webrtc_guard: v })} />
          <Switch label="Takip kodlarını temizle" description="Bağlantılardaki sizi izleyen ekleri açmadan önce siler" checked={settings.strip_tracking} onChange={(v) => set({ strip_tracking: v })} />
          <Switch label="Taklit adres uyarısı" description="Tanıdık bir siteyi taklit eden adresleri açmadan önce sorar" checked={settings.lookalike_warning} onChange={(v) => set({ lookalike_warning: v })} />
          <Switch label="Parolasız Wi-Fi koruması" description="Herkese açık ağda şifresiz sayfaları açmadan önce sorar" checked={settings.public_wifi_shield} onChange={(v) => set({ public_wifi_shield: v })} />
          <Switch label="Ekran görüntüsünden gizle" description="Kasa veya gizli sekme açıkken pencere kayıtlarda siyah görünür" checked={settings.capture_guard} onChange={(v) => set({ capture_guard: v })} />
          <Switch label="Geçmişi kaydet" checked={settings.save_history} onChange={(v) => set({ save_history: v })} />
        </div>

        <h3 className={heading}>ARAMA VE SAYFA TEMİZLİĞİ</h3>
        <div className={group}>
          <Switch
            label="KUZGUN Arama"
            description="Google sonuçlarını reklamsız KUZGUN görünümünde gösterir (kapalıyken DuckDuckGo)"
            checked={settings.search_cockpit}
            onChange={(v) => set({ search_cockpit: v })}
          />
          <Switch
            label="Çerez kutularını reddet"
            description="Onay vermez; reddeder veya gizler"
            checked={settings.cookie_banners}
            onChange={(v) => set({ cookie_banners: v })}
          />
          <Switch
            label="YouTube reklamlarını atla"
            description="Yeni açılan sayfalarda geçerli olur"
            checked={settings.youtube_cleaner}
            onChange={(v) => set({ youtube_cleaner: v })}
          />
        </div>

        <h3 className={heading}>GEZİNME KOLAYLIKLARI</h3>
        <p className="px-4 pb-1 text-xs text-ink-dim">Yeni açılan sayfalarda geçerli olur.</p>
        <div className={group}>
          <Switch label="Klavyeyle bağlantı seçme" description='Sayfada "f" tuşuna basınca her bağlantının üstünde bir harf belirir' checked={settings.link_hints} onChange={(v) => set({ link_hints: v })} />
          <Switch label="Fare hareketleri" description="Sağ tuşu basılı sürükleyin: sola geri, sağa ileri, aşağı-sağa sekmeyi kapatır" checked={settings.mouse_gestures} onChange={(v) => set({ mouse_gestures: v })} />
          <Switch label="Bağlantı ön izlemesi" description="Alt tuşuyla bir bağlantının üzerine gelince nereye gittiğini gösterir" checked={settings.link_preview} onChange={(v) => set({ link_preview: v })} />
          <Switch label="Beklerken de ön izle" description="Alt tuşu olmadan, imleci bağlantıda tutmak yeter" checked={settings.link_preview_hover} disabled={!settings.link_preview} onChange={(v) => set({ link_preview_hover: v })} />
          <Switch label="Yarım yazıları koru" description="Sayfa kapanır veya yenilenirse yazdıklarınız geri gelir; parola ve kart alanları hariç, yalnız bellekte" checked={settings.form_recovery} onChange={(v) => set({ form_recovery: v })} />
          <Switch label="Video hızını hatırla" description="Bir sitede seçtiğiniz oynatma hızını sonraki videolarda da kullanır" checked={settings.video_memory} onChange={(v) => set({ video_memory: v })} />
          <Switch label="Yeni eklenenleri işaretle" description="Sık baktığınız sayfalarda son ziyaretten beri eklenen yazıları sarıya boyar" checked={settings.change_highlight} disabled={!settings.save_history} onChange={(v) => set({ change_highlight: v })} />
          <Switch label="Çift tıklayınca anlamını göster" description="Sözcüğün anlamını yerel modelinizden alıp yanında gösterir; metin internete gitmez" checked={settings.dictionary} onChange={(v) => set({ dictionary: v })} />
        </div>

        <h3 className={heading}>PERFORMANS</h3>
        <div className={group}>
          <Switch
            label="Sekme uyutma"
            description="Pasif sekmelerin belleğini boşaltır; seçince yeniden yüklenir"
            checked={settings.memory_saver}
            onChange={(v) => set({ memory_saver: v })}
          />
          <label className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            Uyutma süresi
            <select
              value={settings.sleep_after_minutes}
              disabled={!settings.memory_saver}
              onChange={(e) => set({ sleep_after_minutes: Number(e.target.value) })}
              className={`${inputClass} !w-32 disabled:opacity-40`}
            >
              {minutes.map((m) => (
                <option key={m} value={m}>
                  {m} dakika
                </option>
              ))}
            </select>
          </label>
          <Switch
            label="Hızlı ön-bağlantı"
            description="Adres yazarken alan adını önceden çözer (gizli sekmede asla)"
            checked={settings.preconnect}
            onChange={(v) => set({ preconnect: v })}
          />
          <Switch
            label="Oyun Modu: otomatik"
            description="Tam ekran oyunda sekmeleri uyutur, indirmeleri yavaşlatır"
            checked={settings.game_mode_auto}
            onChange={(v) => set({ game_mode_auto: v })}
          />
        </div>

        <h3 className={heading}>AĞ</h3>
        <div className={group}>
          <Switch
            label="Bağlantı kararlılığı iyileştirmesi"
            description="Bazı ağlarda açılmayan sitelere ulaşmayı kolaylaştırır; yalnız tarayıcıyı etkiler, oyunları yavaşlatmaz."
            checked={settings.dpi_optimize}
            onChange={(v) => set({ dpi_optimize: v })}
          />
          <p className="py-2 text-xs text-ink-dim">
            Açıkken alan adları Cloudflare (1.1.1.1) veya Google (8.8.8.8) DoH hizmetine sorulur. VPN değildir; IP adresinizi gizlemez.
          </p>
          {proxied !== null && proxied !== settings.dpi_optimize && (
            <div className="flex min-h-11 items-center justify-between gap-3" role="status">
              <span className="text-xs text-warn">Yeniden başlatınca geçerli olur</span>
              <Button onClick={() => void bridge.appRelaunch()}>Şimdi yeniden başlat</Button>
            </div>
          )}
        </div>

        <h3 className={heading}>KASAYI AÇMA</h3>
        <div className={group}>
          <HelloSetting />
        </div>

        <h3 className={heading}>KURTARMA PAKETİ</h3>
        <div className={group}>
          <RecoverySetting />
        </div>

        <h3 className={heading}>ZORLAMA ALTINDA İKİNCİ PAROLA</h3>
        <DecoyVault />

        <h3 className={heading}>USB ANAHTARI</h3>
        <UsbKey />

        <h3 className={heading}>ERTELENEN SEKMELER</h3>
        <SnoozedList />

        <h3 className={heading}>UYGULAMA</h3>
        <div className={group}>
          <div className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            Başka tarayıcıdan geçiş
            <Button onClick={() => useUI.getState().openTool({ kind: 'import' })}>İçe aktar</Button>
          </div>
          <Switch label="Otomatik güncelleme" description="İmzalı sürümler ve filtre listesi" checked={settings.auto_update} onChange={(v) => set({ auto_update: v })} />
          <label className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
            Panik ekranı kılığı
            <select value={settings.ghost_decoy} onChange={(e) => set({ ghost_decoy: e.target.value as DecoyKind })} className={`${inputClass} !w-40`}>
              <option value="news">Haber tarayıcısı</option>
              <option value="weather">Hava durumu</option>
            </select>
          </label>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="telemetry text-ink-faint">
              v{info?.version}
              {info?.portable ? ' • PORTABLE' : ''}
            </span>
            <Button onClick={() => void useUI.getState().checkUpdates()}>Güncellemeleri denetle</Button>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
