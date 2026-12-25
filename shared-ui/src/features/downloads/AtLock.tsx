// What becomes of running downloads when the vault locks, and the question before one is stopped that cannot go on.
import { useEffect, useState } from 'react';
import { Button, inputClass } from '../../components/ui';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { mark, tx } from '../../lib/lang';
import type { AtLock } from '../../lib/types';
import { useUI } from '../../store';

export const LIMITS = [0, 256, 1024, 2048, 5120, 10240];
export const limitName = (kb: number) => (kb === 0 ? tx('Sınırsız') : kb < 1024 ? `${kb} KB/s` : `${kb / 1024} MB/s`);

const CHOICES: Record<AtLock, { name: string; says: string }> = {
  continue: { name: mark('Devam et'), says: mark('Kilit ekranında dosya adı ve site gösterilmez. İnen dosyaları kasayı açınca görürsünüz.') },
  pause: { name: mark('Duraklat'), says: mark('Kasa açılınca kaldığı yerden sürer. Kaldığı yerden sürdürülemeyen indirme, baştan başlamasın diye duraklatılmaz.') },
  cancel: { name: mark('İptal et'), says: mark('Yarım kalan dosyalar silinir ve baştan indirmeniz gerekir.') },
};

export function AtLockSetting() {
  const [choice, setChoice] = useState<AtLock | null>(null);
  useEffect(() => {
    void bridge.downloadsAtLock().then(setChoice, () => {});
  }, []);
  if (!choice) return null;
  const pick = (next: AtLock) => {
    const before = choice;
    setChoice(next);
    void bridge.downloadsAtLockSet(next).catch((e) => {
      setChoice(before);
      const err = toCmdError(e);
      useUI.getState().showToast(errorText(err.code, err.message));
    });
  };
  return (
    <div className="py-2.5">
      <label className="kz-setting flex min-h-[36px] items-center justify-between gap-5 text-[13px] font-medium">
        {tx('Kasa kilitlendiğinde indirmeler')}
        <select value={choice} onChange={(e) => pick(e.target.value as AtLock)} className={`${inputClass} !w-44 shrink-0`} aria-describedby="at-lock-says">
          {(Object.keys(CHOICES) as AtLock[]).map((id) => (
            <option key={id} value={id}>
              {tx(CHOICES[id].name)}
            </option>
          ))}
        </select>
      </label>
      <p id="at-lock-says" className={`mt-1 text-xs leading-relaxed text-pretty ${choice === 'cancel' ? 'text-warn' : 'text-ink-dim'}`}>
        {tx(CHOICES[choice].says)} {tx('Gizli sekmelerin indirmeleri kilitlenince her zaman iptal edilir.')}
      </p>
    </div>
  );
}

export function PauseQuestion({ received, onKeep, onPause }: { received: string; onKeep: () => void; onPause: () => void }) {
  return (
    <div role="alertdialog" aria-label={tx('Duraklatmadan önce')} aria-describedby="pause-risk" className="mt-2 rounded-lg border border-line p-3">
      <p id="pause-risk" className="text-xs leading-relaxed text-pretty text-warn">
        {tx('Bu site indirmeyi kaldığı yerden sürdüremiyor. Duraklatırsanız inen {0} kaybolur ve indirme baştan başlar.', received)}
      </p>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <Button autoFocus onClick={onKeep}>{tx('İndirmeye devam et')}</Button>
        <Button variant="quiet" onClick={onPause}>{tx('Yine de duraklat')}</Button>
      </div>
    </div>
  );
}
