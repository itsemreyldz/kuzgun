import { tx } from '../lib/lang';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { usePaneSuspend } from '../lib/panes';

import type { MenuItem, MenuProps } from './Menu';

/** A menu drawn inside the window: where there are no native pages (tests, the web build). Hides them while open. */
export function MenuInPage({
  label,
  at,
  items,
  slider,
  onClose,
}: MenuProps) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [sub, setSub] = useState<MenuItem | null>(null);
  usePaneSuspend(true, 'menu');

  const buttons = () => Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const opener = document.activeElement;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)),
    });
    buttons()[0]?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected && el.contains(document.activeElement)) opener.focus();
    };
  }, [at.x, at.y, sub]);

  const onKey = (e: KeyboardEvent) => {
    const all = buttons();
    const cur = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = (i: number) => all[(i + all.length) % all.length]?.focus();
    if (e.key === 'ArrowDown') to(cur + 1);
    else if (e.key === 'ArrowUp') to(cur - 1);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(all.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="fixed inset-0 z-[58]" data-no-ring onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="menu"
        aria-label={label}
        onKeyDown={onKey}
        className="glass kz-pop absolute max-h-[calc(100vh-8px)] min-w-52 overflow-y-auto rounded-lg p-1 shadow-2xl"
        style={{ left: pos.x, top: pos.y }}
      >
        {sub ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => setSub(null)}
            className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md border-b border-line px-2.5 text-left text-[13px] text-ink-dim hover:bg-white/[0.08]"
          >
            <span className="w-4 shrink-0" aria-hidden="true">‹</span>
            {tx('Geri')}
          </button>
        ) : (
          slider && <SliderLine slider={slider} />
        )}
        {(sub?.items ?? items).map((it) => (
          <button
            key={it.label}
            type="button"
            role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={it.checked}
            disabled={it.disabled}
            aria-haspopup={it.items ? 'menu' : undefined}
            onClick={() => {
              if (it.items) return setSub(it);
              onClose();
              it.run?.();
            }}
            className={`flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-white/[0.08] focus-visible:bg-white/[0.08] disabled:cursor-default disabled:opacity-40 ${
              it.separated ? 'mt-1 border-t border-line pt-1' : ''
            }`}
          >
            <span className="grid w-4 shrink-0 place-items-center text-ink-dim" aria-hidden="true">
              {it.icon}
            </span>
            <span className="flex-1">{it.label}</span>
            {it.checked && <span aria-hidden="true">✓</span>}
            {it.items && <span aria-hidden="true">›</span>}
            {it.hint && <span className="font-mono text-[10px] text-ink-faint">{it.hint}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The level control above a menu's lines. */
function SliderLine({ slider }: { slider: NonNullable<MenuProps['slider']> }) {
  const [value, setValue] = useState(slider.value);
  return (
    <label className="flex items-center gap-2 border-b border-line px-2.5 py-2 text-xs text-ink-dim">
      <span>{slider.label}</span>
      <input
        type="range"
        min={0}
        max={slider.max}
        step={slider.step}
        value={value}
        aria-label={slider.label}
        onChange={(e) => {
          setValue(Number(e.target.value));
          slider.onChange(Number(e.target.value));
        }}
        className="min-w-0 flex-1 accent-[var(--kz-accent)]"
      />
      <span className="w-9 text-right font-mono text-[11px]">%{value}</span>
    </label>
  );
}
