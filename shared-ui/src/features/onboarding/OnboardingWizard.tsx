// The first run, in three steps: hello, how KUZGUN opens, ready. The second one makes the vault, so the
// third is shown with it already open and the browser still out of sight.

import { useEffect, useRef, useState } from 'react';
import { LanguageSelect } from '../../components/LanguageSelect';
import { RestorePackage } from '../../components/RestorePackage';
import { Button } from '../../components/ui';
import { mark, tx } from '../../lib/lang';
import { DEFAULT_THEME } from '../../lib/theme';
import { useSide } from '../../lib/useSide';
import { useUI } from '../../store';
import { Stage } from '../about/About';
import { startGuest } from '../usage/guest';
import { DEFAULTS } from './defaults';
import { ReadyStep, type Extra } from './ReadyStep';
import { Scene, SmallBrowser } from './Scene';
import { WelcomeStep } from './steps';
import { UsageStep } from './UsageStep';

const STEPS = [mark('Hoş geldiniz'), mark('Kullanım modu'), mark('Hazır')] as const;
const READY = STEPS.length - 1;

export function OnboardingWizard() {
  const createVault = useUI((s) => s.createVault);
  const welcome = useUI((s) => s.welcome);
  const data = useUI((s) => s.vault?.data);
  const [chosen, setStep] = useState(0);
  const [extra, setExtra] = useState<Extra | null>(null);
  const [seen, setSeen] = useState<Extra[]>([]);
  const step = welcome ? READY : chosen;
  const look = step === READY && extra === 'look' && data;
  const side = useSide((data?.theme ?? DEFAULT_THEME).mode);

  // The button that was pressed may be gone with its step: the keyboard goes on from the new one.
  const body = useRef<HTMLDivElement>(null);
  const shown = `${step}${extra ?? ''}`;
  const first = useRef(shown);
  useEffect(() => {
    if (shown !== first.current && !body.current?.contains(document.activeElement)) body.current?.focus();
    first.current = '';
  }, [shown]);

  return (
    <div className="relative h-full overflow-hidden">
      <Scene side={side} />
      <main className="relative flex h-full px-4 pt-11 pb-8">
        <div className="kz-pane kz-welcome m-auto w-full" data-step={look ? 'look' : step}>
          {look && <SmallBrowser settings={data.settings} theme={data.theme} />}
          <div className="flex min-h-0 min-w-0 flex-col">
            <div key={shown} ref={body} tabIndex={-1} className="kz-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2" style={{ outline: 'none' }}>
              {step === 0 && <WelcomeStep />}
              {step === 1 && <UsageStep create={(password, hello) => createVault(password, DEFAULTS, DEFAULT_THEME, hello)} onBack={() => setStep(0)} />}
              {step === READY && <ReadyStep open={extra} seen={seen} onOpen={setExtra} />}
            </div>

            {step === READY && extra && (
              <footer className="mt-5">
                <Button variant="primary" className="min-h-11 w-full" onClick={() => (setSeen([...seen, extra]), setExtra(null))}>
                  {tx('Tamam')}
                </Button>
              </footer>
            )}
            {step === 0 && (
              <>
                <footer className="mt-6">
                  <Button variant="primary" onClick={() => setStep(1)} className="min-h-11 w-full text-[15px]">
                    {tx('Başla')}
                  </Button>
                </footer>
                <Button variant="quiet" className="mt-2 w-full" title={tx('Kurulum yapmadan ayrı bir pencere açar; kapanınca izleri silinir.')} onClick={() => void startGuest(useUI.getState())}>
                  {tx('Misafir olarak gez')}
                </Button>
                <RestorePackage />
              </>
            )}
            <div className={`grid grid-cols-[1fr_auto_1fr] items-center gap-3 ${step === 0 ? 'mt-7' : 'mt-5'}`}>
              {step === 0 ? <LanguageSelect small /> : <span />}
              <ol className="flex justify-center gap-1.5" aria-label={tx('Kurulum adımları')}>
                {STEPS.map((name, i) => (
                  <li key={name} aria-current={i === step ? 'step' : undefined} title={tx(name)} className={`h-1.5 rounded-full transition-[width,background-color] duration-200 ${i === step ? 'w-5 bg-accent' : `w-1.5 ${i < step ? 'bg-accent/60' : 'bg-wash/25'}`}`}>
                    <span className="sr-only">
                      {tx('Adım')} {i + 1}/{STEPS.length}: {tx(name)}
                    </span>
                  </li>
                ))}
              </ol>
              {step === 0 && <Stage className="justify-self-end" />}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
