// Shown once to whoever comes from 2.x. Nothing was changed for them; the new look is one press away.
import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { DEFAULT_THEME } from '../../lib/theme';
import { NO_WALLPAPER } from '../../lib/wallpapers';
import { useUI } from '../../store';
import { PlainLykia } from '../appearance/PlainLykia';

export function WhatsNew() {
  const theme = useUI((s) => s.vault?.data.theme);
  if (!theme) return null;
  const { saveTheme, closeWhatsNew, showToast } = useUI.getState();
  const wear = async () => {
    const before = theme;
    const { preset, light_preset, mode, accent_auto } = DEFAULT_THEME;
    await saveTheme({ ...theme, preset, light_preset, mode, accent_auto, wallpaper: { ...NO_WALLPAPER, id: 'lykia' } });
    await closeWhatsNew();
    showToast(tx('Lykia görünümüne geçildi.'), { label: tx('Geri al'), run: () => void useUI.getState().saveTheme(before) });
  };
  const points = [
    [tx('Görünüm'), tx('On iki tema, duvar kâğıtları, hareket ve yoğunluk seçenekleri.')],
    [tx('Sekmeler'), tx('Gruplar, önizleme penceresi, kayıtlı oturumlar ve kapanan işi geri getirme.')],
    [tx('Çizim ve PDF'), tx('Ekran görüntüsüne çizin, PDF’te arayın, not ekleyin, bilgiyi kalıcı karartın.')],
    [tx('Site izinleri'), tx('Kamera, konum ve bildirim siteye göre verilir; önce hep sorulur.')],
  ];
  return (
    <section aria-labelledby="whats-new" data-testid="whats-new" className="kz-news mx-auto w-full max-w-[620px] rounded-2xl p-5">
      <h2 id="whats-new" className="text-sm font-semibold">
        {tx('Lykia’da neler yeni?')}
      </h2>
      <p className="mt-1 text-[13px] text-ink-dim">{tx('Görünümünüz, ayarlarınız ve çalışma alanlarınız olduğu gibi duruyor.')}</p>
      <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-[13px] sm:grid-cols-2">
        {points.map(([name, text]) => (
          <div key={name}>
            <dt className="font-medium">{name}</dt>
            <dd className="text-ink-dim">{text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="quiet" onClick={() => void closeWhatsNew()}>
          {tx('Kapat')}
        </Button>
        <PlainLykia />
        <Button variant="primary" onClick={() => void wear()}>
          {tx('Lykia görünümüne geç')}
        </Button>
      </div>
    </section>
  );
}
