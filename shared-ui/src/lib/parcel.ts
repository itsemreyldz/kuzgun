// Recognising a parcel tracking number in copied text. A bare run of digits could
// be a phone, an identity or an account number, so digits alone are only taken
// when the text itself speaks of a parcel.

export interface Carrier {
  name: string;
  /** The carrier's own tracking page. */
  url: (number: string) => string;
}

const fixed = (url: string) => () => url;
const withNumber = (base: string) => (n: string) => base + encodeURIComponent(n);

const PTT: Carrier = { name: 'PTT Kargo', url: fixed('https://www.ptt.gov.tr/') };
const UPS: Carrier = { name: 'UPS', url: withNumber('https://www.ups.com/track?tracknum=') };
const DHL: Carrier = { name: 'DHL', url: withNumber('https://www.dhl.com/tr-tr/home/tracking.html?tracking-id=') };
const FEDEX: Carrier = { name: 'FedEx', url: withNumber('https://www.fedex.com/fedextrack/?trknbr=') };
const YURTICI: Carrier = { name: 'Yurtiçi Kargo', url: fixed('https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula') };
const ARAS: Carrier = { name: 'Aras Kargo', url: fixed('https://kargotakip.araskargo.com.tr/') };
const MNG: Carrier = { name: 'DHL eCommerce (MNG)', url: fixed('https://www.dhlecommerce.com.tr/gonderitakip') };
const SURAT: Carrier = { name: 'Sürat Kargo', url: fixed('https://www.suratkargo.com.tr/KargoTakip/') };

const NAMED: [RegExp, Carrier][] = [
  [/yurti[cç]i/, YURTICI],
  [/\baras\b/, ARAS],
  [/\bmng\b|dhl ?e-?commerce/, MNG],
  [/s[uü]rat/, SURAT],
  [/\bptt\b/, PTT],
  [/\bdhl\b(?! ?e-?commerce)/, DHL],
  [/\bfedex\b/, FEDEX],
  [/\bups\b/, UPS],
];

export interface Parcel {
  number: string;
  carriers: Carrier[];
}

export function findParcel(text: string): Parcel | null {
  if (!text || text.length > 500) return null;
  const ups = /\b1Z[0-9A-Z]{16}\b/i.exec(text);
  if (ups) return { number: ups[0].toUpperCase(), carriers: [UPS] };
  // The postal union's format: two letters, nine digits, country code.
  const post = /\b[A-Z]{2}\d{9}[A-Z]{2}\b/.exec(text);
  if (post) return { number: post[0], carriers: [PTT] };

  const lower = text.toLocaleLowerCase('tr');
  const named = NAMED.filter(([name]) => name.test(lower)).map(([, carrier]) => carrier);
  if (!named.length && !/kargo|g[oö]nderi|takip (no|numara|kod)|tracking/.test(lower)) return null;
  const number = /(?<![\d+])\d{10,18}(?!\d)/.exec(text);
  if (!number) return null;
  return { number: number[0], carriers: named.length ? named : [YURTICI, ARAS, MNG, SURAT, PTT] };
}
