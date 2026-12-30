import { mark } from './lang';
import type { AtmosphereChoice, AtmosphereId } from './types';

export type AtmosphereDial = 'density' | 'speed' | 'wind' | 'pile' | 'melt' | 'grain' | 'touch' | 'play';

/** What can move behind a new tab, and which dials mean something for it. The effects themselves are loaded when shown. */
export const ATMOSPHERES: readonly { id: AtmosphereId; name: string; dials: readonly AtmosphereDial[] }[] = [
  { id: 'snow', name: mark('Kar'), dials: ['density', 'speed', 'wind', 'pile', 'melt', 'grain', 'touch', 'play'] },
  { id: 'rain', name: mark('Yağmur'), dials: ['density', 'speed', 'wind', 'touch', 'play'] },
  { id: 'autumn', name: mark('Sonbahar'), dials: ['density', 'speed', 'wind', 'touch', 'play'] },
  { id: 'sakura', name: mark('Sakura'), dials: ['density', 'speed', 'wind', 'touch', 'play'] },
  { id: 'fireflies', name: mark('Ateş böcekleri'), dials: ['density', 'speed', 'touch'] },
  { id: 'aurora', name: mark('Aurora'), dials: ['density', 'speed'] },
  { id: 'ocean', name: mark('Okyanus'), dials: ['density', 'speed', 'touch', 'play'] },
  { id: 'cove', name: mark('Akşam Koyu'), dials: ['density', 'speed', 'touch', 'play'] },
  { id: 'fog', name: mark('Sis'), dials: ['density', 'speed', 'wind', 'touch'] },
  { id: 'stars', name: mark('Yıldızlar'), dials: ['density', 'speed', 'touch', 'play'] },
  { id: 'daylight', name: mark('Gün ışığı'), dials: ['density'] },
];

export const NO_ATMOSPHERE: AtmosphereChoice = { id: '', density: 50, speed: 50, wind: 10, touch: true, play: false, pile: 50, melt: 35, grain: 50, quality: 'auto' };

type Look = Pick<AtmosphereChoice, 'density' | 'speed' | 'wind' | 'pile' | 'melt' | 'grain'>;

/** Three snows, set on the same dials the user has. */
export const SNOWS: readonly { id: string; name: string; dials: Look }[] = [
  { id: 'fine', name: mark('İnce kar'), dials: { density: 40, speed: 35, wind: 8, pile: 35, melt: 40, grain: 20 } },
  { id: 'thick', name: mark('Lapa lapa'), dials: { density: 75, speed: 40, wind: 4, pile: 80, melt: 15, grain: 90 } },
  { id: 'storm', name: mark('Tipi'), dials: { density: 100, speed: 95, wind: 80, pile: 65, melt: 20, grain: 45 } },
];
/** One touch for a scene that hardly moves. */
export const CALM_DIALS: Partial<Look> = { density: 20, speed: 20, wind: 0 };
