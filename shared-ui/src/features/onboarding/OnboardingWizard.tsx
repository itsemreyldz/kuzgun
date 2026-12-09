// The first run, in five steps. The fourth one creates the vault, so the fifth is
// shown with the vault already open and the browser still out of sight.

import { useState } from 'react';
import { ImportPicker } from '../../components/ImportPicker';
import { Button } from '../../components/ui';
import { mark, tx } from '../../lib/lang';
import type { Settings, ThemePreset } from '../../lib/types';
import { useUI } from '../../store';
import { LookStep, ShieldStep, WelcomeStep } from './steps';
import { VaultStep } from './VaultStep';

const DEFAULTS: Settings = {
  auto_update: true,
  shield_enabled: true,
  block_third_party_cookies: true,
  fingerprint_guard: true,
  ghost_decoy: 'news',
  save_history: true,
  memory_saver: true,
  sleep_after_minutes: 15,
  preconnect: true,
  search_cockpit: true,
  cookie_banners: true,
  youtube_cleaner: true,
  game_mode_auto: true,
  launcher: false,
  beta_channel: false,
  keyboard_mode: false,
  single_keys: {},
  shortcuts: {},
  high_contrast: false,
  dpi_optimize: false,
  extensions_enabled: false,
  show_status_bar: true,
  strip_tracking: true,
  lookalike_warning: true,
  public_wifi_shield: true,
  capture_guard: true,
  vertical_tabs: false,
  group_tabs: false,
  auto_duck: true,
  link_hints: true,
  mouse_gestures: true,
  link_preview: true,
  link_preview_hover: false,
  form_recovery: true,
  video_memory: true,
  clipboard_guard: true,
  dictionary: false,
  warm_filter: 0,
  webrtc_guard: true,
  auto_dark: false,
  sunset_at: '',
  parcel_card: false,
  change_highlight: true,
  restore_session: false,
  home_hidden: [],
  download_limit_kbps: 0,
  clipboard_links: true,
  recall: false,
  compact_bar: false,
  bookmarks_bar: false,
  auto_lock: 'on_close',
  clipboard_clear_secs: 0,
  workspaces: {},
};

const STEPS = [mark('Hoş geldiniz'), mark('Gizlilik'), mark('Görünüm'), mark('Ana parola'), mark('Aktar ve başla')] as const;
const LAST = STEPS.length - 1;

function ImportStep() {
  const note = useUI((s) => s.welcomeNote);

  const [tabsOnly, setTabsOnly] = useState(false);
  return (
    <section aria-labelledby="ob-h4">
      <h2 id="ob-h4" className="mb-1 text-xl font-semibold">
        {tx('Verilerinizi getirin')}
      </h2>
      <p className="text-sm text-ink-dim">{tx('Kasanız hazır. İsterseniz diğer tarayıcıdaki yer imlerinizi ve parolalarınızı alın.')}</p>
      {note && (
        <p role="alert" className="mt-3 text-[13px] text-warn">
          {note}
        </p>
      )}
      <ImportPicker onDone={() => setTabsOnly(true)} />
      {tabsOnly && (
        <p role="status" className="mt-3 text-[13px]">
          {tx('Açık sekmeler eklendi.')}
        </p>
      )}
      <Button variant="primary" className="mt-5 w-full" onClick={() => useUI.getState().finishWelcome()}>
        {tx('KUZGUN’u başlat')}
      </Button>
    </section>
  );
}

export function OnboardingWizard() {
  const createVault = useUI((s) => s.createVault);
  const busy = useUI((s) => s.busy);
  const welcome = useUI((s) => s.welcome);

  const [chosen, setStep] = useState(0);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [preset, setPreset] = useState<ThemePreset>('onyx');
  const step = welcome ? LAST : chosen;

  const pickTheme = (id: ThemePreset) => {
    setPreset(id);
    // Shown at once, so the choice is made by looking.
    document.documentElement.dataset.theme = id;
  };

  return (
    <main className="flex h-full items-center justify-center overflow-y-auto p-4">
      <div className="m-auto w-full max-w-xl rounded-lg border border-line bg-surface p-6 sm:p-8">
        <header className="mb-6">
          <p className="telemetry text-accent">{tx('KUZGUN OS • KURULUM')}</p>
          <ol className="mt-3 flex gap-2" aria-label={tx('Kurulum adımları')}>
            {STEPS.map((name, i) => (
              <li key={name} aria-current={i === step ? 'step' : undefined} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-white/10'}`} title={tx(name)} />
            ))}
          </ol>
          <p className="mt-2 text-xs text-ink-dim">
            {tx('Adım')}{' '}{step + 1}/{STEPS.length} — {tx(STEPS[step]!)}
          </p>
        </header>

        <div key={step} className="kz-fade">
          {step === 0 && <WelcomeStep />}
          {step === 1 && <ShieldStep settings={settings} change={setSettings} />}
          {step === 2 && <LookStep settings={settings} change={setSettings} preset={preset} pickTheme={pickTheme} />}
          {step === 3 && <VaultStep create={(password, hello) => createVault(password, settings, preset, hello)} />}
          {step === LAST && <ImportStep />}
        </div>

        {step < LAST && (
          <footer className="mt-6 flex justify-between gap-3">
            <Button variant="quiet" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy}>
              {tx('Geri')}
            </Button>
            {step < 3 && (
              <Button variant="primary" onClick={() => setStep((s) => s + 1)}>
                {step === 0 ? tx('Başla') : tx('Devam')}
              </Button>
            )}
          </footer>
        )}
      </div>
    </main>
  );
}
