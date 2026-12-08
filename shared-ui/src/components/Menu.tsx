import { tx } from '../lib/lang';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { usePaneSuspend } from '../lib/panes';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
  /** Draw a separator above this item. */
  separated?: boolean;
  /** A second level, shown in place of this one. */
  items?: MenuItem[];
  run?: () => void;
}

/** Popup menu at a window point. Hides the native pages while open (they would cover it). */
export function Menu({
  label,
  at,
  items,
  header,
  onClose,
}: {
  label: string;
  at: { x: number; y: number };
  items: MenuItem[];
  /** Controls above the items (a slider, for example). */
  header?: ReactNode;
  onClose: () => void;
}) {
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
          header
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
