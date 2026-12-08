// The first three steps of the first run: what KUZGUN is, how much it holds back, and
// how it looks. Each choice is shown the moment it is made.

import type { CSSProperties } from 'react';
import { LanguageSelect } from '../../components/LanguageSelect';
import { RestorePackage } from '../../components/RestorePackage';
import { THEMES } from '../../components/ThemeStudioModal';
import { Switch } from '../../components/ui';
import { CheckIcon, EraserIcon, EyeIcon, LockIcon, ShieldIcon } from '../../components/icons';
import { TAGLINE, TAGLINE_EN } from '../../i18n';
import { mark, tx } from '../../lib/lang';
import { LEVELS, levelOf, withLevel } from '../../lib/privacyLevel';
import type { DecoyKind, Settings, ThemePreset } from '../../lib/types';
import { Emblem } from '../brand/Brand';

const chip = (on: boolean) => `kz-spot cursor-pointer rounded-md border px-3 py-2 text-sm ${on ? 'border-accent bg-accent/10' : 'border-line hover:bg-white/5'}`;
const rise = (order: number): CSSProperties => ({ animationDelay: `${order * 90}ms` });

export interface Choices {
  settings: Settings;
  change: (settings: Settings) => void;
}

export function WelcomeStep() {
  const points = [
    [LockIcon, 'text-accent', tx('Her şey cihazınızda.'), tx('Kasanız güçlü şifrelemeyle yalnız bu bilgisayarda saklanır; sunucu, hesap veya veri toplama yoktur.')],
    [ShieldIcon, 'text-accent', tx('Kalkan varsayılan açık.'), tx('İzleyiciler, reklamlar, üçüncü taraf çerezler ve parmak izi denemeleri engellenir.')],
  ] as const;
  return (
    <section aria-labelledby="ob-h0">
      <div className="kz-rise mb-4 w-fit">
        <Emblem size={56} />
      </div>
      <h1 id="ob-h0" className="kz-rise text-2xl font-semibold tracking-tight" style={rise(1)}>
        {tx(TAGLINE)}
      </h1>
      <p className="telemetry kz-rise mt-1 text-ink-dim" style={rise(2)}>
        {TAGLINE_EN}
      </p>
      <div className="mt-4">
        <LanguageSelect />
      </div>
      <ul className="mt-4 space-y-4 text-sm text-ink-dim">
        {points.map(([Icon, colour, title, body], i) => (
          <li key={title} className="kz-rise flex gap-3" style={rise(3 + i)}>
            <Icon className={`mt-0.5 shrink-0 ${colour}`} />
            <span>
              <strong className="text-ink">{title}</strong> {body}
            </span>
          </li>
        ))}
        <li className="kz-rise flex gap-3" style={rise(5)}>
          <EraserIcon className="mt-0.5 shrink-0 text-danger-ink" />
          <span>
            <strong className="text-ink">{tx('Panik ekranı.')}</strong>{' '}
            <kbd className="rounded bg-white/10 px-1.5 font-mono text-xs">{'Ctrl+Shift+X'}</kbd>{' '}{tx('ile bellekteki izleri silin, arayüz saniyenin beşte birinde sıradan bir haber tarayıcısına dönüşsün.')}
          </span>
        </li>
      </ul>
      <RestorePackage />
    </section>
  );
}

/** What the chosen switches actually do, in one line each. */
const PREVIEW: [string, (s: Settings) => [boolean, string]][] = [
  [mark('Reklam ve izleyiciler'), (s) => [s.shield_enabled, s.shield_enabled ? mark('Engellenir') : mark('Engellenmez')]],
  [mark('Üçüncü taraf çerezler'), (s) => [s.block_third_party_cookies, s.block_third_party_cookies ? mark('Engellenir') : mark('İzin verilir')]],
  [mark('Parmak izi'), (s) => [s.fingerprint_guard, s.fingerprint_guard ? mark('Bozulur') : mark('Korunmaz')]],
  [mark('Aramalar'), (s) => [!s.search_cockpit, s.search_cockpit ? mark('KUZGUN Arama (Google)') : 'DuckDuckGo']],
  [mark('Sayfaya önceden bağlanma'), (s) => [!s.preconnect, s.preconnect ? mark('Açık') : mark('Kapalı')]],
  [mark('Gezinme geçmişi'), (s) => [!s.save_history, s.save_history ? mark('Şifreli kasada tutulur') : mark('Hiç kaydedilmez')]],
];

