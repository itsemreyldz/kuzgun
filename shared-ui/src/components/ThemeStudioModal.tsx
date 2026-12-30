import { useEffect, useRef, useState } from 'react';
import { Range } from '../features/appearance/choices';
import { AtmospherePicker } from '../features/atmosphere/AtmospherePicker';
import { useScene } from '../features/atmosphere/scene';
import { HorizonLook } from '../features/appearance/HorizonLook';
import { LookControls } from '../features/appearance/LookControls';
import { SavedLooks } from '../features/appearance/SavedLooks';
import { Feel } from '../features/motion/Feel';
import { contrastRatio, isHexColor } from '../lib/color';
import { tx } from '../lib/lang';
import { applyTheme, DEFAULT_THEME, shownAccent, shownPalette } from '../lib/theme';
import { useSide } from '../lib/useSide';
import { bridge } from '../lib/bridge';
import { MAX_THEME_BYTES, readTheme, writeTheme } from '../lib/themeFile';
import type { Theme } from '../lib/types';
import { useUI } from '../store';
import { ShieldIcon } from './icons';
import { Button, Modal } from './ui';

/** A colour by its code, with how well it reads on the palette it will stand on. */
function ColorRow({ label, value, shown, onChange, min = 4.5, on }: { label: string; value: string; shown: string; onChange: (v: string) => void; /** 4.5 for text, 3 for fills and icons (WCAG 2.2). */ min?: number; on: string }) {
  const valid = isHexColor(value);
  const ratio = valid ? contrastRatio(shown, on) : 0;
  return (
    <label className="kz-setting flex min-h-[52px] items-center gap-3 py-2 text-[13px]">
      <span className="min-w-0 flex-1 font-medium">{label}</span>
      <span className={`text-xs ${valid && ratio >= min ? 'text-ink-dim' : 'text-danger-ink'}`}>{valid ? (ratio >= min ? tx('Okunur ({0}:1)', ratio.toFixed(1)) : tx('Zor okunur ({0}:1)', ratio.toFixed(1))) : tx('Geçersiz')}</span>
      <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full border border-line-strong" style={{ background: valid ? value : 'transparent' }} />
      <input
        type="text"
        aria-label={tx('{0} onaltılık değer', label)}
        aria-invalid={!valid}
        value={value}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="kz-field h-9 w-24 shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 font-mono text-[13px]"
      />
    </label>
  );
}

/** The parts of the window a theme shows in: a tab, a field, text and buttons. All in the live colours. */
function LiveSample() {
  return (
    <div aria-hidden="true" className="kz-sample mt-4 overflow-hidden rounded-xl border border-line-strong">
      <div className="kz-sample-frame flex items-end gap-1 px-3 pt-2">
        <span className="rounded-t-lg bg-obsidian px-3 py-1.5 text-xs font-medium">{tx('Yeni sekme')}</span>
        <span className="px-3 py-1.5 text-xs text-ink-dim">{tx('Ayarlar')}</span>
      </div>
      <div className="bg-obsidian p-3">
        <div className="mx-auto flex h-8 max-w-[70%] items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs text-ink-faint">
          <ShieldIcon width={14} height={14} className="text-accent" />
          {tx('Ara veya adres gir')}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-xs">
            <span className="block font-semibold">{tx('Başlık')}</span>
            <span className="text-ink-dim">{tx('İkincil yazı')}</span> <span className="text-warn">{tx('Uyarı')}</span> <span className="text-danger-ink">{tx('Hata')}</span>
          </span>
          <span className="rounded-lg bg-wash/8 px-3 py-1.5 text-xs">{tx('Düğme')}</span>
          <span className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent">{tx('Vurgulu düğme')}</span>
        </div>
      </div>
    </div>
  );
}

