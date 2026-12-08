// Extension manager. Loaded only when opened (React.lazy).

import { tx } from '../lib/lang';
import { useEffect, useRef, useState } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { ExtensionInfo, InstalledExtensions } from '../lib/types';
import { Button, Drawer, Empty, Modal, Switch } from './ui';
import { PuzzleIcon } from './icons';

const PERMISSIONS: Record<string, string> = {
  get storage() {
    return tx('Kendi ayrı deposuna veri yazar');
  },
  get unlimitedStorage() {
    return tx('Deposunda sınırsız yer kullanır');
  },
  get scripting() {
    return tx('Sayfalara betik ekler');
  },
  get activeTab() {
    return tx('Tıkladığınızda geçerli sayfaya erişir');
  },
  get tabs() {
    return tx('Açık sekmelerin adres ve başlıklarını görür');
  },
  get cookies() {
    return tx('Çerezleri okur ve değiştirir');
  },
  get webRequest() {
    return tx('Ağ isteklerini görür');
  },
  get declarativeNetRequest() {
    return tx('Ağ isteklerini engeller veya yönlendirir');
  },
  get webNavigation() {
    return tx('Gezinmeleri izler');
  },
  get history() {
    return tx('Sayfa motorunun geçmişine erişir');
  },
  get downloads() {
    return tx('İndirmeleri yönetir');
  },
  get clipboardRead() {
    return tx('Panoyu okur (kopyaladığınız parolalar dahil)');
  },
  get clipboardWrite() {
    return tx('Panoya yazar');
  },
  get notifications() {
    return tx('Bildirim gösterir');
  },
  get alarms() {
    return tx('Zamanlanmış iş çalıştırır');
  },
  get contextMenus() {
    return tx('Sağ tık menüsüne öğe ekler');
  },
};

const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

function reach(e: ExtensionInfo): string {
  if (e.all_sites) return tx('Ziyaret ettiğiniz her sayfayı okuyabilir ve değiştirebilir; yazdığınız ve doldurduğunuz parolalar dahil.');
  if (e.hosts.length) return tx('Aşağıdaki sitelerde sayfaları okuyabilir ve değiştirebilir; oralarda yazdığınız ve doldurduğunuz parolalar dahil.');
  return tx('Kurulumda hiçbir siteye sürekli erişim istemiyor.');
}