export function ShieldStep({ settings, change }: Choices) {
  const patch = (p: Partial<Settings>) => change({ ...settings, ...p });
  return (
    <section aria-labelledby="ob-h1">
      <h2 id="ob-h1" className="mb-2 text-xl font-semibold">
        {tx('Ne kadar gizlilik?')}
      </h2>
      <p className="mb-3 text-sm text-ink-dim">{tx('Dilediğiniz zaman Ayarlar’dan değiştirebilirsiniz.')}</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{tx('Gizlilik düzeyi')}</legend>
        {LEVELS.map((l) => (
          <label key={l.id} className={chip(levelOf(settings) === l.id)}>
            <input type="radio" name="level" className="sr-only" checked={levelOf(settings) === l.id} onChange={() => change(withLevel(settings, l.id))} />
            <span className="font-medium">{l.label}</span>
            <span className="block text-xs text-ink-dim">{l.hint}</span>
          </label>
        ))}
      </fieldset>
      <dl aria-label={tx('Bu seçimle olacaklar')} aria-live="polite" className="mt-4 rounded-lg border border-line bg-obsidian px-3 py-2">
        {PREVIEW.map(([name, read]) => {
          const [guarded, value] = read(settings);
          return (
            <div key={name} className="flex items-center gap-2 py-1 text-[13px]">
              <span aria-hidden="true" className={`grid w-4 shrink-0 place-items-center ${guarded ? 'text-accent' : 'text-ink-faint'}`}>
                {guarded ? <CheckIcon width={14} height={14} /> : '·'}
              </span>
              <dt className="min-w-0 flex-1 text-ink-dim">{tx(name)}</dt>
              <dd className="text-right">{tx(value)}</dd>
            </div>
          );
        })}
      </dl>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium">{tx('Ayrıntıları göster')}</summary>
        <div className="divide-y divide-line">
          <Switch label={tx('Kalkan')} description={tx('Reklam ve izleyici engelleme')} checked={settings.shield_enabled} onChange={(v) => patch({ shield_enabled: v })} />
          <Switch label={tx('Üçüncü taraf çerezleri engelle')} checked={settings.block_third_party_cookies} onChange={(v) => patch({ block_third_party_cookies: v })} />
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
              <label key={k} className={`${chip(settings.ghost_decoy === k)} text-center`}>
                <input type="radio" name="decoy" className="sr-only" checked={settings.ghost_decoy === k} onChange={() => patch({ ghost_decoy: k })} />
                {k === 'news' ? tx('Haber tarayıcısı') : tx('Hava durumu')}
              </label>
            ))}
          </div>
        </fieldset>
      </details>
    </section>
  );
}

/** A small drawing of where the tabs sit. */
function TabSketch({ vertical }: { vertical: boolean }) {
  return (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden="true" className="mx-auto mb-1">
      <rect x="0.5" y="0.5" width="63" height="39" rx="4" fill="none" stroke="currentColor" strokeOpacity="0.3" />
      {[0, 1, 2].map((i) => (
        <rect key={i} x={vertical ? 4 : 4 + i * 19} y={vertical ? 5 + i * 8 : 4} width={vertical ? 14 : 16} height="5" rx="1.5" className={i === 0 ? 'fill-accent' : 'fill-current opacity-30'} />
      ))}
    </svg>
  );
}

export function LookStep({ settings, change, preset, pickTheme }: Choices & { preset: ThemePreset; pickTheme: (preset: ThemePreset) => void }) {
  return (
    <section aria-labelledby="ob-h2">
      <h2 id="ob-h2" className="mb-3 text-xl font-semibold">
        {tx('Görünüm ve çalışma düzeni')}
      </h2>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{tx('Tema')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {THEMES.map(([id, name]) => (
            <label key={id} className={`${chip(preset === id)} text-center`}>
              <input type="radio" name="theme" className="sr-only" checked={preset === id} onChange={() => pickTheme(id)} />
              {tx(name)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium">{tx('Sekmeler')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((vertical) => (
            <label key={String(vertical)} className={`${chip(settings.vertical_tabs === vertical)} text-center`}>
              <input type="radio" name="tabs" className="sr-only" checked={settings.vertical_tabs === vertical} onChange={() => change({ ...settings, vertical_tabs: vertical })} />
              <TabSketch vertical={vertical} />
              {vertical ? tx('Solda dikey') : tx('Üstte yatay')}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-3">
        <Switch
          label={tx('Son sekmeleri geri aç')}
          description={tx('Kapalıyken yeni sekmede “Neredeydim?” kartıyla sorulur')}
          checked={settings.restore_session}
          onChange={(v) => change({ ...settings, restore_session: v })}
        />
      </div>
    </section>
  );
}
