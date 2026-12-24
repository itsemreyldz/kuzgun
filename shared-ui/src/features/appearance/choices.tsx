import { useId, type ReactNode } from 'react';

/** One of a few: a row of named segments. Radio inputs, so the arrow keys work by themselves. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className="kz-setting flex min-h-[52px] flex-wrap items-center justify-between gap-x-5 gap-y-1.5 py-2">
      <legend className="float-left text-[13px] font-medium">{label}</legend>
      <div className="kz-segments flex">
        {options.map(([id, text]) => (
          <label key={id} className="kz-segment-option cursor-pointer">
            <input type="radio" name={name} className="sr-only" checked={value === id} onChange={() => onChange(id)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Range({ label, value, min, max, step = 1, unit, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (value: number) => void }) {
  return (
    <label className="kz-setting flex min-h-[44px] items-center gap-4 text-[13px]">
      <span className="min-w-0 flex-1 font-medium">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-40 shrink-0" />
      <span className="w-11 shrink-0 text-right text-xs text-ink-dim tabular-nums">
        {value}
        {unit}
      </span>
    </label>
  );
}

/** A picture to choose by looking, with its name under it. */
export function Swatch({ group, name, checked, onPick, children }: { group: string; name: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label className="kz-swatch block cursor-pointer text-center">
      <input type="radio" name={group} className="sr-only" checked={checked} onChange={onPick} />
      <span aria-hidden="true" className="kz-swatch-tile relative block aspect-[16/10] overflow-hidden rounded-lg border border-line bg-obsidian">
        {children}
      </span>
      <span className="kz-swatch-name mt-1.5 block truncate text-xs text-ink-dim">{name}</span>
    </label>
  );
}
