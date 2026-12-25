// The browser is ready; what is offered here can be left for later. The vault is open already, so each
// choice is saved the moment it is made.
import { useState, type ReactNode } from 'react';
import { ImportPicker } from '../../components/ImportPicker';
import { Button } from '../../components/ui';
import { ArrowIcon, LayersIcon, LockIcon, PaletteIcon, ShieldIcon } from '../../components/icons';
import { mark, tx } from '../../lib/lang';
import { useUI } from '../../store';
import { RecoveryCode } from '../usage/UsageSetting';
import { LookStep, ShieldStep } from './steps';

export type Extra = 'import' | 'look' | 'privacy' | 'code';

const EXTRAS: { id: Extra; name: string; hint: string; icon: typeof LockIcon }[] = [
  { id: 'import', name: mark('Verilerinizi getirin'), hint: mark('Diğer tarayıcıdaki yer imleri ve parolalar'), icon: LayersIcon },
  { id: 'look', name: mark('Görünüm'), hint: mark('Renk, duvar kâğıdı ve sekmelerin yeri'), icon: PaletteIcon },
  { id: 'privacy', name: mark('Gizlilik düzeyi'), hint: mark('Koruma açık gelir; isterseniz sıkılaştırın'), icon: ShieldIcon },
  { id: 'code', name: mark('Kurtarma kodu'), hint: mark('Windows hesabınız değişirse kasayı açar'), icon: LockIcon },
];

export function ReadyStep({ open, onOpen }: { open: Extra | null; onOpen: (extra: Extra | null) => void }) {
  const note = useUI((s) => s.welcomeNote);
  const data = useUI((s) => s.vault?.data);
  const standard = useUI((s) => s.usage?.mode === 'standard');
  const [seen, setSeen] = useState<Extra[]>([]);
  if (!data) return null;
  const { saveSettings, saveTheme, finishWelcome } = useUI.getState();
  const start = (
    <Button variant="primary" className="mt-5 min-h-11 w-full text-[15px]" onClick={finishWelcome}>
      {tx('KUZGUN’u başlat')}
    </Button>
  );

  if (open) {
    const body: Record<Extra, () => ReactNode> = {
      import: () => (
        <section aria-labelledby="ob-h3">
          <h2 id="ob-h3" className="mb-1 text-2xl font-semibold tracking-tight">
            {tx('Verilerinizi getirin')}
          </h2>
          <ImportPicker />
        </section>
      ),
      look: () => <LookStep settings={data.settings} change={(next) => void saveSettings(next)} theme={data.theme} wear={(next) => void saveTheme(next)} />,
      privacy: () => <ShieldStep settings={data.settings} change={(next) => void saveSettings(next)} />,
      code: () => <RecoveryCode />,
    };
    return (
      <>
        {body[open]()}
        <Button className="mt-5 w-full" onClick={() => (setSeen([...seen, open]), onOpen(null))}>
          {tx('Tamam')}
        </Button>
      </>
    );
  }
  return (
    <section aria-labelledby="ob-h2">
      <h2 id="ob-h2" className="mb-1 text-2xl font-semibold tracking-tight">
        {tx('KUZGUN hazır')}
      </h2>
      <p className="mb-4 text-sm text-ink-dim">{tx('Hemen başlayabilirsiniz. Bunların hepsi Ayarlar’da da vardır.')}</p>
      {note && (
        <p role="alert" className="mb-3 text-[13px] text-warn">
          {note}
        </p>
      )}
      <ul className="divide-y divide-line overflow-hidden rounded-xl bg-wash/[0.045]">
        {EXTRAS.filter((e) => e.id !== 'code' || standard).map(({ id, name, hint, icon: Icon }) => (
          <li key={id}>
            <button type="button" data-extra={id} onClick={() => onOpen(id)} className="kz-spot flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-wash/[0.05]">
              <Icon width={17} height={17} aria-hidden="true" className={seen.includes(id) ? 'text-accent' : 'text-ink-dim'} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{tx(name)}</span>
                <span className="block text-xs text-ink-dim">{tx(hint)}</span>
              </span>
              <ArrowIcon width={14} height={14} aria-hidden="true" className="text-ink-faint" />
            </button>
          </li>
        ))}
      </ul>
      {start}
    </section>
  );
}
