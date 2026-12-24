// The drop basket beside the page: collect links, pictures and text, then drag
// them — one or all at once — into another tab.

import { tx } from '../lib/lang';
import { useState, type DragEvent } from 'react';
import { useUI } from '../store';
import { fromDrop, onDrag, type BasketItem } from '../lib/basket';
import { Button, Drawer, Empty } from './ui';
import { FolderIcon } from './icons';

const KIND: Record<BasketItem['kind'], string> = { get link() {
    return tx('Bağlantı');
  }, get image() {
    return tx('Resim');
  }, get text() {
    return tx('Metin');
  } };

export default function BasketDrawer() {
  const items = useUI((s) => s.basket);
  const [over, setOver] = useState(false);
  const store = useUI.getState();
  const hint = tx('Görsel, bağlantı veya metni buraya sürükleyin ya da sağ tıklayıp “Sepete ekle” deyin. Sepet yalnız bellektedir.');

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    store.addToBasket(fromDrop(e.dataTransfer));
  };

  return (
    <Drawer title={tx('Sepet')} onClose={() => store.setPanel(null)}>
      <div
        data-testid="basket"
        className={`flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3 ${over ? 'bg-accent/10' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        {items.length === 0 ? (
          <Empty icon={<FolderIcon width={24} height={24} />} title={tx('Sepet boş')}>
            {hint}
          </Empty>
        ) : (
          <p className="text-xs text-ink-dim">{hint}</p>
        )}
        <ul className="mt-3 space-y-2">
          {items.map((i) => (
            <li
              key={i.id}
              draggable
              onDragStart={(e) => onDrag(e.dataTransfer, [i])}
              className="cursor-grab rounded-md border border-line p-2"
              data-testid="basket-item"
            >
              <p className="telemetry text-ink-dim">{KIND[i.kind]}</p>
              <p className="line-clamp-3 break-all text-[13px]">{i.value}</p>
              <div className="mt-1 flex gap-1">
                <Button variant="quiet" onClick={() => void store.copyText(i.value, tx('Düz metin olarak kopyalandı.'))}>
                  {tx('Kopyala')}
                </Button>
                <Button variant="quiet" onClick={() => useUI.setState((s) => ({ basket: s.basket.filter((x) => x.id !== i.id) }))}>
                  {tx('Çıkar')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {items.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <span
              draggable
              onDragStart={(e) => onDrag(e.dataTransfer, items)}
              className="cursor-grab rounded-md border border-line-strong px-3 py-1.5 text-[13px] font-medium"
            >
              {tx('Tümünü sürükle')}
            </span>
            <Button variant="quiet" onClick={() => void store.copyText(items.map((i) => i.value).join('\n'), tx('Hepsi kopyalandı.'))}>
              {tx('Tümünü kopyala')}
            </Button>
            <Button variant="quiet" onClick={() => useUI.setState({ basket: [] })}>
              {tx('Sepeti boşalt')}
            </Button>
          </div>
        )}
      </div>
    </Drawer>
  );
}