function Permissions({ entry }: { entry: ExtensionInfo }) {
  return (
    <div className="space-y-2 text-[13px]">
      <p className={entry.hosts.length || entry.all_sites ? 'text-warn' : 'text-ink-dim'}>{reach(entry)}</p>
      {entry.hosts.length > 0 && (
        <ul aria-label={tx('Siteler')} className="font-mono text-[11px] text-ink-dim">
          {entry.hosts.map((h) => (
            <li key={h} className="break-all">
              {h}
            </li>
          ))}
        </ul>
      )}
      {entry.permissions.length > 0 && (
        <ul aria-label={tx('İzinler')} className="space-y-0.5">
          {entry.permissions.map((p) => (
            <li key={p}>
              <code className="font-mono text-[11px]">{p}</code>
              {PERMISSIONS[p] && <span className="text-ink-dim"> — {PERMISSIONS[p]}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Item({
  entry,
  running,
  onChange,
}: {
  entry: ExtensionInfo;
  running: boolean;
  onChange: (op: Promise<InstalledExtensions>) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const open = (page: 'popup' | 'options') => void bridge.extensionsOpen(entry.id, page).catch(complain);
  const usable = running && entry.enabled;
  return (
    <li className="rounded-md border border-line bg-obsidian p-2.5">
      <Switch
        label={entry.name}
        description={`v${entry.version}${entry.description ? ` • ${entry.description}` : ''}`}
        checked={entry.enabled}
        onChange={(v) => onChange(bridge.extensionsSetEnabled(entry.id, v))}
      />
      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-ink-dim hover:text-ink">{tx('İzinleri göster')}</summary>
        <div className="mt-2">
          <Permissions entry={entry} />
        </div>
      </details>
      <div className="mt-2 flex justify-end gap-1">
        {entry.popup && (
          <Button aria-label={tx('Aç: {0}', entry.name)} disabled={!usable} onClick={() => open('popup')}>
            {tx('Aç')}
          </Button>
        )}
        {entry.options && (
          <Button variant="quiet" aria-label={tx('Seçenekler: {0}', entry.name)} disabled={!usable} onClick={() => open('options')}>
            {tx('Seçenekler')}
          </Button>
        )}
        {confirming ? (
          <Button
            variant="danger"
            aria-label={tx('Kaldırmayı onayla: {0}', entry.name)}
            onClick={() => onChange(bridge.extensionsRemove(entry.id))}
            onBlur={() => setConfirming(false)}
            autoFocus
          >
            {tx('Kaldır')}
          </Button>
        ) : (
          <Button variant="quiet" aria-label={tx('Kaldır: {0}', entry.name)} onClick={() => setConfirming(true)}>
            {tx('Kaldır')}
          </Button>
        )}
      </div>
    </li>
  );
}

export default function ExtensionsDrawer() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [installed, setInstalled] = useState<InstalledExtensions | null>(null);
  const [review, setReview] = useState<ExtensionInfo | null>(null);
  const staged = useRef(false);
  staged.current = review !== null;

  useEffect(() => {
    void bridge.extensionsList().then(setInstalled, complain);
    return () => {
      if (staged.current) void bridge.extensionsDiscard();
    };
  }, []);

  if (!settings) return null;
  const enabled = settings.extensions_enabled;
  const apply = (op: Promise<InstalledExtensions>) => void op.then(setInstalled, complain);
  const pick = (kind: 'folder' | 'archive') => void bridge.extensionsPick(kind).then(setReview, complain);

  // The review replaces the panel, so Escape closes only the review.
  if (review) {
    const cancel = () => {
      setReview(null);
      void bridge.extensionsDiscard();
    };
    return (
      <Modal title={tx('{0} {1} yüklensin mi?', review.name, review.version)} description={review.description || undefined} onClose={cancel} className="max-w-md">
        <div className="mt-4 space-y-3">
          <Permissions entry={review} />
          <p className="text-xs text-ink-dim">
            {tx('Arşivlerin imzası doğrulanmaz ve eklentiler kendiliğinden güncellenmez. Yalnız güvendiğiniz kaynaktan yükleyin.')}
          </p>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="quiet" onClick={cancel} data-autofocus>
            {tx('Vazgeç')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              const id = review.id;
              setReview(null);
              apply(bridge.extensionsInstall(id));
            }}
          >
            {tx('Eklentiyi yükle')}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Drawer title={tx('Eklentiler')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <Button className="w-full" onClick={() => useUI.getState().setPanel('addons')}>
          {tx('Yerleşik eklentiler')}
        </Button>
        <section className="rounded-lg border border-dashed border-line-strong p-3" aria-label={tx('Eklenti mağazası')}>
          <p className="text-[13px] font-semibold">{tx('Eklenti Mağazası Geliştiriliyor (Yakında)')}</p>
          <p className="mt-1 text-xs text-ink-dim">{tx('Şimdilik bir eklentiyi aşağıdan, bilgisayarınızdaki klasör veya arşivden yükleyebilirsiniz.')}</p>
        </section>
        <Switch
          label={tx('Eklenti desteği')}
          description={tx('Manifest V3 eklentileri, yalnız sizin yükledikleriniz')}
          checked={enabled}
          onChange={(v) => void useUI.getState().saveSettings({ ...settings, extensions_enabled: v })}
        />
        {installed && installed.running !== enabled && (
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-xs text-warn">{tx('Yeniden başlatınca geçerli olur')}</span>
            <Button onClick={() => void bridge.appRelaunch()}>{tx('Şimdi yeniden başlat')}</Button>
          </div>
        )}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={!enabled} onClick={() => pick('folder')}>
            {tx('Klasörden yükle')}
          </Button>
          <Button className="flex-1" disabled={!enabled} onClick={() => pick('archive')}>
            {tx('Arşivden yükle')}
          </Button>
        </div>
        {installed?.items.length ? (
          <ul className="space-y-2" aria-label={tx('Yüklü eklentiler')}>
            {installed.items.map((e) => (
              <Item key={e.id} entry={e} running={installed.running} onChange={apply} />
            ))}
          </ul>
        ) : (
          installed && (
            <Empty icon={<PuzzleIcon width={24} height={24} />} title={tx('Yüklü eklenti yok')}>
              {tx('manifest.json içeren bir klasör ya da .zip / .crx arşivi seçin.')}
            </Empty>
          )
        )}
      </div>
      <p className="border-t border-line p-3 text-xs text-ink-dim">
        {tx('Eklentiler kasaya ve arayüze erişemez, gizli sekmede çalışmaz. Bazı Chrome özellikleri yoktur; sayfayı yenileyin.')}
      </p>
    </Drawer>
  );
}
