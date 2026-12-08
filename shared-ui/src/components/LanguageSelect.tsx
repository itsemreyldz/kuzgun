import { isLang, LANGUAGES, tx } from '../lib/lang';
import { useUI } from '../store';
import { inputClass } from './ui';

/** Interface language; each one is listed under its own name. */
export function LanguageSelect() {
  const lang = useUI((s) => s.lang);
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-left text-[13px] font-medium">
      <span>
        {lang === 'tr' ? 'Dil / Language' : tx('Dil')}
        <span className="block text-xs font-normal text-ink-muted">{tx('Arayüzün dili; seçince hemen değişir')}</span>
      </span>
      <select
        data-testid="language"
        value={lang}
        onChange={(e) => isLang(e.target.value) && void useUI.getState().setLanguage(e.target.value)}
        className={`${inputClass} !w-40`}
      >
        {LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
