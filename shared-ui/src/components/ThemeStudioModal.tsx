import { tx, mark } from '../lib/lang';
import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { contrastRatio, isHexColor, legibleOn, PRESETS, readableOn } from '../lib/color';
import { applyTheme, LIGHT_SURFACES, resolvedMode } from '../lib/theme';
import type { Theme, ThemeMode, ThemePreset } from '../lib/types';
import { Button, Modal, Switch } from './ui';

/** The four looks: name, background and surface swatch. */
export const THEMES: [ThemePreset, string, string, string][] = [
  ['onyx', mark('Kuzgun Gece'), '#09090B', '#15161C'],
  ['frost', mark('Buzlu Kristal'), '#0B1018', '#1B2636'],
  ['emerald', mark('Zümrüt Gölge'), '#050B08', '#11201A'],
  ['oled', mark('Saf OLED Siyah'), '#000000', '#0C0C0E'],
];

/** The look: Pure White, Obsidian (the dark tones below), or whichever the system has. */
const MODES: [ThemeMode, string][] = [
  ['light', mark('Saf Beyaz')],
  ['obsidian', mark('Obsidyen')],
  ['system', mark('Sistemi izle')],
];

function ColorRow({
  label,
  value,
  onChange,
  min = 4.5,
  light = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** 4.5 for text colours, 3 for fills and icons (WCAG 2.2). */
  min?: number;
  /** Pure White shows the colour darkened until it reads (applyTheme); the ratio is of what is shown. */
  light?: boolean;
}) {
  const valid = isHexColor(value);
  const ratio = valid ? (light ? contrastRatio(legibleOn(value, LIGHT_SURFACES), LIGHT_SURFACES[2]) : contrastRatio(value, '#09090B')) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={tx('{0} renk seçici', label)}
          value={valid ? value.toLowerCase() : '#000000'}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-transparent p-0.5"
        />
        <input
          type="text"
          aria-label={tx('{0} onaltılık değer', label)}
          aria-invalid={!valid}
          value={value}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="min-h-9 w-28 rounded-md border border-line bg-obsidian px-3 font-mono text-sm"
        />
        <span className={`telemetry ${valid && ratio >= min ? 'text-ink-dim' : 'text-danger-ink'}`}>
          {valid ? `${ratio.toFixed(1)}:1 ${ratio >= min ? '✓' : tx('düşük kontrast')}` : tx('GEÇERSİZ')}
        </span>
      </div>
    </div>
  );
}

