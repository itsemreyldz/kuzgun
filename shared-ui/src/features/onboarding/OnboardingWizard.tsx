// The first run, in five steps. The fourth one creates the vault, so the fifth is
// shown with the vault already open and the browser still out of sight.

import { useEffect, useRef, useState } from 'react';
import { ImportPicker } from '../../components/ImportPicker';
import { LanguageSelect } from '../../components/LanguageSelect';
import { Stage } from '../about/About';
import { RestorePackage } from '../../components/RestorePackage';
import { Button } from '../../components/ui';
import { mark, tx } from '../../lib/lang';
import { applyTheme, DEFAULT_THEME } from '../../lib/theme';
import type { Settings, Theme } from '../../lib/types';
import { useSide } from '../../lib/useSide';
import { useUI } from '../../store';
import { Scene, SmallBrowser } from './Scene';
import { LookStep, ShieldStep, WelcomeStep } from './steps';
import { VaultStep } from './VaultStep';

const DEFAULTS: Settings = {
  auto_update: true,
  update_download: true,
  update_metered: false,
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
  show_status_bar: false,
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
  home_hidden: ['actions', 'clock', 'recent', 'reading', 'spaces', 'today', 'note', 'news', 'vault'],
  home_order: [],
  home_wide: [],
  download_limit_kbps: 0,
  clipboard_links: true,
  recall: false,
  compact_bar: true,
  bookmarks_bar: false,
  auto_lock: 'on_close',
  clipboard_clear_secs: 30,
  workspaces: {},
  ring: ['private', 'summarize', 'xray', 'ghost'],
  toolbar: ['lock'],
  tab_width: 208,
  rail_width: 224,
  panel_width: 400,
  peek_alt_click: true,
  mini_links: false,
  site_rules: [],
  duplicate_hint: true,
  auto_pip: false,
  tab_islands: false,
  never_sleep: [],
  battery_saver: true,
  heavy_alert: false,
};

const STEPS = [mark('Hoş geldiniz'), mark('Gizlilik'), mark('Görünüm'), mark('Ana parola'), mark('Aktar ve başla')] as const;
const LAST = STEPS.length - 1;

function ImportStep() {
  const note = useUI((s) => s.welcomeNote);

  return (
    <section aria-labelledby="ob-h4">
      <h2 id="ob-h4" className="mb-1 text-2xl font-semibold tracking-tight">
        {tx('Verilerinizi getirin')}
      </h2>
      <p className="text-sm text-ink-dim">{tx('Kasanız hazır. İsterseniz diğer tarayıcıdaki yer imlerinizi ve parolalarınızı alın.')}</p>
      {note && (
        <p role="alert" className="mt-3 text-[13px] text-warn">
          {note}
        </p>
      )}
      <ImportPicker />
      <p className="mt-4 text-xs text-ink-dim">{tx('Bu adımı geçebilirsiniz; aktarma Ayarlar’da da vardır.')}</p>
      <Button variant="primary" className="mt-3 w-full" onClick={() => useUI.getState().finishWelcome()}>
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
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const step = welcome ? LAST : chosen;
  const side = useSide(theme.mode);

  // The button that was pressed may be gone with its step: the keyboard goes on from the new one.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step > 0 && !body.current?.parentElement?.contains(document.activeElement)) body.current?.focus();
  }, [step]);

  const wear = (next: Theme) => {
    setTheme(next);
    // Shown at once, so the choice is made by looking.
    applyTheme(next);
  };

  return (
    <div className="relative h-full overflow-hidden">
      <Scene side={side} />
      <main className="relative flex h-full px-4 pt-11 pb-8">
        <div className="kz-pane kz-welcome m-auto w-full" data-step={step}>
          {step === 2 && <SmallBrowser settings={settings} theme={theme} />}
          <div className="flex min-h-0 min-w-0 flex-col">
            <div key={step} ref={body} tabIndex={-1} className="kz-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2" style={{ outline: 'none' }}>
              {step === 0 && <WelcomeStep />}
              {step === 1 && <ShieldStep settings={settings} change={setSettings} />}
              {step === 2 && <LookStep settings={settings} change={setSettings} theme={theme} wear={wear} />}
              {step === 3 && <VaultStep create={(password, hello) => createVault(password, settings, theme, hello)} />}
              {step === LAST && <ImportStep />}
            </div>

            {step < LAST && (
              <footer className={step === 0 ? 'mt-6' : 'mt-5 flex items-center justify-between gap-3'}>
                {step > 0 && (
                  <Button variant="quiet" onClick={() => setStep((s) => s - 1)} disabled={busy}>
                    {tx('Geri')}
                  </Button>
                )}
                {step < 3 && (
                  <Button variant="primary" onClick={() => setStep((s) => s + 1)} className={step === 0 ? 'min-h-11 w-full text-[15px]' : 'min-w-28'}>
                    {step === 0 ? tx('Başla') : tx('Devam')}
                  </Button>
                )}
              </footer>
            )}
            {step === 0 && <RestorePackage />}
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
