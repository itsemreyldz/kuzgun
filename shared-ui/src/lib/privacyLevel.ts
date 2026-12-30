// The three privacy levels offered at first run: each is a set of ordinary
// settings the user can still change one by one.

import { tx } from './lang';
import type { Settings } from './types';

export type PrivacyLevel = 'balanced' | 'strict' | 'ghost';

export const LEVELS: { id: PrivacyLevel; label: string; hint: string }[] = [
  { id: 'balanced', get label() {
    return tx('Dengeli');
  }, get hint() {
    return tx('Reklam ve izleyiciler engellenir, siteler alıştığınız gibi çalışır');
  } },
  { id: 'strict', get label() {
    return tx('Katı');
  }, get hint() {
    return tx('Aramalar DuckDuckGo ile yapılır, sayfalara önceden bağlanılmaz');
  } },
  { id: 'ghost', get label() {
    return tx('Hayalet');
  }, get hint() {
    return tx('Katı’ya ek olarak geçmiş, yazdıklarınız ve site alışkanlıklarınız hiç kaydedilmez');
  } },
];

/** What each level turns on or off; all three keep the shield and its guards on. */
const BALANCED = {
  shield_enabled: true,
  block_third_party_cookies: true,
  fingerprint_guard: true,
  webrtc_guard: true,
  strip_tracking: true,
  lookalike_warning: true,
  search_cockpit: true,
  preconnect: true,
  link_preview: true,
  change_highlight: true,
  save_history: true,
  form_recovery: true,
  video_memory: true,
  zoom_memory: true,
} satisfies Partial<Settings>;

const STRICT = { ...BALANCED, search_cockpit: false, preconnect: false, link_preview: false, change_highlight: false };

const PATCH: Record<PrivacyLevel, Partial<Settings>> = {
  balanced: BALANCED,
  strict: STRICT,
  ghost: { ...STRICT, save_history: false, form_recovery: false, video_memory: false, zoom_memory: false, recall: false },
};

export const withLevel = (settings: Settings, level: PrivacyLevel): Settings => ({ ...settings, ...PATCH[level] });

/** The level the settings match exactly, if any. */
export function levelOf(settings: Settings): PrivacyLevel | null {
  const matches = (level: PrivacyLevel) => Object.entries(PATCH[level]).every(([k, v]) => settings[k as keyof Settings] === v);
  return LEVELS.find((l) => matches(l.id))?.id ?? null;
}
