// Windows of the power tools. Loaded only when one is opened (React.lazy).

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { ALIAS_DOMAIN, randomAlias } from '../lib/alias';
import { errorText } from '../i18n';
import type { HardwareProfile, ImportSource, QrMatrix, Region, ToolDialog } from '../lib/types';
import { redact } from '../lib/redact';
import { drawCard } from '../lib/quoteCard';
import ShotEditor from './ShotEditor';
import { Button, inputClass, Modal, useDialogFocus } from './ui';
import { QrImage } from './QrImage';
import { PhoneBridge } from './PhoneBridge';
import { CompareBoard } from './CompareBoard';

export { qrPath } from './QrImage';

const close = () => useUI.getState().openTool(null);

// ───────────────────────────── moving from another browser ─────────────────────────────

const check = 'h-4 w-4 accent-[var(--kz-accent)]';

/** Logins come from the other browser's own CSV export; its password store is never opened. */
function CsvLogins() {
  const [done, setDone] = useState('');
  const [deletable, setDeletable] = useState(false);
  const run = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      setDone(`Olmadı: ${(e as { message?: string }).message ?? 'dosya okunamadı'}`);
    }
  };
  return (
    <section aria-label="Parolalar" className="mt-4 border-t border-line pt-3">
      <h3 className="text-[13px] font-semibold">Parolalar</h3>
      <p className="mt-1 text-xs text-ink-dim">
        Diğer tarayıcıda parola yöneticisini açıp “Dışa aktar” ile bir CSV dosyası kaydedin, sonra burada seçin.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          onClick={() =>
            void run(async () => {
              const result = await bridge.importPasswordsCsv();
              if (!result) return;
              useUI.setState({ vault: result.view });
              setDone(`${result.report.added} parola eklendi (${result.report.duplicates} zaten vardı, ${result.report.skipped} atlandı).`);
              setDeletable(true);
            })
          }
        >
          Parola dosyası seç
        </Button>
        {deletable && (
          <Button
            variant="danger"
            onClick={() =>
              void run(async () => {
                await bridge.importDeleteCsv();
                setDeletable(false);
                setDone('CSV dosyası silindi.');
              })
            }
          >
            CSV dosyasını sil
          </Button>
        )}
      </div>
      {done && (
        <p role="status" className="mt-2 text-xs">
          {done}
          {deletable && ' Dosyada parolalarınız açık yazılı; silmenizi öneririz.'}
        </p>
      )}
    </section>
  );
}

