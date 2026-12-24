// The built-in add-ons: what each is called, and its tool, loaded only when opened.

import { type ComponentType } from 'react';
import { part } from '../../lib/part';
import { mark } from '../../lib/lang';

export interface AddonInfo {
  id: string;
  name: string;
  about: string;
  view: ComponentType;
}

export const CATALOG: AddonInfo[] = [
  { id: 'prices', name: mark('Fiyat radarı'), about: mark('Gezdiğiniz ürünlerin fiyatını kaydeder, sahte indirimi söyler.'), view: part(() => import('./Prices')) },
  { id: 'market', name: mark('Piyasa ve portföy'), about: mark('Döviz, altın, kripto ve hisse; elinizdekilerin TL değeri.'), view: part(() => import('./Market')) },
  { id: 'focus', name: mark('Derin odak'), about: mark('Pomodoro, seçtiğiniz sitelere kilit ve ortam sesi.'), view: part(() => import('./Focus')) },
  { id: 'feeds', name: mark('Akış okuyucu'), about: mark('RSS ve Atom başlıkları; resim ve izleyici gelmez.'), view: part(() => import('./Feeds')) },
  { id: 'design', name: mark('Tasarımcı aracı'), about: mark('Sayfanın yazı tipleri, renkleri ve cetvel.'), view: part(() => import('./Design')) },
  { id: 'leaks', name: mark('Sızıntı denetimi'), about: mark('Kayıtlı parolalar bilinen sızıntılarda var mı?'), view: part(() => import('./Leaks')) },
  { id: 'cite', name: mark('Kaynakça üreteci'), about: mark('Sayfadan APA, MLA, IEEE ve BibTeX kaynağı.'), view: part(() => import('./Cite')) },
  { id: 'traps', name: mark('Tuzak avcısı'), about: mark('Hazır işaretli kutu, geri sayım, kendiliğinden yenilenen abonelik.'), view: part(() => import('./Traps')) },
  { id: 'tunnel', name: mark('Sekme tüneli'), about: mark('Sekmeyi veya çalışma alanını SOCKS5, HTTP vekili ya da Tor’dan geçirir.'), view: part(() => import('./Tunnel')) },
  { id: 'cards', name: mark('Bilgi kartları'), about: mark('Sayfadan soru kartı çıkarır, CSV olarak verir.'), view: part(() => import('./Cards')) },
];
