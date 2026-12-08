// "A new version is ready". A strip under the toolbar, with the card at its right end:
// pages are native windows drawn above the interface, so a floating box would be hidden.

import { tx } from '../../lib/lang';
import { Button } from '../../components/ui';
import { useUI } from '../../store';
import { DownloadProgress } from './Progress';
import { summary } from './notes';

const REMIND_AFTER_MS = 24 * 60 * 60_000;

export function UpdateCard() {
  const update = useUI((s) => s.update);
  const hiddenUntil = useUI((s) => s.updateHiddenUntil);
  const portable = useUI((s) => s.info?.portable ?? false);
  if (!update || Date.now() < hiddenUntil) return null;
  const points = summary(update.notes);
  const title = tx('Yeni Güncelleme Hazır (v{0})', update.version);
  return (
    <div className="flex shrink-0 justify-end border-b border-line bg-ground px-3 py-2">
      <section aria-label={title} data-testid="update-card" className="flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-accent/50 bg-surface px-3 py-2">
        <div className="min-w-0 max-w-md">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          {points.length > 0 && (
            <p className="truncate text-xs text-ink-dim" title={points.join('\n')}>
              {points.join(' · ')}
            </p>
          )}
        </div>
        <DownloadProgress />
        <Button variant="primary" onClick={() => void useUI.getState().installUpdate()}>
          {portable ? tx('İndirme sayfasını aç') : tx('Şimdi Güncelle ve Yeniden Başlat')}
        </Button>
        <Button variant="quiet" onClick={() => useUI.setState({ updateHiddenUntil: Date.now() + REMIND_AFTER_MS })}>
          {tx('Sonra Hatırlat')}
        </Button>
      </section>
    </div>
  );
}