function ImportDialog() {
  const [found, setFound] = useState<ImportSource[] | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [what, setWhat] = useState({ bookmarks: true, tabs: true });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void bridge.importSources().then(setFound, () => setFound([]));
  }, []);

  const chosen = (found ?? []).filter((s) => !skip.has(s.id)).map((s) => s.id);
  const anyTabs = (found ?? []).some((s) => s.tabs > 0);
  const toggle = (id: string) =>
    setSkip((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const bring = async () => {
    setBusy(true);
    try {
      if (what.tabs && anyTabs) useUI.getState().addAsleep(await bridge.importTabs(chosen));
      if (what.bookmarks) await useUI.getState().importBookmarks(chosen);
      else close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Başka tarayıcıdan geçiş"
      description="Yer imleri ve açık sekmeler okunur; çerez ve geçmişe dokunulmaz, diğer tarayıcıda hiçbir şey değişmez. Her şey şifreli kasanıza yazılır."
      onClose={close}
      className="max-w-md"
    >
      {found === null ? (
        <p className="mt-4 text-[13px] text-ink-dim" role="status">
          Tarayıcılar aranıyor…
        </p>
      ) : found.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-dim">Bu bilgisayarda Chrome, Edge, Brave veya Firefox verisi bulunamadı.</p>
      ) : (
        <>
          <fieldset className="mt-4 space-y-1">
            <legend className="sr-only">Aktarılacak tarayıcılar</legend>
            {found.map((s) => (
              <label key={s.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={!skip.has(s.id)} onChange={() => toggle(s.id)} className={check} />
                <span className="flex-1">{s.name}</span>
                <span className="telemetry text-ink-faint">
                  {s.bookmarks} yer imi{s.tabs > 0 && ` • ${s.tabs} açık sekme`}
                </span>
              </label>
            ))}
          </fieldset>
          {anyTabs && (
            <fieldset className="mt-2 flex gap-4 border-t border-line pt-2">
              <legend className="sr-only">Neler aktarılsın</legend>
              {([['bookmarks', 'Yer imleri'], ['tabs', 'Açık sekmeler']] as const).map(([key, label]) => (
                <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={what[key]} onChange={() => setWhat((w) => ({ ...w, [key]: !w[key] }))} className={check} />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <CsvLogins />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={close} data-autofocus>
          {found && found.length === 0 ? 'Kapat' : 'Şimdi değil'}
        </Button>
        {!!found?.length && (
          <Button variant="primary" disabled={busy || chosen.length === 0 || (!what.bookmarks && !(what.tabs && anyTabs))} onClick={() => void bring()}>
            İçe aktar
          </Button>
        )}
      </div>
    </Modal>
  );
}

// ───────────────────────────── QR bridge ─────────────────────────────

function QrDialog({ text, selection }: { text: string; selection: boolean }) {
  const [qr, setQr] = useState<QrMatrix | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void bridge.qrCode(text).then(setQr, (e: unknown) => setError(errorText(toCmdError(e).code, 'Bu metin bir QR koduna sığmıyor.')));
  }, [text]);

  return (
    <Modal title="QR ile telefona aktar" description="Kod bu cihazda üretilir; hiçbir yere gönderilmez." onClose={close} className="max-w-sm">
      <div className="mt-4 flex min-h-[280px] items-center justify-center">
        {error ? (
          <p role="alert" className="text-[13px] text-danger-ink">
            {error}
          </p>
        ) : qr ? (
          <QrImage qr={qr} label="QR kodu" />
        ) : null}
      </div>
      <p className="telemetry mt-3 text-ink-faint">{selection ? 'SEÇİLİ METİN' : 'SAYFA ADRESİ'}</p>
      <p className="max-h-16 overflow-y-auto break-all font-mono text-[11px] text-ink-dim">{text}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={() => void useUI.getState().copyText(text, 'Panoya kopyalandı.')}>
          Metni kopyala
        </Button>
        <Button onClick={close} data-autofocus>
          Kapat
        </Button>
      </div>
    </Modal>
  );
}

// ───────────────────────────── OCR selection ─────────────────────────────

const WHOLE: Region = { x: 0, y: 0, w: 1, h: 1 };

export function regionBetween(a: { x: number; y: number }, b: { x: number; y: number }): Region {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function OcrOverlay({ image, lens }: { image: string; lens?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [busy, setBusy] = useState(false);
  useDialogFocus(box, close);

  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left) / (r.width || 1)), y: clamp((e.clientY - r.top) / (r.height || 1)) };
  };
  const read = (target: Region) => {
    setBusy(true);
    if (lens) void import('../lib/aiSession').then((ai) => ai.lens(lens, target));
    else void useUI.getState().finishRead(target);
  };

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="Metin okunacak alanı seçin" className="kz-fade fixed inset-0 z-[55] flex flex-col bg-black/85 p-4">
      <div className="mb-3 flex shrink-0 items-center gap-3">
        <p className="flex-1 text-[13px]" role="status">
          {busy ? 'Okunuyor…' : lens ? 'Çevrilecek alanı sürükleyerek seçin.' : 'Metni okunacak alanı sürükleyerek seçin. Metin panoya kopyalanır.'}
        </p>
        <Button disabled={busy} onClick={() => read(WHOLE)} data-autofocus>
          Tüm sayfayı oku
        </Button>
        <Button variant="quiet" onClick={close}>
          Vazgeç
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          data-testid="ocr-surface"
          className="relative max-h-full max-w-full cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            if (busy) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setStart(point(e));
            setRegion(null);
          }}
          onPointerMove={(e) => start && setRegion(regionBetween(start, point(e)))}
          onPointerUp={(e) => {
            if (!start) return;
            const picked = regionBetween(start, point(e));
            setStart(null);
            setRegion(picked);
            // A click without a drag is not a selection.
            if (picked.w > 0.01 && picked.h > 0.01) read(picked);
          }}
        >
          <img src={image} alt="Açık sayfanın görüntüsü" draggable={false} className="block max-h-[calc(100vh-6rem)] max-w-full border border-line" />
          {region && (
            <span
              aria-hidden="true"
              className="absolute border border-accent bg-accent/15"
              style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ───────────────────────────── clean sharing ─────────────────────────────

function ShareDialog({ quote, title, url }: { quote: string; title: string; url: string }) {
  const [card, setCard] = useState('');
  useEffect(() => {
    if (!quote) return;
    try {
      setCard(drawCard({ quote, title, url }));
    } catch {
      setCard('');
    }
  }, [quote, title, url]);

  const save = async () => {
    try {
      const path = await bridge.saveImage(title, card.split(',')[1] ?? '');
      if (path) useUI.setState({ toast: 'Alıntı görseli kaydedildi.' });
    } catch (e) {
      useUI.setState({ toast: errorText(toCmdError(e).code, toCmdError(e).message) });
    }
  };

  return (
    <Modal
      title="Temiz paylaş"
      description="Bağlantıdaki takip ekleri silindi. Her şey bu cihazda hazırlanır."
      onClose={close}
      className="max-w-md"
    >
      {card ? (
        <img src={card} alt={`Alıntı: ${quote}`} className="mt-4 max-h-[45vh] w-full border border-line object-contain" />
      ) : (
        <p className="mt-4 text-[13px] text-ink-dim">Alıntı görseli için sayfada bir metin seçip yeniden deneyin.</p>
      )}
      <p className="mt-3 max-h-16 overflow-y-auto break-all font-mono text-[11px] text-ink-dim" data-testid="share-link">
        {url}
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="quiet" onClick={() => void useUI.getState().copyText(url, 'Bağlantı panoya kopyalandı.')}>
          Bağlantıyı kopyala
        </Button>
        <Button variant="quiet" onClick={() => useUI.getState().openTool({ kind: 'qr', text: url, selection: false })}>
          QR göster
        </Button>
        {card && <Button onClick={() => void save()}>Görseli kaydet</Button>}
        <Button onClick={close} data-autofocus>
          Kapat
        </Button>
      </div>
    </Modal>
  );
}

// ───────────────────────────── hardware profile ─────────────────────────────

function RotateDialog() {
  const [profile, setProfile] = useState<HardwareProfile | null>(null);
  const guardOn = useUI((s) => s.vault?.data.settings.fingerprint_guard ?? true);

  useEffect(() => {
    void bridge.identityGet().then(setProfile, () => {});
  }, []);

  return (
    <Modal
      title="Yeni donanım profili"
      description="User-Agent markası, işlemci, bellek, ekran, grafik kartı ve canvas gürültüsü birlikte, tutarlı biçimde değişir."
      onClose={close}
      className="max-w-md"
    >
      {profile && (
        <p className="mt-3 font-mono text-[11px] text-ink-dim" data-testid="current-profile">
          ŞİMDİKİ {profile.id}: {profile.brand} • {profile.cores} çekirdek • {profile.memory_gb} GB • {profile.screen_w}×{profile.screen_h}
        </p>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-ink-dim marker:text-ghost">
        <li>Eski kimlik izlenemesin diye çerezler, site verileri ve önbellek silinir; sitelerden çıkış yapılır.</li>
        <li>Açık sayfalar yeniden yüklenir.</li>
        <li>IP adresiniz değişmez.</li>
      </ul>
      {!guardOn && (
        <p role="alert" className="mt-3 text-[13px] text-warn">
          Parmak izi koruması kapalı olduğu için profil sayfalara uygulanmaz.
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={close} data-autofocus>
          Vazgeç
        </Button>
        <Button variant="danger" onClick={() => void useUI.getState().rotateIdentity()}>
          Yeni profil üret
        </Button>
      </div>
    </Modal>
  );
}

// ───────────────────────────── address generator ─────────────────────────────

function EmailDialog() {
  const [address, setAddress] = useState(randomAlias);
  return (
    <Modal title="Geçici e-posta adresi" onClose={close} className="max-w-md">
      <output className="mt-4 block select-all break-all rounded-md border border-line bg-obsidian px-3 py-2 font-mono text-[13px]">{address}</output>
      <p className="mt-3 text-[13px] text-warn" role="note">
        Bu adresin gelen kutusu yoktur. KUZGUN sunucusuzdur: buraya gönderilen hiçbir e-postayı okuyamazsınız. Doğrulama kodu,
        parola sıfırlama veya hesap kurtarma isteyen yerlerde kullanmayın.
      </p>
      <p className="mt-2 text-xs text-ink-dim">
        {ALIAS_DOMAIN} hiçbir alan adı sahibine verilmeyen ayrılmış bir uzantıdır: gönderilen iletiler hiç kimseye teslim edilmez.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={() => setAddress(randomAlias())}>
          Yenisini üret
        </Button>
        <Button variant="primary" data-autofocus onClick={() => void useUI.getState().copyText(address, 'Adres panoya kopyalandı.')}>
          Panoya kopyala
        </Button>
      </div>
    </Modal>
  );
}

/** Strip personal data from a text before pasting it somewhere. */
function RedactDialog() {
  const [input, setInput] = useState('');
  const result = redact(input);
  const paste = () =>
    void bridge.clipboardRead().then(setInput, () => useUI.getState().showToast('Pano okunamadı.'));
  return (
    <Modal title="Hassas bilgileri gizle" description="E-posta, telefon, IBAN, kart, kimlik numarası ve erişim anahtarları bu cihazda gizlenir." onClose={close} className="max-w-xl">
      <textarea
        data-autofocus
        aria-label="Temizlenecek metin"
        placeholder="Metni yazın veya panodan alın"
        rows={6}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        className={`${inputClass} mt-4 py-2 font-mono`}
      />
      <output aria-label="Temizlenmiş metin" className="mt-2 block max-h-48 min-h-24 select-all overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-line bg-obsidian px-3 py-2 font-mono text-[13px]">
        {result.text}
      </output>
      <p className="mt-2 text-xs text-ink-dim" role="status">
        {result.count} bilgi gizlendi. Paylaşmadan önce metni yine de gözden geçirin.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={paste}>
          Panodan al
        </Button>
        <Button variant="primary" disabled={!result.text} onClick={() => void useUI.getState().copyText(result.text, 'Temiz metin panoya kopyalandı.')}>
          Temiz metni kopyala
        </Button>
      </div>
    </Modal>
  );
}

export default function ToolDialogs({ tool }: { tool: ToolDialog }) {
  switch (tool.kind) {
    case 'phone':
      return <PhoneBridge />;
    case 'compare':
      return <CompareBoard />;
    case 'import':
      return <ImportDialog />;
    case 'qr':
      return <QrDialog text={tool.text} selection={tool.selection} />;
    case 'ocr':
      return <OcrOverlay image={tool.image} lens={tool.lens} />;
    case 'share':
      return <ShareDialog quote={tool.quote} title={tool.title} url={tool.url} />;
    case 'shot':
      return <ShotEditor image={tool.image} name={tool.name} />;
    case 'rotate':
      return <RotateDialog />;
    case 'email':
      return <EmailDialog />;
    case 'redact':
      return <RedactDialog />;
  }
}
