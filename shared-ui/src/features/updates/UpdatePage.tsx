// Settings → software update: where the update stands, one way on, and how it should go next time.
import { useEffect, useState } from 'react';
import { Button, Modal, Switch } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { Lockup } from '../brand/Brand';
import { Daylight } from './Daylight';
import { Forward, Progress } from './Install';
import { NewsDialog } from './News';
import { fixesSecurity, megabytes } from './notes';
import { day, headline, waiting } from './say';

const LIGHT = { idle: 0.35, checking: 0.35, current: 1, found: 0.45, downloading: 0.45, verifying: 0.85, ready: 0.92, installing: 0.92, offline: 0.12, failed: 0.12 } as const;

export function UpdatePage() {
  const u = useUI((s) => s.updater);
  const [news, setNews] = useState<{ notes: string; date: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const ui = useUI.getState();
  const { title, text } = headline(u);
  const running = ['checking', 'downloading', 'verifying', 'installing'].includes(u.stage);
  const facts = u.version
    ? [
        ...(u.date ? [[tx('Yayım tarihi'), day(u.date)]] : []),
        ...(u.size ? [[tx('Boyut'), megabytes(u.size)]] : []),
        [tx('Teknik sürüm'), u.version],
        [tx('İmza'), u.stage === 'ready' ? tx('Bilgi ve kurulum dosyası doğrulandı') : u.reason === 'signature' ? tx('Doğrulanamadı') : tx('Güncelleme bilgisi doğrulandı')],
      ]
    : [];
  const light = u.stage === 'downloading' && u.size ? 0.45 + 0.4 * (u.received / u.size) : LIGHT[u.stage];

  return (
    <div data-testid="update-page" data-stage={u.stage} className="kz-update -mx-4 overflow-hidden">
      <div className="relative px-6 pt-6 pb-5">
        <Daylight height={light} />
        <div className="relative">
          <div className="flex w-fit origin-left scale-75">
            <Lockup />
          </div>
          <div role="status" className="mt-6 min-h-[76px] max-w-[330px]">
            <h3 className="text-lg leading-snug font-semibold text-balance">{title}</h3>
            <p className="mt-1 text-[13px] text-pretty text-ink-dim">{text}</p>
            {waiting(u) && u.stage !== 'failed' && fixesSecurity(u.notes) && <p className="mt-1 text-[13px] font-medium">{tx('Güvenlik düzeltmesi içerir.')}</p>}
          </div>
          <div className="mt-3 min-h-4 max-w-[330px]">
            <Progress />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Forward />
            {!running && (!u.version || u.stage === 'offline') && (
              <Button variant="primary" onClick={() => void ui.checkUpdates()}>
                {u.stage === 'offline' || u.stage === 'failed' ? tx('Yeniden dene') : tx('Şimdi denetle')}
              </Button>
            )}
            {u.stage === 'downloading' && <Button onClick={() => void bridge.updateCancel()}>{tx('İndirmeyi durdur')}</Button>}
            {u.version && u.notes && (
              <Button variant="quiet" onClick={() => setNews({ notes: u.notes!, date: u.date })}>
                {tx('Yenilikleri göster')}
              </Button>
            )}
            {!u.version && u.installed?.notes && !running && (
              <Button variant="quiet" onClick={() => setNews(u.installed)}>
                {tx('Son güncellemenin yenilikleri')}
              </Button>
            )}
            {facts.length > 0 && (
              <Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? tx('Ayrıntıları gizle') : tx('Ayrıntıları göster')}
              </Button>
            )}
          </div>
        </div>
      </div>
      {open && facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 border-t border-line px-6 py-4 text-[13px]">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-ink-dim">{name}</dt>
              <dd className="min-w-0 break-words select-text">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {news && (
        <NewsDialog
          {...news}
          onClose={() => {
            setNews(null);
            if (u.news) void ui.seenUpdate();
          }}
        />
      )}
    </div>
  );
}

export function Channel() {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
  return (
    <Switch
      label={tx('Beta sürümleri')}
      description={tx('Yenilikler erken gelir, hatalar çıkabilir')}
      checked={!!settings.beta_channel}
      onChange={(beta_channel) => void useUI.getState().saveSettings({ ...settings, beta_channel })}
    />
  );
}

/** The version before this one, when there is a way back to it. */
export function WayBack() {
  const [previous, setPrevious] = useState<{ version: string; restores_vault: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Versions before 3.0.2 only know vaults with a password.
  const bare = useUI((s) => s.usage?.mode === 'standard' && !s.usage.has_password);
  useEffect(() => {
    void bridge.appPreviousVersion().then(setPrevious, () => {});
  }, []);
  const go = async () => {
    setBusy(true);
    await useUI.getState().rollback(previous!.version);
    // Only reached if it did not work.
    setBusy(false);
    setAsking(false);
  };
  return (
    <div className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2.5 text-[13px] font-medium">
      <span className="min-w-0">
        {tx('Önceki sürüme dön')}
        <span className="block text-xs font-normal text-ink-dim">{previous ? tx('Güncellemeden önceki sürüm: {0}', previous.version) : bare ? tx('Önceki sürümler parolasız kasayı açamaz. Dönmek için önce Korumalı kullanıma geçin.') : tx('Bu kopyada dönülebilecek bir sürüm yok.')}</span>
      </span>
      {previous && <Button onClick={() => setAsking(true)}>{tx('Geri dön…')}</Button>}
      {asking && previous && (
        <Modal
          title={tx('Önceki sürüme dön')}
          description={
            previous.restores_vault
              ? tx('Kasa güncellemeden önceki haline döner; sonradan eklediğiniz kayıtlar yeni sürümün yedeğinde kalır.')
              : tx('O sürümün imzalı kurulumu indirilip kurulur. Kasanız aynen kalır.')
          }
          onClose={() => !busy && setAsking(false)}
        >
          <div className="mt-4 flex items-center justify-end gap-2">
            {busy && (
              <p role="status" className="text-xs text-ink-dim">
                {tx('İndiriliyor ve doğrulanıyor…')}
              </p>
            )}
            <Button variant="quiet" disabled={busy} onClick={() => setAsking(false)}>
              {tx('Vazgeç')}
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void go()}>
              {tx('Dön ve yeniden başlat')}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
