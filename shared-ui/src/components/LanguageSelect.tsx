import { useEffect, useRef } from 'react';
import { isLang, LANGUAGES, tx } from '../lib/lang';
import { useUI } from '../store';
import { inputClass } from './ui';

/** Interface language; each one is listed under its own name. `small`: the choice alone, for a quiet corner. */
/** The whole interface is made anew in the other language; whoever chose it with the keyboard goes on from the same place. */
let chosenHere = false;

export function LanguageSelect({ small = false }: { small?: boolean }) {
  const lang = useUI((s) => s.lang);
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (chosenHere) select.current?.focus();
    chosenHere = false;
  }, []);
  const choice = (
    <select
      ref={select}
      data-testid="language"
      value={lang}
      aria-label={small ? (lang === 'tr' ? 'Dil / Language' : tx('Dil')) : undefined}
      onChange={(e) => {
        if (!isLang(e.target.value)) return;
        chosenHere = document.activeElement === e.target;
        void useUI.getState().setLanguage(e.target.value);
      }}
      className={small ? 'h-8 w-fit justify-self-start rounded-lg bg-wash/[0.06] pl-3 text-[13px] text-ink hover:bg-wash/10' : `${inputClass} !w-44`}
    >
      {LANGUAGES.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  );
  if (small) return choice;
  return (
    <label className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2.5 text-left text-[13px] font-medium">
      <span>
        {lang === 'tr' ? 'Dil / Language' : tx('Dil')}
        <span className="block text-xs font-normal text-ink-dim">{tx('Arayüzün dili; seçince hemen değişir')}</span>
      </span>
      {choice}
    </label>
  );
}
