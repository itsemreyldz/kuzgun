import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import type { UsbDrive } from '../lib/types';
import { Button } from './ui';

/** Choose a USB stick whose removal locks the browser. */
export function UsbKey() {
  const [key, setKey] = useState<{ name: string; present: boolean } | null>(null);
  const [drives, setDrives] = useState<UsbDrive[] | null>(null);

  const read = async () => setKey((await bridge.usbKeyStatus()) ?? null);
  useEffect(() => {
    void read().catch(() => {});
  }, []);

  const choose = async (serial: number | null) => {
    try {
      await bridge.usbKeySet(serial);
      setDrives(null);
      await read();
    } catch {
      useUI.setState({ toast: 'USB bellek kaydedilemedi; takılı olduğundan emin olun.' });
    }
  };

  return (
    <div className="py-1 text-[13px]">
      <p className="text-xs text-ink-dim">
        Seçtiğiniz USB bellek çıkarıldığı anda KUZGUN kilitlenir ve simge durumuna küçülür; takınca pencere kilit ekranıyla geri gelir.
        Belleğe hiçbir şey yazılmaz. Ana parolanız her zaman geçerlidir.
      </p>
      {key ? (
        <div className="mt-2 flex min-h-9 items-center justify-between gap-3">
          <span>
            “{key.name}” anahtar olarak tanımlı • {key.present ? 'takılı' : 'takılı değil'}
          </span>
          <Button onClick={() => void choose(null)}>Anahtarı kaldır</Button>
        </div>
      ) : (
        <Button className="mt-2" onClick={() => void bridge.usbDrives().then(setDrives, () => setDrives([]))}>
          USB bellek seç
        </Button>
      )}
      {!key && drives && (
        <ul className="mt-2" aria-label="Takılı USB bellekler">
          {drives.length === 0 && <li className="text-xs text-ink-faint">Takılı USB bellek bulunamadı.</li>}
          {drives.map((d) => (
            <li key={d.serial} className="flex min-h-9 items-center justify-between gap-3">
              <span>
                {d.name} ({d.letter}:)
              </span>
              <Button onClick={() => void choose(d.serial)}>Anahtar yap</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
