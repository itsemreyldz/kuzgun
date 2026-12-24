import { locale, tx } from '../../lib/lang';
import type { UpdateStatus } from '../../lib/types';

export const day = (when: string | number) => new Date(when).toLocaleDateString(locale(), { dateStyle: 'long' });
const moment = (when: number) => new Date(when).toLocaleString(locale(), { dateStyle: 'long', timeStyle: 'short' });

const REASONS: Record<NonNullable<UpdateStatus['reason']>, () => string> = {
  signature: () => tx('İmza doğrulanamadı; dosya kullanılmadı. Çalışan sürüm ve verileriniz aynen duruyor.'),
  integrity: () => tx('İndirilen dosya eksik veya bozuk; silindi. Çalışan sürüm ve verileriniz aynen duruyor.'),
  disk: () => tx('Diskte yeterli yer yok. Biraz yer açıp yeniden deneyin.'),
  network: () => tx('İndirme yarıda kaldı. Bağlantı gelince yeniden deneyin.'),
  installer: () => tx('Kurulum tamamlanmadı; önceki sürüm çalışıyor. Yeniden deneyebilirsiniz.'),
  manifest: () => tx('Güncelleme bilgisi okunamadı. Daha sonra yeniden deneyin.'),
};

/** What the screen says first, and the quieter line under it. "Up to date" is said only after a good answer. */
export function headline(u: UpdateStatus): { title: string; text: string } {
  const checked = u.checked_ms ? tx('Son denetim: {0}', moment(u.checked_ms)) : tx('Henüz denetlenmedi.');
  switch (u.stage) {
    case 'checking':
      return { title: tx('Güncelleme aranıyor…'), text: checked };
    case 'current':
      return { title: tx('KUZGUN Lykia güncel.'), text: checked };
    case 'found':
      return { title: tx('KUZGUN Lykia için yeni bir güncelleme var.'), text: u.metered ? tx('Bağlantınız ölçülü olduğu için indirme size bırakıldı.') : checked };
    case 'downloading':
      return { title: tx('Güncelleme indiriliyor'), text: tx('Bu sırada KUZGUN’u kullanabilirsiniz.') };
    case 'verifying':
      return { title: tx('Güncelleme doğrulanıyor'), text: tx('İmza ve içerik denetleniyor.') };
    case 'ready':
      return { title: tx('Güncelleme hazır.'), text: tx('İmzası doğrulandı. Sekmeleriniz yeniden açılınca geri gelir.') };
    case 'installing':
      return { title: tx('Güncelleme kuruluyor'), text: tx('KUZGUN kapanıp yeniden açılacak.') };
    case 'offline':
      return { title: tx('Denetlenemedi: bağlantı yok.'), text: checked };
    case 'failed':
      return { title: u.reason === 'manifest' ? tx('Denetlenemedi.') : tx('Güncelleme tamamlanamadı.'), text: REASONS[u.reason ?? 'manifest']() };
    default:
      return { title: tx('Yazılım güncelleme'), text: checked };
  }
}

/** An update is known and waits for the user. */
export const waiting = (u: UpdateStatus) => !!u.version && ['found', 'ready', 'failed'].includes(u.stage);
