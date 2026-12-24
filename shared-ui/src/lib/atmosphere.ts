import { mark } from './lang';
import type { AtmosphereChoice, AtmosphereId } from './types';

export type AtmosphereDial = 'density' | 'speed' | 'wind' | 'touch' | 'play';

/** What can move behind a new tab, and which dials mean something for it. The effects themselves are loaded when shown. */
export const ATMOSPHERES: readonly { id: AtmosphereId; name: string; dials: readonly AtmosphereDial[] }[] = [
  { id: 'snow', name: mark('Kar'), dials: ['density', 'speed', 'wind', 'touch', 'play'] },
  { id: 'rain', name: mark('Yağmur'), dials: ['density', 'speed', 'wind', 'touch'] },
  { id: 'autumn', name: mark('Sonbahar'), dials: ['density', 'speed', 'wind', 'touch'] },
  { id: 'sakura', name: mark('Sakura'), dials: ['density', 'speed', 'wind', 'touch'] },
  { id: 'fireflies', name: mark('Ateş böcekleri'), dials: ['density', 'speed', 'touch'] },
  { id: 'aurora', name: mark('Aurora'), dials: ['density', 'speed'] },
  { id: 'ocean', name: mark('Okyanus'), dials: ['density', 'speed', 'touch'] },
  { id: 'fog', name: mark('Sis'), dials: ['density', 'speed', 'wind', 'touch'] },
  { id: 'stars', name: mark('Yıldızlar'), dials: ['density', 'speed', 'touch'] },
  { id: 'daylight', name: mark('Gün ışığı'), dials: ['density'] },
];

export const NO_ATMOSPHERE: AtmosphereChoice = { id: '', density: 50, speed: 50, wind: 10, touch: true, play: false };