export function ThemeStudioModal() {
  const open = useUI((s) => s.themeOpen);
  const setOpen = useUI((s) => s.setThemeOpen);
  const saved = useUI((s) => s.vault?.data.theme);
  const saveTheme = useUI((s) => s.saveTheme);
  const [draft, setDraft] = useState<Theme | null>(null);
  const [saving, setSaving] = useState(false);

  // Start a draft each time the modal opens.
  useEffect(() => {
    if (open && saved) setDraft(saved);
  }, [open, saved]);

  // Live preview while editing.
  useEffect(() => {
    if (open && draft) applyTheme(draft);
  }, [open, draft]);

  const close = (revert: boolean) => {
    if (revert && saved) applyTheme(saved);
    setOpen(false);
  };

  const valid = !!draft && isHexColor(draft.accent) && isHexColor(draft.ghost_accent);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  async function save() {
    if (!draft || !valid) return;
    setSaving(true);
    const ok = await saveTheme(draft);
    setSaving(false);
    if (ok) setOpen(false);
  }

  if (!open || !draft) return null;
  return (
          <Modal
            title={tx('Tema Stüdyosu')}
            description={tx('Değişiklikler anında önizlenir; kaydedene kadar kasaya yazılmaz.')}
            onClose={() => close(true)}
          >
            <div className="mt-4">
              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-medium">{tx('Tema modu')}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {MODES.map(([mode, name]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={draft.mode === mode}
                      onClick={() => setDraft({ ...draft, mode })}
                      className={`kz-spot flex min-h-9 cursor-pointer items-center justify-center rounded-md border px-2 text-sm ${
                        draft.mode === mode ? 'border-accent bg-accent/10' : 'border-line hover:bg-wash/5'
                      }`}
                    >
                      {tx(name)}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-medium">{tx('Görünüm')}</legend>
                {draft.mode !== 'obsidian' && <p className="mb-2 text-xs text-ink-faint">{tx('Yalnızca koyu görünümde geçerlidir.')}</p>}
                <div className="grid grid-cols-2 gap-2">
                  {THEMES.map(([preset, name, bg, raised]) => (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={draft.preset === preset}
                      onClick={() => setDraft({ ...draft, preset })}
                      className={`kz-spot flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${
                        draft.preset === preset ? 'border-accent bg-accent/10' : 'border-line hover:bg-wash/5'
                      }`}
                    >
                      <span className="h-4 w-6 rounded border border-line-strong" style={{ background: `linear-gradient(135deg, ${bg} 50%, ${raised} 50%)` }} aria-hidden="true" />
                      {tx(name)}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="mb-5">
                <legend className="mb-2 text-sm font-medium">{tx('Hazır renkler')}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {PRESETS.map((p) => {
                    const on = draft.accent.toUpperCase() === p.accent && draft.ghost_accent.toUpperCase() === p.ghost;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDraft({ ...draft, accent: p.accent, ghost_accent: p.ghost })}
                        className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${
                          on ? 'border-accent bg-accent/10' : 'border-line hover:bg-wash/5'
                        }`}
                      >
                        <span className="h-4 w-4 rounded-full" style={{ background: p.accent }} aria-hidden="true" />
                        <span className="h-4 w-4 rounded-full" style={{ background: p.ghost }} aria-hidden="true" />
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-4">
                <ColorRow light={resolvedMode(draft.mode) === 'light'} label={tx('Vurgu (Kalkan, hız)')} value={draft.accent} onChange={(v) => setDraft({ ...draft, accent: v })} />
                <ColorRow min={3} label={tx('Tehlike / panik')} value={draft.ghost_accent} onChange={(v) => setDraft({ ...draft, ghost_accent: v })} />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="glass-range" className="flex justify-between text-sm font-medium">
                    <span>{tx('Panel opaklığı')}</span>
                    <span className="telemetry text-ink-dim">{Math.round(draft.glass_opacity * 100)}%</span>
                  </label>
                  <input
                    id="glass-range"
                    type="range"
                    min={0.3}
                    max={0.95}
                    step={0.01}
                    value={draft.glass_opacity}
                    onChange={(e) => setDraft({ ...draft, glass_opacity: Number(e.target.value) })}
                    className="h-11 w-full cursor-pointer accent-[var(--kz-accent)]"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-1.5">
                <label htmlFor="blur-range" className="flex justify-between text-sm font-medium">
                  <span>{tx('Panel bulanıklığı')}</span>
                  <span className="telemetry text-ink-dim">{draft.glass_blur}px</span>
                </label>
                <input
                  id="blur-range"
                  aria-label={tx('Panel bulanıklığı')}
                  type="range"
                  min={0}
                  max={48}
                  step={1}
                  value={draft.glass_blur}
                  onChange={(e) => setDraft({ ...draft, glass_blur: Number(e.target.value) })}
                  className="h-11 w-full cursor-pointer accent-[var(--kz-accent)]"
                />
              </div>

              <div className="mt-2">
                <Switch
                  label={tx('Araç çubuğu site rengini alsın')}
                  description={tx('Sayfanın kendi bildirdiği renk araç çubuğuna hafifçe karışır; yazılar okunur kalır.')}
                  checked={draft.site_tint}
                  onChange={(site_tint) => setDraft({ ...draft, site_tint })}
                />
              </div>

              <div className="glass mt-5 flex items-center justify-between rounded-md p-3" aria-label={tx('Önizleme')}>
                <span className="telemetry text-ink-dim">{tx('ÖNİZLEME')}</span>
                <span
                  className="rounded-md px-3 py-1 text-xs font-semibold"
                  style={{ background: valid ? draft.accent : '#333', color: valid ? readableOn(draft.accent) : '#fff' }}
                >
                  {tx('Kalkan')}
                </span>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button variant="quiet" onClick={() => close(true)}>
                  {tx('Vazgeç')}
                </Button>
                <Button variant="primary" onClick={save} disabled={!valid || !dirty || saving}>
                  {saving ? tx('Kaydediliyor…') : tx('Kaydet')}
                </Button>
              </div>
            </div>
          </Modal>
  );
}
