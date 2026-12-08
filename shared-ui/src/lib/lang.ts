// Interface language. Turkish is the source: every visible text is written in
// Turkish inside `tx()`, and the other languages are dictionaries keyed by that
// text, loaded only when chosen.

export const LANGUAGES = [
  { id: 'tr', name: 'Türkçe', locale: 'tr-TR' },
  { id: 'en', name: 'English', locale: 'en-GB' },
  { id: 'de', name: 'Deutsch', locale: 'de-DE' },
  { id: 'ru', name: 'Русский', locale: 'ru-RU' },
  { id: 'es', name: 'Español', locale: 'es-ES' },
  { id: 'fr', name: 'Français', locale: 'fr-FR' },
] as const;

export type Lang = (typeof LANGUAGES)[number]['id'];
export type Dictionary = Record<string, string>;

const LOADERS: Record<Exclude<Lang, 'tr'>, () => Promise<{ default: Dictionary }>> = {
  en: () => import('../locales/en'),
  de: () => import('../locales/de'),
  ru: () => import('../locales/ru'),
  es: () => import('../locales/es'),
  fr: () => import('../locales/fr'),
};

let current: Lang = 'tr';
let table: Dictionary = {};

export const isLang = (id: unknown): id is Lang => LANGUAGES.some((l) => l.id === id);
export const language = (): Lang => current;
/** For dates and numbers. */
export const locale = (): string => LANGUAGES.find((l) => l.id === current)!.locale;

/** The text in the chosen language; `{0}`, `{1}`… are filled from `args`. */
export function tx(source: string, ...args: (string | number | null | undefined)[]): string {
  const text = table[source] ?? source;
  return args.length ? text.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? '')) : text;
}

/** Marks a text that is kept as it is here and passed to `tx` where it is shown. */
export const mark = <T extends string>(source: T): T => source;

export async function loadLanguage(id: Lang): Promise<void> {
  table = id === 'tr' ? {} : (await LOADERS[id]()).default;
  current = id;
  // Capital letters follow the language: in Turkish "i" becomes "İ".
  document.documentElement.lang = id;
}
