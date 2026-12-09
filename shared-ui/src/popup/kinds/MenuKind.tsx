// A menu, drawn in the popup window from plain data. The main window keeps the
// functions; this only says which line was chosen.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import type { MenuNode, MenuPayload } from '../../lib/popupTypes';

export default function MenuKind({ payload, onChoose }: { payload: MenuPayload; onChoose: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<MenuNode | null>(null);
  const [level, setLevel] = useState(payload.slider?.value ?? 0);
  const buttons = () => Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);

  useEffect(() => {
    buttons()[0]?.focus();
  }, [sub]);

  const onKey = (e: KeyboardEvent) => {
    const all = buttons();
    const cur = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = (i: number) => all[(i + all.length) % all.length]?.focus();
    if (e.key === 'ArrowDown') to(cur + 1);
    else if (e.key === 'ArrowUp') to(cur - 1);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(all.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={box}
      role="menu"
      aria-label={payload.label}
      onKeyDown={onKey}
      className="glass kz-pop w-full overflow-y-auto rounded-lg p-1"
    >
      {sub && (
        <button
          type="button"
          role="menuitem"
          onClick={() => setSub(null)}
          className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md border-b border-line px-2.5 text-left text-[13px] text-ink-dim hover:bg-white/[0.08]"
        >
          <span className="w-4 shrink-0" aria-hidden="true">‹</span>
          {tx('Geri')}
        </button>
      )}
      {payload.slider && !sub && (
        <label className="flex items-center gap-2 border-b border-line px-2.5 py-2 text-xs text-ink-dim">
          <span>{payload.slider.label}</span>
          <input
            type="range"
            min={0}
            max={payload.slider.max}
            step={payload.slider.step}
            value={level}
            aria-label={payload.slider.label}
            onChange={(e) => {
              setLevel(Number(e.target.value));
              void bridge.popupNotify({ do: 'slider', value: Number(e.target.value) });
            }}
            className="min-w-0 flex-1 accent-[var(--kz-accent)]"
          />
          <span className="w-9 text-right font-mono text-[11px]">%{level}</span>
        </label>
      )}
      {(sub?.items ?? payload.items).map((it) => (
        <button
          key={it.id}
          type="button"
          role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={it.checked}
          disabled={it.disabled}
          aria-haspopup={it.items ? 'menu' : undefined}
          onClick={() => (it.items ? setSub(it) : onChoose(it.id))}
          className={`flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-white/[0.08] focus-visible:bg-white/[0.08] disabled:cursor-default disabled:opacity-40 ${
            it.separated ? 'mt-1 border-t border-line pt-1' : ''
          }`}
        >
          {/* The markup is the static SVG of one of KUZGUN's own icons, made by the main window. */}
          <span className="grid w-4 shrink-0 place-items-center text-ink-dim" aria-hidden="true" dangerouslySetInnerHTML={it.icon ? { __html: it.icon } : undefined} />
          <span className="flex-1">{it.label}</span>
          {it.checked && <span aria-hidden="true">✓</span>}
          {it.items && <span aria-hidden="true">›</span>}
          {it.hint && <span className="font-mono text-[10px] text-ink-faint">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
