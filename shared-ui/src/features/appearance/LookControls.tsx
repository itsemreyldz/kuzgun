import { useId } from 'react';
import { mark, tx } from '../../lib/lang';
import { shownAccent, shownPalette } from '../../lib/theme';
import { useSide } from '../../lib/useSide';
import { looksOf } from '../../lib/themes';
import type { Corners, DarkPreset, Density, LightPreset, Motion, Theme, ThemeMode, Tone } from '../../lib/types';
import { Range, Segments, Swatch } from './choices';

type Named<T extends string> = readonly (readonly [T, string])[];

const MODES: Named<ThemeMode> = [
  ['light', mark('Açık tema')],
  ['obsidian', mark('Koyu tema')],
  ['system', mark('Sistemi izle')],
];
const DENSITIES: Named<Density> = [
  ['compact', mark('Sıkı')],
  ['balanced', mark('Dengeli')],
  ['roomy', mark('Ferah')],
];
const CORNERS: Named<Corners> = [
  ['crisp', mark('Az')],
  ['soft', mark('Yumuşak')],
  ['round', mark('Çok')],
];
const MOTIONS: Named<Motion> = [
  ['off', mark('Kapalı')],
  ['minimal', mark('Az')],
  ['balanced', mark('Dengeli')],
  ['expressive', mark('Canlı')],
];
const TONES: Named<Tone | 'off'> = [
  ['off', mark('Kapalı')],
  ['site', mark('Site')],
  ['wallpaper', mark('Duvar kâğıdı')],
  ['space', mark('Çalışma alanı')],
];
const said = <T extends string>(list: Named<T>) => list.map(([id, name]) => [id, tx(name)] as const);

/** The colours an accent is most often changed to; the first is the theme's own. */
const ACCENTS: Named<string> = [
  ['#345FE5', mark('Mavi')],
  ['#0E9AA7', mark('Turkuaz')],
  ['#10B981', mark('Yeşil')],
  ['#F59E0B', mark('Kehribar')],
  ['#E5597A', mark('Gül')],
  ['#A78BFA', mark('Mor')],
];

/** A small window in the colours of a look: frame, plate, a line of text and the accent. */
function Sample({ theme, side }: { theme: Theme; side: 'light' | 'dark' }) {
  const p = shownPalette(theme, side);
  const bar = (width: string, colour: string, height = 3) => <span className="block rounded-full" style={{ width, height, background: colour }} />;
  return (
    <span className="absolute inset-0 flex flex-col gap-[6%] p-[8%]" style={{ background: p.ground }}>
      <span className="flex items-center gap-1">
        {bar('26%', p.raised, 6)}
        {bar('16%', p.raised, 6)}
      </span>
      <span className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 rounded-md px-[9%]" style={{ background: p.surface }}>
        {bar('58%', p.ink)}
        {bar('82%', p.dim)}
        <span className="mt-0.5">{bar('30%', shownAccent({ ...theme, accent_auto: true }, p, side), 6)}</span>
      </span>
    </span>
  );
}

function ThemeCards({ side, theme, onChange, brief = false }: { side: 'light' | 'dark'; theme: Theme; onChange: (theme: Theme) => void; brief?: boolean }) {
  const group = useId();
  const worn = side === 'light' ? theme.light_preset : theme.preset;
  const wearing = (id: string): Theme => (side === 'light' ? { ...theme, light_preset: id as LightPreset } : { ...theme, preset: id as DarkPreset });
  const active = useSide(theme.mode) === side;
  return (
    <fieldset className="py-3">
      <legend className="float-left mb-2 w-full text-[13px] font-medium">
        {side === 'light' ? tx('Açık tema') : tx('Koyu tema')}
        {active && <span className="ml-2 text-xs font-normal text-ink-dim">{tx('Şu an görünen')}</span>}
      </legend>
      <div className={`clear-both grid gap-3 ${brief ? 'grid-cols-4' : 'grid-cols-[repeat(auto-fill,minmax(104px,1fr))]'}`}>
        {looksOf(side, worn).map(([id, name]) => (
          <Swatch key={id} group={group} name={tx(name)} checked={worn === id} onPick={() => onChange(wearing(id))}>
            <Sample theme={wearing(id)} side={side} />
          </Swatch>
        ))}
      </div>
    </fieldset>
  );
}

