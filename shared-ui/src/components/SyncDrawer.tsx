// Device sync without a server: a direct exchange on the local network, or an
// encrypted file. Loaded only when opened (React.lazy).

import { tx } from '../lib/lang';
import { copiedNote } from '../lib/clipboard';
import { useEffect, useState, type FormEvent } from 'react';
import { part } from '../lib/part';
import { useUI, vaultTurn } from '../store';
import { bridge } from '../lib/bridge';
import { problem } from './syncProblem';
import { pairingLinkIn } from '../lib/qrScan';
import type { ExportedPackage, SyncEvent, SyncOffer, SyncReport } from '../lib/types';
import { Button, Drawer, Field } from './ui';
import { QrImage } from './QrImage';
import Bridge from '../features/mesh/Bridge';

// The QR decoder is loaded only when the camera is asked for.
const ScanQr = part(() => import('./ScanQr'));

export function describeReport(r: SyncReport): string {
  const counts: [number, string][] = [
    [r.bookmarks_added, tx('yer imi eklendi')],
    [r.bookmarks_updated, tx('yer imi güncellendi')],
    [r.bookmarks_removed, tx('yer imi silindi')],
    [r.passwords_added, tx('parola eklendi')],
    [r.passwords_updated, tx('parola güncellendi')],
    [r.passwords_removed, tx('parola silindi')],
    [r.tabs.length, tx('açık sekme alındı')],
  ];
  const flags: [boolean, string][] = [
    [r.folders_changed, tx('klasörler güncellendi')],
    [r.exceptions_changed, tx('Kalkan istisnaları güncellendi')],
    [r.settings_changed, tx('ayarlar güncellendi')],
    [r.theme_changed, tx('tema güncellendi')],
  ];
  const parts = [...counts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`), ...flags.filter(([on]) => on).map(([, what]) => what)];
  return parts.length ? tx('Bu cihazda: {0}.', parts.join(', ')) : tx('Her şey zaten eşit.');
}

interface Notice {
  ok: boolean;
  text: string;
}

const heading = 'text-xs font-semibold text-ink';

/** Pages from the other device arrive as tabs that are not loaded yet. */
const openTheirs = (r: SyncReport) => useUI.getState().addAsleep(r.tabs);

/** Copied through the shell, so it is cleared from the clipboard again. */
const copy = (text: string, what: string) =>
  void bridge.passwordsCopyText(text).then(
    (s) => useUI.getState().showToast(copiedNote(what, s)),
    (e: unknown) => useUI.getState().showToast(problem(e)),
  );

export default function SyncDrawer() {
  const [offer, setOffer] = useState<SyncOffer | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [changesOnly, setChangesOnly] = useState(false);
  const [exported, setExported] = useState<ExportedPackage | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [nearby, setNearby] = useState<{ name: string; address: string }[] | null>(null);
  const [packageCode, setPackageCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const handed = useUI((s) => s.syncFile);
  // A package opened from the file manager arrives already chosen.
  useEffect(() => {
    if (!handed) return;
    setPicked(handed);
    useUI.setState({ syncFile: null });
  }, [handed]);

  useEffect(() => {
    const keep = vaultTurn();
    const finished = (e: SyncEvent) => {
      setOffer(null);
      if (e.state === 'done' && e.report) {
        openTheirs(e.report);
        setNotice({ ok: true, text: tx('Eşitlendi. {0}', describeReport(e.report)) });
        void bridge.vaultSnapshot().then((view) => view && keep(view) && useUI.getState().adoptVault(view));
      } else {
        setNotice({
          ok: false,
          text: e.state === 'expired' ? tx('Eşleştirme kodunun süresi doldu.') : tx('Çok fazla hatalı deneme; kod iptal edildi.'),
        });
      }
    };
    const unlisten = bridge.onSync(finished);
    return () => {
      void unlisten.then((stop) => stop());
      // The door is open only while this panel is.
      void bridge.syncHostStop();
    };
  }, []);

  /** Run one exchange and show how it went. */
  const run = async (op: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await op();
    } catch (e) {
      setNotice({ ok: false, text: problem(e) });
    } finally {
      setBusy(false);
    }
  };

  const host = () =>
    run(async () => {
      await useUI.getState().flushSession();
      setOffer(await bridge.syncHostStart());
    });

  const search = () => run(async () => setNearby(await bridge.syncDiscover()));

  const connectTo = (to: string, typedCode: string) =>
    run(async () => {
      const keep = vaultTurn();
      await useUI.getState().flushSession();
      const { report, view } = await bridge.syncConnect(to, typedCode);
      if (!keep(view)) return;
      useUI.getState().adoptVault(view);
      openTheirs(report);
      setNotice({ ok: true, text: tx('Eşitlendi. {0}', describeReport(report)) });
    });

  const connect = (event: FormEvent) => {
    event.preventDefault();
    void connectTo(target.trim(), code.trim());
  };

  /** What the camera read: only a KUZGUN pairing link is acted on. */
  const scanned = (text: string) => {
    setScanning(false);
    const link = pairingLinkIn(text);
    if (link) void connectTo(link, '');
    else setNotice({ ok: false, text: tx('Bu QR kodu bir KUZGUN eşleştirme kodu değil.') });
  };

  const importPackage = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const keep = vaultTurn();
      const { report, view } = await bridge.syncImport(picked!, packageCode.trim());
      if (!keep(view)) return;
      useUI.getState().adoptVault(view);
      openTheirs(report);
      setPicked(null);
      setPackageCode('');
      setNotice({ ok: true, text: tx('Paket içe aktarıldı. {0}', describeReport(report)) });
    });
  };

  return (
    <Drawer title={tx('Cihaz Eşitleme')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {notice && (
          <p
            role={notice.ok ? 'status' : 'alert'}
            className={`rounded-md border p-2.5 text-[13px] ${notice.ok ? 'border-accent/40' : 'border-ghost/50 text-danger-ink'}`}
          >
            {notice.text}
          </p>
        )}

        <section className="space-y-2.5">
          <h3 className={heading}>{tx('Aynı ağda • Bu cihazdan başlat')}</h3>
          {offer ? (
            <div className="space-y-2.5 rounded-md border border-line p-3">
              <div className="flex justify-center">
                <QrImage qr={offer.qr} label={tx('Eşleştirme QR kodu')} size={180} />
              </div>
              <p className="telemetry text-ink-faint">{tx('Kod')}</p>
              <p className="select-all break-all font-mono text-[15px]">{offer.code}</p>
              <p className="telemetry text-ink-faint">{tx('Adres')}</p>
              <p className="font-mono text-[13px]">{offer.address}</p>
              <p className="text-xs text-ink-dim">
                {tx('Diğer cihazda “Yakındaki cihazları bul” ile')}{' '}<strong className="font-mono">{offer.name}</strong>{' '}{tx('adını seçip kodu yazın, bağlantıyı yapıştırın ya da QR kodunu okutun. Kod tek kullanımlık, {0} dakika geçerli.', Math.round(offer.expires_in / 60))}
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="quiet"
                  onClick={() => {
                    setOffer(null);
                    void bridge.syncHostStop();
                  }}
                >
                  {tx('İptal')}
                </Button>
                <Button onClick={() => copy(offer.link, tx('Bağlantı'))}>{tx('Bağlantıyı kopyala')}</Button>
              </div>
            </div>
          ) : (
            <Button className="w-full" variant="primary" disabled={busy} onClick={() => void host()}>
              {tx('Eşleştirme kodu oluştur')}
            </Button>
          )}
        </section>

        <form className="space-y-2.5" onSubmit={connect}>
          <h3 className={heading}>{tx('Aynı ağda • Diğer cihaza bağlan')}</h3>
          {scanning ? (
              <ScanQr onText={scanned} onClose={() => setScanning(false)} />
          ) : (
            <Button type="button" className="w-full" disabled={busy} onClick={() => setScanning(true)}>
              {tx('QR kodu okut')}
            </Button>
          )}
          <Button type="button" className="w-full" disabled={busy} onClick={() => void search()}>
            {tx('Yakındaki cihazları bul')}
          </Button>
          {nearby && (
            <ul aria-label={tx('Yakındaki cihazlar')} className="space-y-1">
              {nearby.length === 0 && <li className="text-xs text-ink-dim">{tx('Bekleyen cihaz bulunamadı. Diğer cihazda eşleştirme kodu açık olmalı.')}</li>}
              {nearby.map((d) => (
                <li key={d.name} className="flex min-h-9 items-center justify-between gap-2 text-[13px]">
                  <span className="font-mono">{d.name}</span>
                  <Button type="button" aria-pressed={target === d.address} onClick={() => setTarget(d.address)}>
                    {target === d.address ? tx('Seçildi') : tx('Seç')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Field
            label={tx('Bağlantı veya adres')}
            placeholder={tx('kuzgun-sync://… veya 192.168.1.5:50000')}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          <Field label={tx('Kod')} hint={tx('Bağlantı kodu içeriyorsa boş bırakın')} value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} autoComplete="off" />
          <Button type="submit" className="w-full" disabled={busy || !target.trim()}>
            {tx('Bağlan ve eşitle')}
          </Button>
        </form>

        <Bridge />

        <section className="space-y-2.5">
          <h3 className={heading}>{tx('Dosyayla (.kuzgun-sync)')}</h3>
          <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[13px]">
            <input type="checkbox" checked={changesOnly} onChange={(e) => setChangesOnly(e.target.checked)} className="h-4 w-4 accent-[var(--kz-accent)]" />
            {tx('Yalnız son dışa aktarımdan sonrakiler')}
          </label>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={busy}
              onClick={() =>
              void run(async () => {
                await useUI.getState().flushSession();
                setExported(await bridge.syncExport(changesOnly));
              })
            }
            >
              {tx('Paketi dışa aktar')}
            </Button>
            <Button
              className="flex-1"
              disabled={busy}
              onClick={() => void run(async () => setPicked(await bridge.syncPickPackage()))}
            >
              {tx('Paket seç')}
            </Button>
          </div>
          {exported && (
            <div className="space-y-1.5 rounded-md border border-line p-3">
              <p className="break-all text-xs text-ink-dim">{exported.path}</p>
              <p className="telemetry text-ink-faint">{tx('Paketin kodu')}</p>
              <p className="select-all break-all font-mono text-[15px]">{exported.code}</p>
              <p className="text-xs text-warn">{tx('Kodsuz açılamaz ve yeniden gösterilmez. Dosyayla aynı yoldan göndermeyin.')}</p>
              <div className="flex justify-end">
                <Button variant="quiet" onClick={() => copy(exported.code, tx('Kod'))}>
                  {tx('Kodu kopyala')}
                </Button>
              </div>
            </div>
          )}
          {picked && (
            <form className="space-y-2.5 rounded-md border border-line p-3" onSubmit={importPackage}>
              <p className="break-all text-xs text-ink-dim">{picked}</p>
              <Field label={tx('Paketin kodu')} value={packageCode} onChange={(e) => setPackageCode(e.target.value)} spellCheck={false} autoComplete="off" />
              <Button type="submit" variant="primary" className="w-full" disabled={busy || !packageCode.trim()}>
                {tx('İçe aktar')}
              </Button>
            </form>
          )}
        </section>
      </div>
      <p className="border-t border-line p-3 text-xs text-ink-dim">
        {tx('Yer imleri, parolalar ve ayarlar eşitlenir, tam eşitlemede sekmeler de; geçmiş asla. Çakışmada yeni olan kalır.')}
      </p>
    </Drawer>
  );
}
