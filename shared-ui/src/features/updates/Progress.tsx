import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { arrived } from './notes';

/** The download as it happens; nothing when no download is running. */
export function DownloadProgress() {
  const progress = useUI((s) => s.updateProgress);
  if (!progress) return null;
  const { received, total } = progress;
  return (
    <div className="flex min-w-40 items-center gap-2">
      <progress
        aria-label={tx('Güncelleme indiriliyor')}
        className="h-1.5 w-32 accent-accent"
        {...(total ? { value: received, max: total } : {})}
      />
      <span className="telemetry text-ink-dim">{arrived(received, total)}</span>
    </div>
  );
}
