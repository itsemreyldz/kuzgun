import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useUI } from '../store';
import { contrastRatio, isHexColor, PRESETS, readableOn } from '../lib/color';
import { applyTheme } from '../lib/theme';
import type { Theme } from '../lib/types';
import { Button, GlassPanel } from './ui';

const FOCUSABLE = 'button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])';

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const valid = isHexColor(value);
  const ratio = valid ? contrastRatio(value, '#000000') : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} renk seçici`}
          value={valid ? value.toLowerCase() : '#000000'}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
        />
        <input
          type="text"
          aria-label={`${label} onaltılık değer`}
          aria-invalid={!valid}
          value={value}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="min-h-11 w-28 rounded-xl border border-line bg-black/50 px-3 font-mono text-sm"
        />
        <span className={`telemetry ${valid && ratio >= 4.5 ? 'text-ink-dim' : 'text-ghost'}`}>
          {valid ? `${ratio.toFixed(1)}:1 ${ratio >= 4.5 ? '✓' : 'düşük kontrast'}` : 'GEÇERSİZ'}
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
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  // Start a draft each time the modal opens; remember what had focus.
  useEffect(() => {
    if (open && saved) {
      opener.current = document.activeElement;
      setDraft(saved);
    }
    if (!open && opener.current instanceof HTMLElement) opener.current.focus();
  }, [open, saved]);

  // Live preview while editing.
  useEffect(() => {
    if (open && draft) applyTheme(draft);
  }, [open, draft]);

  const close = (revert: boolean) => {
    if (revert && saved) applyTheme(saved);
    setOpen(false);
  };

  // Focus trap + Escape.
  useEffect(() => {
    if (!open) return;
    dialog.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      } else if (e.key === 'Tab' && dialog.current) {
        const els = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute('disabled'));
        const first = els[0];
        const last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last?.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saved]);

  const valid = !!draft && isHexColor(draft.accent) && isHexColor(draft.ghost_accent);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  async function save() {
    if (!draft || !valid) return;
    setSaving(true);
    const ok = await saveTheme(draft);
    setSaving(false);
    if (ok) setOpen(false);
  }

  return (
    <AnimatePresence>
      {open && draft && (
        <motion.div
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/60 p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(e) => e.target === e.currentTarget && close(true)}
        >
          <GlassPanel
            role="dialog"
            aria-modal="true"
            aria-labelledby="theme-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-6"
          >
            <div ref={dialog}>
              <h2 id="theme-title" className="text-xl font-semibold">
                Tema Stüdyosu
              </h2>
              <p className="mb-4 text-sm text-ink-dim">Değişiklikler anında önizlenir; kaydedene kadar kasaya yazılmaz.</p>

              <fieldset className="mb-5">
                <legend className="mb-2 text-sm font-medium">Hazır temalar</legend>
                <div className="grid grid-cols-2 gap-2">
                  {PRESETS.map((p) => {
                    const on = draft.accent.toUpperCase() === p.accent && draft.ghost_accent.toUpperCase() === p.ghost;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDraft({ ...draft, accent: p.accent, ghost_accent: p.ghost })}
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${
                          on ? 'border-accent bg-accent/10' : 'border-line hover:bg-white/5'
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
                <ColorRow label="Vurgu (Kalkan, hız)" value={draft.accent} onChange={(v) => setDraft({ ...draft, accent: v })} />
                <ColorRow label="Uyarı / Hayalet" value={draft.ghost_accent} onChange={(v) => setDraft({ ...draft, ghost_accent: v })} />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="glass-range" className="flex justify-between text-sm font-medium">
                    <span>Cam opaklığı</span>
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

              <div className="glass mt-5 flex items-center justify-between rounded-xl p-3" aria-label="Önizleme">
                <span className="telemetry text-ink-dim">NODE #00418 • XCHACHA20 ACTIVE</span>
                <span
                  className="rounded-lg px-3 py-1 text-xs font-semibold"
                  style={{ background: valid ? draft.accent : '#333', color: valid ? readableOn(draft.accent) : '#fff' }}
                >
                  Kalkan
                </span>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button variant="quiet" onClick={() => close(true)}>
                  Vazgeç
                </Button>
                <Button variant="primary" onClick={save} disabled={!valid || !dirty || saving}>
                  {saving ? 'Kaydediliyor…' : 'Kaydet'}
                </Button>
              </div>
            </div>
          </GlassPanel>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
