// The built-in add-ons: what each is called, and its tool, loaded only when opened.

import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { mark } from '../../lib/lang';

export interface AddonInfo {
  id: string;
  name: string;
  about: string;
  view: LazyExoticComponent<ComponentType>;
}

export const CATALOG: AddonInfo[] = [
  { id: 'prices', name: mark('Fiyat radarı'), about: mark('Gezdiğiniz ürünlerin fiyatını kaydeder, sahte indirimi söyler.'), view: lazy(() => import('./Prices')) },
  { id: 'market', name: mark('Piyasa ve portföy'), about: mark('Döviz, altın, kripto ve hisse; elinizdekilerin TL değeri.'), view: lazy(() => import('./Market')) },
  { id: 'focus', name: mark('Derin odak'), about: mark('Pomodoro, seçtiğiniz sitelere kilit ve ortam sesi.'), view: lazy(() => import('./Focus')) },
  { id: 'feeds', name: mark('Akış okuyucu'), about: mark('RSS ve Atom başlıkları; resim ve izleyici gelmez.'), view: lazy(() => import('./Feeds')) },
  { id: 'design', name: mark('Tasarımcı aracı'), about: mark('Sayfanın yazı tipleri, renkleri ve cetvel.'), view: lazy(() => import('./Design')) },
  { id: 'leaks', name: mark('Sızıntı denetimi'), about: mark('Kayıtlı parolalar bilinen sızıntılarda var mı?'), view: lazy(() => import('./Leaks')) },
  { id: 'cite', name: mark('Kaynakça üreteci'), about: mark('Sayfadan APA, MLA, IEEE ve BibTeX kaynağı.'), view: lazy(() => import('./Cite')) },
  { id: 'traps', name: mark('Tuzak avcısı'), about: mark('Hazır işaretli kutu, geri sayım, kendiliğinden yenilenen abonelik.'), view: lazy(() => import('./Traps')) },
  { id: 'tunnel', name: mark('Sekme tüneli'), about: mark('Sekmeyi veya çalışma alanını SOCKS5, HTTP vekili ya da Tor’dan geçirir.'), view: lazy(() => import('./Tunnel')) },
  { id: 'cards', name: mark('Bilgi kartları'), about: mark('Sayfadan soru kartı çıkarır, CSV olarak verir.'), view: lazy(() => import('./Cards')) },
];
