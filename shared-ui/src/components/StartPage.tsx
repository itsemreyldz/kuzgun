import { useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { titleFor } from '../lib/url';
import { LiquidAurora, SpotlightCard } from './fx';
import { Button, Field, GlassPanel, Switch } from './ui';
import { ArrowIcon, CloseIcon, RefreshIcon, StarIcon } from './icons';

function Tile({ label, value, tone }: { label: string; value: number | string; tone?: 'ghost' | 'accent' }) {
  return (
    <SpotlightCard className="p-4" spotlight={tone === 'ghost' ? 'var(--kz-ghost)' : 'var(--kz-accent)'}>
      <p className="telemetry text-ink-dim">{label}</p>
      <p className={`mt-1 font-mono text-3xl font-semibold tabular-nums ${tone === 'ghost' ? 'text-ghost' : tone === 'accent' ? 'text-accent' : ''}`}>
        {value}
      </p>
    </SpotlightCard>
  );
}

/** New-tab surface: live shield numbers, search, bookmarks, update status. */
export function StartPage({ tabId }: { tabId: string }) {
  const stats = useUI((s) => s.stats);
  const vault = useUI((s) => s.vault);
  const update = useUI((s) => s.update);
  const navigate = useUI((s) => s.navigate);
  const addBookmark = useUI((s) => s.addBookmark);
  const removeBookmark = useUI((s) => s.removeBookmark);
  const saveSettings = useUI((s) => s.saveSettings);
  const checkUpdates = useUI((s) => s.checkUpdates);
  const installUpdate = useUI((s) => s.installUpdate);

  const [query, setQuery] = useState('');
  const [bmTitle, setBmTitle] = useState('');
  const [bmUrl, setBmUrl] = useState('');
  const settings = vault?.data.settings;

  const go = (e: FormEvent) => {
    e.preventDefault();
    void navigate(tabId, query);
    setQuery('');
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    await addBookmark(bmTitle, bmUrl);
    setBmTitle('');
    setBmUrl('');
  };

  return (
    <div className="relative isolate h-full overflow-y-auto bg-black p-4 sm:p-8" data-testid="start-page">
      <LiquidAurora opacity={0.3} className="-z-10" />
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        <form onSubmit={go} className="flex gap-2" role="search">
          <label htmlFor={`q-${tabId}`} className="sr-only">
            Ara veya adres gir
          </label>
          <input
            id={`q-${tabId}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ara veya adres gir"
            autoComplete="off"
            spellCheck={false}
            className="glass min-h-12 flex-1 rounded-2xl px-4 text-base placeholder:text-ink-dim/70 focus:border-accent"
          />
          <Button type="submit" variant="primary" aria-label="Git" className="min-h-12 px-5">
            <ArrowIcon />
          </Button>
        </form>

        {update && (
          <SpotlightCard beam className="flex flex-wrap items-center justify-between gap-3 border-accent/40 p-4" role="status">
            <p className="text-sm">
              <strong className="text-accent">Yeni sürüm hazır:</strong> KUZGUN {update.version}
              {update.downloaded ? ' (indirildi, imza doğrulandı)' : ''}
            </p>
            <Button variant="primary" onClick={() => void installUpdate()}>
              Yükle ve yeniden başlat
            </Button>
          </SpotlightCard>
        )}

        <section aria-labelledby="sh-h">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="sh-h" className="telemetry text-ink-dim">
              KALKAN • {stats?.enabled === false ? 'KAPALI' : 'AKTİF'} • {stats?.rules ?? 0} KURAL
              {stats?.list_version ? ` • v${stats.list_version}` : ''}
            </h2>
            <Button variant="quiet" onClick={() => void checkUpdates()} aria-label="Güncellemeleri denetle">
              <RefreshIcon /> <span className="hidden sm:inline">Güncellemeleri denetle</span>
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Tile label="ENGELLENEN" value={stats?.blocked_total ?? 0} tone="accent" />
            <Tile label="İZLEYİCİ" value={stats?.trackers ?? 0} tone="ghost" />
            <Tile label="REKLAM" value={stats?.ads ?? 0} tone="ghost" />
            <Tile label="PARMAK İZİ" value={stats?.fingerprints ?? 0} tone="ghost" />
            <Tile label="ÇEREZ" value={stats?.cookies ?? 0} tone="ghost" />
          </div>
        </section>

        {settings && (
          <GlassPanel className="divide-y divide-line px-4">
            <Switch
              label="Kalkan"
              checked={settings.shield_enabled}
              onChange={(v) => void saveSettings({ ...settings, shield_enabled: v })}
            />
            <Switch
              label="Otomatik güncelleme"
              description="İmzalı sürümler ve filtre listesi"
              checked={settings.auto_update}
              onChange={(v) => void saveSettings({ ...settings, auto_update: v })}
            />
          </GlassPanel>
        )}

        <section aria-labelledby="bm-h">
          <h2 id="bm-h" className="telemetry mb-2 flex items-center gap-2 text-ink-dim">
            <StarIcon width={14} height={14} /> YER İMLERİ
          </h2>
          {vault && vault.data.bookmarks.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {vault.data.bookmarks.map((b) => (
                <li key={b.id}>
                  <SpotlightCard className="flex items-center rounded-xl">
                  <button
                    type="button"
                    onClick={() => void navigate(tabId, b.url)}
                    className="min-h-12 min-w-0 flex-1 cursor-pointer px-4 text-left hover:text-accent"
                  >
                    <span className="block truncate text-sm font-medium">{b.title}</span>
                    <span className="block truncate font-mono text-xs text-ink-dim">{titleFor(b.url)}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${b.title} yer imini sil`}
                    onClick={() => void removeBookmark(b.id)}
                    className="min-h-12 min-w-12 cursor-pointer text-ink-dim hover:text-ghost"
                  >
                    <CloseIcon className="mx-auto" width={18} height={18} />
                  </button>
                  </SpotlightCard>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-dim">Henüz yer imi yok. Aşağıdan ekleyin; kasanızda şifreli saklanır.</p>
          )}
          <form onSubmit={add} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
            <Field label="Başlık" value={bmTitle} onChange={(e) => setBmTitle(e.target.value)} maxLength={200} />
            <Field label="Adres" value={bmUrl} onChange={(e) => setBmUrl(e.target.value)} inputMode="url" placeholder="https://" />
            <Button type="submit" disabled={!bmUrl.trim()}>
              Ekle
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
