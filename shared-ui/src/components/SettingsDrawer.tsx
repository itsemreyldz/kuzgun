import { useUI } from '../store';
import type { DecoyKind, Settings } from '../lib/types';
import { Button, Drawer, inputClass, Switch } from './ui';

const SLEEP_CHOICES = [5, 15, 30, 60, 120];

export function SettingsDrawer() {
  const settings = useUI((s) => s.vault?.data.settings);
  const info = useUI((s) => s.info);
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
          <Switch label="Geçmişi kaydet" checked={settings.save_history} onChange={(v) => set({ save_history: v })} />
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
        </div>

        <h3 className={heading}>UYGULAMA</h3>
        <div className={group}>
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
