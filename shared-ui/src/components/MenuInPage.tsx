import { useMenuKeys } from '../lib/useMenuKeys';
import { BackIcon, ForwardIcon, CheckIcon } from './icons';
import { tx } from '../lib/lang';
import { useLayoutEffect, useRef, useState } from 'react';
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
  const originalFocus = useRef(document.activeElement);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [sub, setSub] = useState<MenuItem | null>(null);
  usePaneSuspend(true, 'menu');

  const { onKey, remember } = useMenuKeys(box, sub, () => setSub(null), onClose);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;

    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)),
    });
  }, [at.x, at.y, sub]);
  useLayoutEffect(() => {
    const opener = originalFocus.current;
    const el = box.current;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected && el?.contains(document.activeElement)) opener.focus();
    };
  }, []);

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
            className="kz-menu-row flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md border-b border-line px-2.5 text-left text-[13px] text-ink-dim hover:bg-wash/[0.08]"
          >
            <BackIcon width={16} height={16} aria-hidden="true" />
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
            onClick={(e) => {
              if (it.items) {
                remember(e.currentTarget);
                return setSub(it);
              }
              onClose();
              it.run?.();
            }}
            className={`kz-menu-row flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-wash/[0.08] focus-visible:bg-wash/[0.08] disabled:cursor-default disabled:opacity-40 ${
              it.separated ? 'kz-menu-parted' : ''
            }`}
          >
            <span className="grid w-4 shrink-0 place-items-center text-ink-dim" aria-hidden="true">
              {it.icon}
            </span>
            <span className="flex-1">{it.label}</span>
            {it.checked && <CheckIcon width={15} height={15} className="text-accent" aria-hidden="true" />}
            {it.items && <ForwardIcon width={14} height={14} aria-hidden="true" />}
            {it.hint && <span className="text-[11px] text-ink-faint">{it.hint}</span>}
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