function Accents({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  const group = useId();
  const side = useSide(theme.mode);
  const own = shownPalette(theme, side).accent;
  const custom = !theme.accent_auto && !ACCENTS.some(([hex]) => hex === theme.accent.toUpperCase());
  const dot = (key: string, name: string, colour: string, checked: boolean, pick: () => void) => (
    <label key={key} title={name} className="kz-dot grid cursor-pointer place-items-center rounded-full">
      <input type="radio" name={group} aria-label={name} className="sr-only" checked={checked} onChange={pick} />
      <span aria-hidden="true" className="block h-5 w-5 rounded-full" style={{ background: colour }} />
    </label>
  );
  return (
    <fieldset className="kz-setting flex min-h-[52px] flex-wrap items-center justify-between gap-x-5 gap-y-1.5 py-2">
      <legend className="float-left text-[13px] font-medium">{tx('Vurgu rengi')}</legend>
      <div className="flex items-center gap-1.5">
        {dot('auto', tx('Temanın rengi'), own, theme.accent_auto, () => onChange({ ...theme, accent_auto: true }))}
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-line-strong" />
        {ACCENTS.map(([hex, name]) => dot(hex, tx(name), hex, !theme.accent_auto && theme.accent.toUpperCase() === hex, () => onChange({ ...theme, accent_auto: false, accent: hex })))}
        <label title={tx('Kendi renginiz')} data-on={custom || undefined} className="kz-dot grid cursor-pointer place-items-center rounded-full">
          <input
            type="color"
            aria-label={tx('Kendi renginiz')}
            value={theme.accent.toLowerCase()}
            onChange={(e) => onChange({ ...theme, accent_auto: false, accent: e.target.value.toUpperCase() })}
            className="kz-color h-5 w-5 cursor-pointer rounded-full"
          />
        </label>
      </div>
    </fieldset>
  );
}

interface LookProps {
  theme: Theme;
  onChange: (theme: Theme) => void;
}

/** Light or dark, and which one: what the first run asks. */
export function LookBasics({ theme, onChange, brief = false }: LookProps & { brief?: boolean }) {
  // `brief`: only the side that is on screen; the other one keeps ours until it is chosen in the settings.
  const seen = useSide(theme.mode);
  return (
    <>
      <Segments label={tx('Açık ya da koyu')} value={theme.mode} options={said(MODES)} onChange={(mode) => onChange({ ...theme, mode })} />
      {(brief ? seen === 'light' : theme.mode !== 'obsidian') && <ThemeCards side="light" theme={theme} onChange={onChange} brief={brief} />}
      {(brief ? seen === 'dark' : theme.mode !== 'light') && <ThemeCards side="dark" theme={theme} onChange={onChange} brief={brief} />}
    </>
  );
}

/** Everything about the look that is chosen by looking. Used by the settings page and the Theme Studio. */
export function LookControls({ theme, onChange }: LookProps) {
  return (
    <>
      <LookBasics theme={theme} onChange={onChange} />
      <Accents theme={theme} onChange={onChange} />
      <Segments label={tx('Yoğunluk')} value={theme.density} options={said(DENSITIES)} onChange={(density) => onChange({ ...theme, density })} />
      <Segments label={tx('Köşe yuvarlaklığı')} value={theme.corners} options={said(CORNERS)} onChange={(corners) => onChange({ ...theme, corners })} />
      <Segments
        label={tx('Araç çubuğu tonu')}
        value={theme.site_tint ? theme.tone : 'off'}
        options={said(TONES)}
        onChange={(tone) => onChange(tone === 'off' ? { ...theme, site_tint: false } : { ...theme, site_tint: true, tone })}
      />
      <Segments label={tx('Hareket')} value={theme.motion} options={said(MOTIONS)} onChange={(motion) => onChange({ ...theme, motion })} />
      <Range label={tx('Yazı boyutu')} value={theme.text_size} min={85} max={130} step={5} unit="%" onChange={(text_size) => onChange({ ...theme, text_size })} />
    </>
  );
}
