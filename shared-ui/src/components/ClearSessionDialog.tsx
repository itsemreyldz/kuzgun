import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { Button, Modal } from './ui';

/** Confirmation for "Oturumu Temizle": says exactly what is erased and what stays. */
export function ClearSessionDialog() {
  const [history, setHistory] = useState(false);
  const close = () => useUI.getState().setClearOpen(false);
  return (
    <Modal title={tx('Oturumu temizle')} onClose={close} className="max-w-md">
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-ink-dim marker:text-ghost">
        <li>{tx('Tüm sekmeler kapatılır; kayıtlı oturum silinir.')}</li>
        <li>{tx('Çerezler, site verileri ve önbellek temizlenir.')}</li>
        <li>{tx('Kaydetmediğiniz indirmeler ve indirme listesi silinir.')}</li>
        <li>{tx('Kalkan olay kayıtları sıfırlanır.')}</li>
      </ul>
      <p className="mt-2 text-[13px] text-ink-dim">{tx('Yer imleri, ayarlar ve “Kaydet” dediğiniz dosyalar korunur.')}</p>
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-[13px]">
        <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} className="h-4 w-4 accent-[var(--kz-accent)]" />
        {tx('Gezinme geçmişini de sil')}
      </label>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={close} data-autofocus>
          {tx('Vazgeç')}
        </Button>
        <Button variant="danger" onClick={() => void useUI.getState().clearSession(history)}>
          {tx('Temizle')}
        </Button>
      </div>
    </Modal>
  );
}
