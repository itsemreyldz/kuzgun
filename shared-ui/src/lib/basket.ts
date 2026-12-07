// Things collected from pages, to be dropped somewhere else. Kept only in
// memory.

export interface BasketItem {
  id: number;
  kind: 'link' | 'image' | 'text';
  value: string;
}

export const MAX_ITEMS = 100;
const MAX_LENGTH = 20_000;

let next = 1;

export function item(value: string): BasketItem | null {
  const text = value.trim().slice(0, MAX_LENGTH);
  if (!text) return null;
  const address = /^(https?:\/\/\S+|data:image\/\S+)$/i.test(text);
  const image = address && (/^data:image\//i.test(text) || /\.(png|jpe?g|gif|webp|avif|svg)([?#]|$)/i.test(text));
  return { id: next++, kind: image ? 'image' : address ? 'link' : 'text', value: text };
}

/** What a drop carries: the addresses if it has any, otherwise the text. */
export function fromDrop(data: Pick<DataTransfer, 'getData'>): string[] {
  const uris = data
    .getData('text/uri-list')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'));
  return uris.length ? uris : [data.getData('text/plain')];
}

export function add(list: BasketItem[], values: string[]): BasketItem[] {
  const out = [...list];
  for (const value of values) {
    const made = item(value);
    if (made && !out.some((i) => i.value === made.value)) out.push(made);
  }
  return out.slice(-MAX_ITEMS);
}

/** Put items on a drag so another page receives them together. */
export function onDrag(data: DataTransfer, items: BasketItem[]): void {
  data.setData('text/plain', items.map((i) => i.value).join('\n'));
  const addresses = items.filter((i) => i.kind !== 'text').map((i) => i.value);
  if (addresses.length) data.setData('text/uri-list', addresses.join('\r\n'));
  data.effectAllowed = 'copy';
}
