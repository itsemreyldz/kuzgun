import { LanguageSelect } from './LanguageSelect';
import { tx, mark } from '../lib/lang';
import { useMemo, useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { RestorePackage } from './RestorePackage';
import { passwordStrength } from '../lib/password';
import { errorText, STRENGTH_HINT, STRENGTH_LABEL, TAGLINE, TAGLINE_EN } from '../i18n';
import type { DecoyKind, Settings, ThemePreset } from '../lib/types';
import { LEVELS, levelOf, withLevel } from '../lib/privacyLevel';
import { THEMES } from './ThemeStudioModal';
import { Button, Field, Switch } from './ui';
import { EraserIcon, EyeIcon, LockIcon, ShieldIcon } from './icons';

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
};

const STEPS = [mark('Hoş geldiniz'), mark('Görünüm ve gizlilik'), mark('Ana parola')] as const;

const chip = (on: boolean) => `cursor-pointer rounded-md border px-3 py-2 text-sm ${on ? 'border-accent bg-accent/10' : 'border-line hover:bg-white/5'}`;

export function OnboardingWizard() {
  const createVault = useUI((s) => s.createVault);
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);

  const [step, setStep] = useState(0);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [preset, setPreset] = useState<ThemePreset>('onyx');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [ack, setAck] = useState(false);

  const strength = useMemo(() => passwordStrength(pw), [pw]);
  const mismatch = pw2.length > 0 && pw !== pw2;
  const canCreate = strength.ok && pw === pw2 && ack && !busy;

  const patch = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    const ok = await createVault(pw, settings, preset);
    if (!ok) setPw2('');
  }

  return (
    <main className="flex h-full items-center justify-center overflow-y-auto p-4">
      <div className="m-auto w-full max-w-xl rounded-lg border border-line bg-surface p-6 sm:p-8">
        <header className="mb-6">
          <p className="telemetry text-accent">{tx('KUZGUN OS • KURULUM')}</p>
          <ol className="mt-3 flex gap-2" aria-label={tx('Kurulum adımları')}>
            {STEPS.map((name, i) => (
              <li
                key={name}
                aria-current={i === step ? 'step' : undefined}
                className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-white/10'}`}
                title={name}
              />
            ))}
          </ol>
          <p className="mt-2 text-xs text-ink-dim">
            {tx('Adım')}{' '}{step + 1}/{STEPS.length} — {tx(STEPS[step]!)}
          </p>
        </header>

          <div key={step} className="kz-fade">
            {step === 0 && (
              <section aria-labelledby="ob-h0">
                <img src="/kuzgun-icon.svg" alt="" width={48} height={48} className="mb-4" />
                <h1 id="ob-h0" className="text-2xl font-semibold tracking-tight">
                  {tx(TAGLINE)}
                </h1>
                <p className="telemetry mt-1 text-ink-dim">{TAGLINE_EN}</p>
                <div className="mt-4">
                  <LanguageSelect />
                </div>
                <ul className="mt-4 space-y-4 text-sm text-ink-dim">
                  <li className="flex gap-3">
                    <LockIcon className="mt-0.5 shrink-0 text-accent" />
                    <span>
                      <strong className="text-ink">{tx('Her şey cihazınızda.')}</strong>{' '}{tx('Kasanız güçlü şifrelemeyle yalnız bu bilgisayarda saklanır; sunucu, hesap veya veri toplama yoktur.')}
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <ShieldIcon className="mt-0.5 shrink-0 text-accent" />
                    <span>
                      <strong className="text-ink">{tx('Kalkan varsayılan açık.')}</strong>{' '}{tx('İzleyiciler, reklamlar, üçüncü taraf çerezler ve parmak izi denemeleri engellenir.')}
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <EraserIcon className="mt-0.5 shrink-0 text-danger-ink" />
                    <span>
                      <strong className="text-ink">{tx('Panik ekranı.')}</strong>{' '}
                      <kbd className="rounded bg-white/10 px-1.5 font-mono text-xs">{'Ctrl+Shift+X'}</kbd>{' '}{tx('ile bellekteki izleri silin, arayüz saniyenin beşte birinde sıradan bir haber tarayıcısına dönüşsün.')}
                    </span>
                  </li>
                </ul>
                <RestorePackage />
              </section>
            )}

            {step === 1 && (
              <section aria-labelledby="ob-h1">
                <h2 id="ob-h1" className="mb-2 text-xl font-semibold">
                  {tx('Görünüm ve gizlilik')}
                </h2>
                <p className="mb-3 text-sm text-ink-dim">{tx('Dilediğiniz zaman Ayarlar’dan değiştirebilirsiniz.')}</p>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">{tx('Tema')}</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {THEMES.map(([id, name]) => (
                      <label key={id} className={`${chip(preset === id)} text-center`}>
                        <input
                          type="radio"
                          name="theme"
                          className="sr-only"
                          checked={preset === id}
                          onChange={() => {
                            setPreset(id);
                            // Shown at once, so the choice is made by looking.
                            document.documentElement.dataset.theme = id;
                          }}
                        />
                        {tx(name)}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="mt-4">
                  <legend className="mb-2 text-sm font-medium">{tx('Gizlilik düzeyi')}</legend>
                  <div className="flex flex-col gap-2">
                    {LEVELS.map((l) => (
                      <label key={l.id} className={chip(levelOf(settings) === l.id)}>
                        <input type="radio" name="level" className="sr-only" checked={levelOf(settings) === l.id} onChange={() => setSettings((s) => withLevel(s, l.id))} />
                        <span className="font-medium">{l.label}</span>
                        <span className="block text-xs text-ink-dim">{l.hint}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium">{tx('Ayrıntıları göster')}</summary>
                <div className="divide-y divide-line">
                  <Switch
                    label={tx('Kalkan')}
                    description={tx('Reklam ve izleyici engelleme')}
                    checked={settings.shield_enabled}
                    onChange={(v) => patch({ shield_enabled: v })}
                  />
                  <Switch
                    label={tx('Üçüncü taraf çerezleri engelle')}
                    checked={settings.block_third_party_cookies}
                    onChange={(v) => patch({ block_third_party_cookies: v })}
                  />
                  <Switch
                    label={tx('Parmak izi koruması')}
                    description={tx('Sitelerin cihazınızı tanımak için yaptığı çizim ve ses ölçümlerini bozar')}
                    checked={settings.fingerprint_guard}
                    onChange={(v) => patch({ fingerprint_guard: v })}
                  />
                  <Switch
                    label={tx('Otomatik güncelleme')}
                    description={tx('Ed25519 imzalı güncellemeler ve filtre listesi (önerilir)')}
                    checked={settings.auto_update}
                    onChange={(v) => patch({ auto_update: v })}
                  />
                </div>
                <fieldset className="mt-4">
                  <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <EyeIcon className="text-danger-ink" />{' '}{tx('Panik ekranı kılığı')}
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(['news', 'weather'] as DecoyKind[]).map((k) => (
                      <label
                        key={k}
                        className={`flex min-h-9 cursor-pointer items-center justify-center rounded-md border px-3 text-sm ${
                          settings.ghost_decoy === k ? 'border-accent bg-accent/10' : 'border-line hover:bg-white/5'
                        }`}
                      >
                        <input
                          type="radio"
                          name="decoy"
                          className="sr-only"
                          checked={settings.ghost_decoy === k}
                          onChange={() => patch({ ghost_decoy: k })}
                        />
                        {k === 'news' ? tx('Haber tarayıcısı') : tx('Hava durumu')}
                      </label>
                    ))}
                  </div>
                </fieldset>
                </details>
              </section>
            )}

            {step === 2 && (
              <form onSubmit={submit} aria-labelledby="ob-h2" noValidate>
                <h2 id="ob-h2" className="mb-1 text-xl font-semibold">
                  {tx('Ana parolanızı belirleyin')}
                </h2>
                <p className="mb-4 text-sm text-ink-dim">
                  {tx('Parola yalnızca bu cihazda kullanılır.')}{' '}<strong className="text-danger-ink">{tx('Kurtarma yolu yoktur')}</strong>{' '}{tx('— kaybederseniz kasa açılamaz.')}
                </p>
                <div className="flex flex-col gap-4">
                  <Field
                    label={tx('Ana parola')}
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoFocus
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                    hint={tx('En az 10 karakter. Uzun bir cümle en iyisidir.')}
                  />
                  <div aria-live="polite">
                    <div className="flex gap-1" aria-hidden="true">
                      {[1, 2, 3, 4].map((n) => (
                        <span
                          key={n}
                          className={`h-1.5 flex-1 rounded-full ${
                            pw && strength.score >= n ? (strength.ok ? 'bg-accent' : 'bg-ghost') : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                    {pw && (
                      <p className="mt-1 text-xs text-ink-dim">
                        <span className="font-medium text-ink">{tx(STRENGTH_LABEL[strength.score]!)}</span> —{' '}
                        {STRENGTH_HINT[strength.hint]}
                      </p>
                    )}
                  </div>
                  <Field
                    label={tx('Parolayı doğrulayın')}
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={pw2}
                    onChange={(e) => setPw2(e.target.value)}
                    error={mismatch ? tx('Parolalar eşleşmiyor.') : null}
                  />
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-[var(--kz-accent)]" />
                    {tx('Parolayı göster')}
                  </label>
                  <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--kz-accent)]" />
                    {tx('Parolamı kaybedersem verilerimin kurtarılamayacağını anlıyorum.')}
                  </label>
                </div>
                {error && (
                  <p role="alert" className="mt-4 text-sm text-danger-ink">
                    {errorText(error.code, error.message)}
                  </p>
                )}
                <Button type="submit" variant="primary" className="mt-6 w-full" disabled={!canCreate}>
                  {busy ? tx('Kasa oluşturuluyor…') : tx('Kasayı oluştur')}
                </Button>
              </form>
            )}
          </div>

        <footer className="mt-6 flex justify-between gap-3">
          <Button variant="quiet" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy}>
            {tx('Geri')}
          </Button>
          {step < STEPS.length - 1 && (
            <Button variant="primary" onClick={() => setStep((s) => s + 1)}>
              {step === 0 ? tx('Başla') : tx('Devam')}
            </Button>
          )}
        </footer>
      </div>
    </main>
  );
}