/** Trying a look out: nothing is kept until it is saved, and every step can be taken back. */
export function ThemeStudioModal() {
  const open = useUI((s) => s.themeOpen);
  const setOpen = useUI((s) => s.setThemeOpen);
  const saved = useUI((s) => s.vault?.data.theme);
  const saveTheme = useUI((s) => s.saveTheme);
  const [draft, setDraft] = useState<Theme | null>(null);
  const [past, setPast] = useState<Theme[]>([]);
  const [saving, setSaving] = useState(false);
  /** The look before the changes, for as long as its key is held. */
  const [before, setBefore] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState(false);

  // A new draft each time the studio opens; what is saved meanwhile must not take the draft away.
  useEffect(() => {
    if (!open) return;
    setDraft(useUI.getState().vault?.data.theme ?? null);
    setPast([]);
    setRefused(false);
  }, [open]);

  // Live preview while editing.
  useEffect(() => {
    if (open && draft) applyTheme(before && saved ? saved : draft);
  }, [open, draft, before, saved]);
  const scene = open ? ((before && saved ? saved : draft)?.atmosphere ?? null) : null;
  useEffect(() => {
    useScene.getState().preview(scene);
    return () => useScene.getState().preview(null);
  }, [scene]);

  const side = useSide(draft?.mode ?? 'system');
  if (!open || !draft) return null;

  const close = () => {
    if (saved) applyTheme(saved);
    setOpen(false);
  };
  const change = (next: Theme) => {
    // Dragging a slider or typing a code is one step, not fifty.
    const moved = (Object.keys(next) as (keyof Theme)[]).filter((k) => next[k] !== draft[k]).join();
    const last = past.at(-1);
    const same = last && (Object.keys(last) as (keyof Theme)[]).filter((k) => last[k] !== draft[k]).join() === moved;
    if (!same) setPast([...past.slice(-29), draft]);
    setDraft(next);
  };
  const undo = () => {
    setDraft(past.at(-1)!);
    setPast(past.slice(0, -1));
  };
  /** A file only fills the draft: it is seen first and kept when the user saves. */
  const bring = async (chosen: File | undefined) => {
    if (!chosen) return;
    const theme = chosen.size > MAX_THEME_BYTES ? null : readTheme(await chosen.text());
    setRefused(!theme);
    if (theme) change(theme);
  };
  const give = () =>
    void bridge
      .textSave('kuzgun-tema.json', writeTheme(draft))
      .then((path) => path && useUI.getState().showToast(tx('Tema dosyaya kaydedildi.')))
      .catch(() => useUI.getState().showToast(tx('Dosya yazılamadı.')));
  const valid = isHexColor(draft.accent) && isHexColor(draft.ghost_accent);
  const dirty = !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const palette = shownPalette(draft, side);

  async function save() {
    if (!draft || !valid) return;
    setSaving(true);
    const ok = await saveTheme(draft);
    setSaving(false);
    if (ok) setOpen(false);
  }

  return (
    <Modal title={tx('Tema Stüdyosu')} description={tx('Değişiklikler anında önizlenir; kaydedene kadar kasaya yazılmaz.')} onClose={close} className="max-w-2xl">
      <LiveSample />
      <div className="mt-2 divide-y divide-line">
        <LookControls theme={draft} onChange={change} />
        <ColorRow label={tx('Vurgu')} value={draft.accent} shown={shownAccent({ ...draft, accent_auto: false }, palette, side)} on={palette.raised} onChange={(accent) => change({ ...draft, accent_auto: false, accent })} />
        <ColorRow min={3} label={tx('Tehlike / panik')} value={draft.ghost_accent} shown={draft.ghost_accent} on={palette.ground} onChange={(ghost_accent) => change({ ...draft, ghost_accent })} />
        <Range label={tx('Panel opaklığı')} value={Math.round(draft.glass_opacity * 100)} min={30} max={95} unit="%" onChange={(v) => change({ ...draft, glass_opacity: v / 100 })} />
        <Range label={tx('Panel bulanıklığı')} value={draft.glass_blur} min={0} max={48} unit=" px" onChange={(glass_blur) => change({ ...draft, glass_blur })} />
        <Feel theme={draft} onChange={change} />
        <HorizonLook draft={draft} side={side} onPick={change} />
        <SavedLooks draft={draft} valid={valid} onPick={change} />
        <div className="py-3">
          <p className="mb-2 text-[13px] font-medium">{tx('Yeni sekmenin ortamı')}</p>
          <AtmospherePicker value={draft.atmosphere} onChange={(atmosphere) => change({ ...draft, atmosphere })} />
        </div>
        <div className="kz-setting flex min-h-[52px] flex-wrap items-center gap-2 py-2">
          <span className="min-w-0 flex-1 text-[13px] font-medium">{tx('Tema dosyası')}</span>
          <input ref={file} type="file" accept=".json,application/json" aria-label={tx('Tema dosyası aç')} className="sr-only" tabIndex={-1} onChange={(e) => (void bring(e.target.files?.[0]), (e.target.value = ''))} />
          <Button variant="quiet" onClick={() => file.current?.click()}>
            {tx('Dosyadan aç')}
          </Button>
          <Button variant="quiet" disabled={!valid} onClick={give}>
            {tx('Dosyaya kaydet')}
          </Button>
          {refused && (
            <p role="alert" className="w-full text-xs text-danger-ink">
              {tx('Bu dosya bir KUZGUN teması değil veya bozuk; hiçbir şey değişmedi.')}
            </p>
          )}
        </div>
      </div>
      <div className="kz-sticky-foot flex items-center gap-2">
        <Button variant="quiet" disabled={!past.length} onClick={undo}>
          {tx('Geri al')}
        </Button>
        <Button variant="quiet" onClick={() => change({ ...DEFAULT_THEME, wallpaper: draft.wallpaper })}>
          {tx('Varsayılana dön')}
        </Button>
        <Button
          variant="quiet"
          disabled={!dirty}
          aria-pressed={before}
          title={tx('Basılı tuttuğunuz sürece kayıtlı görünüm gösterilir')}
          onPointerDown={() => setBefore(true)}
          onPointerUp={() => setBefore(false)}
          onPointerLeave={() => setBefore(false)}
          onPointerCancel={() => setBefore(false)}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), setBefore(true))}
          onKeyUp={() => setBefore(false)}
          onBlur={() => setBefore(false)}
        >
          {tx('Öncekini göster')}
        </Button>
        <span className="flex-1" />
        <Button variant="quiet" onClick={close}>
          {tx('Vazgeç')}
        </Button>
        <Button variant="primary" onClick={save} disabled={!valid || !dirty || saving}>
          {saving ? tx('Kaydediliyor…') : tx('Kaydet')}
        </Button>
      </div>
    </Modal>
  );
}
