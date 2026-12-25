// The welcome of the first run, and what its last step offers to those who want it now: how much KUZGUN
// holds back and how it looks. Each choice is shown the moment it is made.

import { useId, type CSSProperties } from 'react';
import { Switch } from '../../components/ui';
import { CheckIcon, EyeIcon } from '../../components/icons';
import { mark, tx } from '../../lib/lang';
import { LEVELS, levelOf, withLevel } from '../../lib/privacyLevel';
import { useSide } from '../../lib/useSide';
import { NO_WALLPAPER, WALLPAPERS } from '../../lib/wallpapers';
import type { DecoyKind, Settings, Theme } from '../../lib/types';
import { LookBasics } from '../appearance/LookControls';
import { Swatch } from '../appearance/choices';
import { Backdrop } from '../home/Backdrop';
import { Emblem } from '../brand/Brand';

const chip = (on: boolean) => `kz-spot cursor-pointer rounded-xl border px-4 py-2.5 text-sm transition-colors duration-150 ${on ? 'border-accent bg-accent/10' : 'border-transparent bg-wash/[0.045] hover:bg-wash/[0.08]'}`;
const rise = (order: number): CSSProperties => ({ animationDelay: `${order * 45}ms` });

export interface Choices {
  settings: Settings;
  change: (settings: Settings) => void;
}

export function WelcomeStep() {
  return (
    <section aria-labelledby="ob-h0" className="text-center">
      <div className="kz-rise mx-auto w-fit">
        <Emblem size={64} />
      </div>
      <h1 id="ob-h0" className="kz-rise mt-5 font-display text-[28px] leading-tight font-semibold tracking-tight" style={rise(1)}>
        {tx('Lykia’ya hoş geldiniz')}
      </h1>
      <p className="kz-rise mx-auto mt-2.5 max-w-[38ch] text-[14px] leading-relaxed text-pretty text-ink-dim" style={rise(2)}>
        {tx('Kasanız güçlü şifrelemeyle yalnız bu bilgisayarda saklanır; sunucu, hesap veya veri toplama yoktur.')}
      </p>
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
      <h2 id="ob-h1" className="mb-2 text-2xl font-semibold tracking-tight">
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
      <dl aria-label={tx('Bu seçimle olacaklar')} aria-live="polite" className="mt-5 px-1">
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
      <Switch
        label={tx('Kopyalanan parolaları 30 saniye sonra panodan sil')}
        checked={settings.clipboard_clear_secs === 30}
        onChange={(v) => patch({ clipboard_clear_secs: v ? 30 : 0 })}
      />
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
          <p className="mb-3 text-xs leading-relaxed text-ink-dim">
            <kbd className="rounded bg-wash/10 px-1.5 font-mono text-xs">{'Ctrl+Shift+X'}</kbd>{' '}{tx('tarayıcıyı gizler ve gizli sekmeleri kapatır. Normal sekmeler kalır. Kasayı ayrıca kilitleyebilirsiniz.')}
          </p>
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

type Layout = 'top' | 'one' | 'side';
const LAYOUTS: [Layout, string][] = [
  ['one', mark('Tek satır')],
  ['top', mark('Üstte yatay')],
  ['side', mark('Solda dikey')],
];
export const layoutOf = (s: Settings): Layout => (s.vertical_tabs ? 'side' : s.compact_bar ? 'one' : 'top');

/** A small drawing of where the tabs sit. */
function TabSketch({ layout }: { layout: Layout }) {
  const tab = (i: number) => (layout === 'side' ? { x: 4, y: 5 + i * 8, width: 14 } : layout === 'one' ? { x: 4 + i * 8, y: 4, width: 6.5 } : { x: 4 + i * 19, y: 4, width: 16 });
  const address = layout === 'side' ? { x: 21, y: 4, width: 39 } : layout === 'one' ? { x: 22, y: 4, width: 22 } : { x: 4, y: 12, width: 56 };
  return (
    <svg viewBox="0 0 64 40" width="64" height="40" aria-hidden="true" className="mx-auto mb-1">
      <rect x="0.5" y="0.5" width="63" height="39" rx="4" fill="none" stroke="currentColor" strokeOpacity="0.3" />
      {(layout === 'one' ? [0, 1] : [0, 1, 2]).map((i) => (
        <rect key={i} {...tab(i)} height="5" rx="1.5" className={i === 0 ? 'fill-accent' : 'fill-current opacity-30'} />
      ))}
      <rect {...address} height="5" rx="2.5" className="fill-current opacity-15" />
    </svg>
  );
}

/** A few of the pictures; the rest wait in the settings. */
const PICTURES = ['', 'lykia', 'glass', 'wave'];

function Pictures({ theme, wear }: { theme: Theme; wear: (theme: Theme) => void }) {
  const group = useId();
  const side = useSide(theme.mode);
  return (
    <fieldset className="mt-4">
      <legend className="mb-2 text-sm font-medium">{tx('Duvar kâğıdı')}</legend>
      <div className="grid grid-cols-4 gap-3">
        {PICTURES.map((id) => (
          <Swatch key={id || 'none'} group={group} name={id ? tx(WALLPAPERS.find((w) => w.id === id)!.name) : tx('Yok')} checked={theme.wallpaper.id === id} onPick={() => wear({ ...theme, wallpaper: { ...NO_WALLPAPER, id } })}>
            <Backdrop choice={{ ...NO_WALLPAPER, id }} side={side} thumb />
          </Swatch>
        ))}
      </div>
    </fieldset>
  );
}

export function LookStep({ settings, change, theme, wear }: Choices & { theme: Theme; wear: (theme: Theme) => void }) {
  return (
    <section aria-labelledby="ob-h2">
      <h2 id="ob-h2" className="mb-3 text-2xl font-semibold tracking-tight">
        {tx('Görünüm ve çalışma düzeni')}
      </h2>
      <LookBasics theme={theme} onChange={wear} brief />
      <Pictures theme={theme} wear={wear} />
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium">{tx('Sekmeler')}</legend>
        <div className="grid grid-cols-3 gap-2">
          {LAYOUTS.map(([layout, name]) => (
            <label key={layout} className={`${chip(layoutOf(settings) === layout)} text-center`}>
              <input type="radio" name="tabs" className="sr-only" checked={layoutOf(settings) === layout} onChange={() => change({ ...settings, vertical_tabs: layout === 'side', compact_bar: layout === 'one' })} />
              <TabSketch layout={layout} />
              {tx(name)}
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
