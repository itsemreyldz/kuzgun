// The terms check when no model server is running: look for the sentences a reader
// should not miss. Word lists only, so it points at text and does not interpret it.

import { mark, tx } from './lang';

const TOPICS: [string, RegExp][] = [
  [
    mark('Veri paylaşımı'),
    /üçüncü (taraf|kişi)|iş ortak|paylaş(ıl|abil|ır)|aktar(ıl|abil)|third[- ]part|shar(e|es|ed|ing) (your|personal)|an dritte|drittanbieter|weitergegeben|третьим лицам|третьими лицами|con terceros|a terceros|compartimos|à des tiers|nos partenaires/iu,
  ],
  [
    mark('Otomatik yenileme ve iptal'),
    /otomatik( olarak)? yenilen|kendiliğinden yenilen|iptal ed|cayma hakkı|auto(matically)?[- ]?renew|renews? automatically|cancel(l?ation|led)? |automatisch verlänger|verlängert sich|kündig|автоматически продл|автопродлен|отмен(а|ить) подписк|renovación automática|se renueva|cancelación|renouvel|reconduction|résili/iu,
  ],
  [
    mark('Ek veya gizli ücret'),
    /ek ücret|gizli ücret|işlem ücreti|hizmet bedeli|cezai şart|komisyon|(additional|extra|processing|service|hidden) (fees?|charges?|costs?)|penalty|zusätzliche (kosten|gebühren)|bearbeitungsgebühr|дополнительн\p{L}* (плат|комисси)|комисси|cargos? adicional|comisión|frais (supplémentaires|de service|de dossier|cachés)|pénalité/iu,
  ],
];

const MAX_SENTENCE = 240;

/** One line per topic: the first sentence that mentions it, or that none does. */
export function scanTerms(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const lines = TOPICS.map(([topic, words]) => {
    // `İ` does not fold to `i` in a case-insensitive match.
    const found = sentences.find((s) => words.test(s.replace(/İ/g, 'i')));
    if (!found) return `${tx(topic)}: ${tx('Metinde bulunamadı')}`;
    const quoted = found.length > MAX_SENTENCE ? `${found.slice(0, MAX_SENTENCE)}…` : found;
    return `${tx(topic)}: “${quoted}”`;
  });
  return [tx('Model sunucusu bulunamadı; bunun yerine sayfada anahtar sözcük taraması yapıldı. Metni kendiniz de okuyun.'), ...lines].join('\n\n');
}
