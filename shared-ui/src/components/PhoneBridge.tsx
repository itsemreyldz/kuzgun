import { tx } from '../lib/lang';
import { useEffect, useState, type DragEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import type { PhoneOffer } from '../lib/types';
import { PanelActions, PanelFooter, wordsIn } from '../features/panel/parts';
import { QrIcon } from './icons';
import { QrImage } from './QrImage';
import { Button, Modal } from './ui';

const close = () => useUI.getState().openTool(null);

const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Drop a file or text; the phone scans the code and downloads it once. */
export function PhoneBridge() {
  const openWifi = useUI((state) => state.openWifi);
  if (!openWifi) return <PhoneTransfer />;
  return (
    <Modal title={tx('Telefon köprüsü')} onClose={close} className="max-w-md">
      <p role="status" className="mt-4 rounded-lg border border-line bg-wash/5 p-4 text-sm leading-relaxed text-ink">
        {tx('Açık Wi-Fi ağında aktarım kapalı. Devam etmek için güvenilir bir ağa bağlanın.')}
      </p>
    </Modal>
  );
}

function PhoneTransfer() {
  const [offer, setOffer] = useState<PhoneOffer | null>(null);
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);

  useEffect(() => {
    const unlisten = bridge.onPhone((state) => {
      setOffer(null);
      setStatus(state === 'sent' ? tx('Telefon indirdi; bağlantı kapandı.') : tx('Süre doldu; bağlantı kapandı.'));
    });
    return () => {
      void unlisten.then((stop) => stop());
      // The door is open only while this window is.
      void bridge.phoneStop();
    };
  }, []);

  const send = async (make: () => Promise<PhoneOffer | null>) => {
    setStatus('');
    try {
      const made = await make();
      if (made) setOffer(made);
    } catch (e) {
      setStatus(
        toCmdError(e).message.includes('too large') ? tx('Dosya sürüklemek için çok büyük; “Dosya seç” ile gönderin.') : tx('Aktarım hazırlanamadı.'),
      );
    }
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) return void send(async () => bridge.phoneDrop(file.name, new Uint8Array(await file.arrayBuffer())));
    const dropped = e.dataTransfer.getData('text/plain');
    if (dropped) void send(() => bridge.phoneText(dropped));
  };

  return (
    <Modal
      title={tx('Telefon köprüsü')}
      icon={<QrIcon width={18} height={18} />}
      actions={<PanelActions title={tx('Telefon köprüsü')} text={offer?.url ?? text.trim()} />}
      footer={<PanelFooter words={wordsIn(text)} engine={tx('Yerel ağ')} />}
      description={tx('Aynı Wi-Fi’deki telefonunuza dosya veya metin gönderin. Aktarım şifresizdir; ortak ağda gizli şey göndermeyin.')}
      onClose={close}
      className="max-w-md"
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        data-testid="phone-drop"
        className={`mt-4 rounded-lg border border-dashed p-4 ${over ? 'border-accent' : 'border-line-strong'}`}
      >
        {offer ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <QrImage qr={offer.qr} label={tx('Telefonla okutulacak QR kod')} size={200} />
            <p className="text-[13px] font-medium">
              {offer.name} • {sizeOf(offer.size)}
            </p>
            <p className="select-all break-all font-mono text-xs">{offer.url}</p>
            <p className="text-xs text-ink-dim">
              {tx('Telefonun kamerasıyla okutun. Bir kez indirilince veya {0} dakika sonra kapanır.', Math.round(offer.expires_in / 60))}
            </p>
          </div>
        ) : (
          <>
            <p className="text-center text-[13px] text-ink-dim">{tx('Dosyayı veya seçtiğiniz metni buraya sürükleyin')}</p>
            <div className="mt-3 flex justify-center">
              <Button onClick={() => void send(() => bridge.phonePick())}>{tx('Dosya seç')}</Button>
            </div>
            <textarea
              aria-label={tx('Telefona gönderilecek metin')}
              placeholder={tx('ya da metni buraya yazın')}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="mt-3 w-full resize-y rounded-md border border-line-strong bg-surface p-2 text-[13px] placeholder:text-ink-faint"
            />
            <div className="flex justify-end">
              <Button disabled={!text.trim()} onClick={() => void send(() => bridge.phoneText(text))}>
                {tx('Metni gönder')}
              </Button>
            </div>
          </>
        )}
      </div>
      {status && (
        <p role="status" className="mt-2 text-[13px]">
          {status}
        </p>
      )}
      {offer && (
        <div className="mt-4 flex justify-end">
          <Button
            onClick={() => {
              setOffer(null);
              void bridge.phoneStop();
            }}
          >
            {tx('Aktarımı iptal et')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
