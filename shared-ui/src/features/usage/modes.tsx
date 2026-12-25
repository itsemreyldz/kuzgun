// The two ways the vault opens, told the same way in the first run and in the settings.
import type { ReactNode } from 'react';
import { mark, tx } from '../../lib/lang';

export type Way = 'standard' | 'protected';

export const WAYS: { id: Way; name: string; short: string; plain: string }[] = [
  {
    id: 'standard',
    name: mark('Standart'),
    short: mark('Parola sorulmaz, doğrudan açılır.'),
    plain: mark('Verileriniz yine şifreli durur. Ama bu Windows hesabını kullanabilen herkes KUZGUN’u da kullanabilir.'),
  },
  {
    id: 'protected',
    name: mark('Korumalı'),
    short: mark('Açılırken ana parolanız sorulur.'),
    plain: mark('Bilgisayarı başkalarıyla paylaşıyorsanız bunu seçin. Parolayı unutursanız kasa açılamaz.'),
  },
];

export function WayCards({ value, onChange, offered, note }: { value: Way | null; onChange: (way: Way) => void; offered: boolean; note?: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{tx('Kullanım modu')}</legend>
      {WAYS.map((way) => {
        const off = way.id === 'standard' && !offered;
        const on = value === way.id;
        return (
          <label
            key={way.id}
            data-way={way.id}
            className={`kz-spot flex gap-3 rounded-xl border px-4 py-3 text-left transition-colors duration-150 ${off ? 'cursor-default' : 'cursor-pointer'} ${on ? 'border-accent bg-accent/10' : `border-transparent bg-wash/[0.045] ${off ? '' : 'hover:bg-wash/[0.08]'}`}`}
          >
            <input type="radio" name="way" className="sr-only" checked={on} disabled={off} onChange={() => onChange(way.id)} aria-labelledby={`way-${way.id}-name`} aria-describedby={`way-${way.id}`} />
            <span aria-hidden="true" className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors duration-150 ${off ? 'opacity-40' : ''} ${on ? 'border-accent' : 'border-line-strong'}`}>
              <span className={`h-2 w-2 rounded-full bg-accent transition-transform duration-150 ${on ? 'scale-100' : 'scale-0'}`} />
            </span>
            <span className="min-w-0">
              <span id={`way-${way.id}-name`} className={`block text-sm font-semibold ${off ? 'text-ink-dim' : ''}`}>{tx(way.name)}</span>
              <span id={`way-${way.id}`} className="mt-0.5 block text-[13px] leading-relaxed text-pretty text-ink-dim">
                {tx(way.short)} {off ? tx('Taşınabilir kopyada yoktur: birçok bilgisayarda açılabildiği için parola gerekir.') : tx(way.plain)}
              </span>
            </span>
          </label>
        );
      })}
      {note}
    </fieldset>
  );
}
