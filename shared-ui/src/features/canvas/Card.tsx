// One card of a board: its title bar (move, join, delete), its body and its corner.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mark, tx } from '../../lib/lang';
import { panes } from '../../lib/panes';
import { cardPaneId } from '../../lib/dock';
import type { BoardCard } from '../../lib/types';
import { useUI } from '../../store';
import { Button, IconButton, inputClass } from '../../components/ui';
import { CloseIcon, PlusIcon } from '../../components/icons';
import { ADDRESS, BAR, STILL, webAddress } from './model';
import { arrows, drag } from './drag';

/** The box the shell draws a web card's page in. It reports on every render: a card
 *  that is moved or panned changes place without changing size. */
function LivePage({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    panes.setRect(id, r.width >= 1 && r.height >= 1 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null);
  });
  useEffect(() => () => panes.setRect(id, null), [id]);
  return <div ref={box} data-testid="canvas-live" data-pane-id={id} className="h-full w-full" />;
}

type Change = (patch: Partial<BoardCard>) => void;

function WebBody({ card, live, zoomed, change }: { card: BoardCard; live: boolean; zoomed: boolean; change: Change }) {
  const [address, setAddress] = useState(card.url);
  useEffect(() => setAddress(card.url), [card.url]);
  return (
    <div className="flex h-full flex-col">
      <form
        className="flex shrink-0 items-center gap-1 px-1"
        style={{ height: ADDRESS }}
        onSubmit={(e) => {
          e.preventDefault();
          const url = webAddress(address);
          if (url) change({ url });
          else useUI.setState({ toast: tx('Bu bir web adresi değil.') });
        }}
      >
        <input value={address} onChange={(e) => setAddress(e.target.value)} aria-label={tx('Kartın adresi')} placeholder="ornek.com" className={`${inputClass} !min-h-7 !text-xs`} />
        {card.url && (
          <Button className="!min-h-7 shrink-0" onClick={() => useUI.getState().newTab({ url: card.url })}>
            {tx('Sekmede aç')}
          </Button>
        )}
      </form>
      {/* The strip left below keeps the resize corner out from under the native page. */}
      <div className="mb-3.5 min-h-0 flex-1">
        {live ? (
          <LivePage id={cardPaneId(card.id)} />
        ) : (
          <p className="flex h-full items-center justify-center px-4 text-center text-xs text-ink-dim">
            {!card.url
              ? tx('Bir adres yazıp Enter’a basın.')
              : zoomed
                ? tx('Canlı sayfa %100 yakınlıkta görünür.')
                : tx('Canlı sayfa, kart tamamen ekrandayken ve üstü açıkken görünür.')}
          </p>
        )}
      </div>
    </div>
  );
}

function TableBody({ card, change }: { card: BoardCard; change: Change }) {
  const width = card.rows[0]?.length ?? 0;
  const cell = (row: number, column: number, value: string) =>
    change({ rows: card.rows.map((r, i) => (i === row ? r.map((c, j) => (j === column ? value : c)) : r)) });
  return (
    <div className="h-full overflow-auto p-1">
      <table className="w-full border-collapse text-xs">
        <tbody>
          {card.rows.map((row, i) => (
            <tr key={i}>
              {row.map((value, j) => (
                <td key={j} className="border border-line p-0">
                  <input
                    value={value}
                    onChange={(e) => cell(i, j, e.target.value)}
                    aria-label={tx('{0}. satır, {1}. sütun', i + 1, j + 1)}
                    className={`w-full min-w-16 bg-transparent px-1.5 py-1 focus:bg-obsidian ${i === 0 ? 'font-semibold' : ''}`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex gap-1">
        <Button className="!min-h-7" disabled={card.rows.length >= 50} onClick={() => change({ rows: [...card.rows, Array(Math.max(width, 1)).fill('')] })}>
          <PlusIcon width={12} height={12} /> {tx('Satır')}
        </Button>
        <Button className="!min-h-7" disabled={width >= 12} onClick={() => change({ rows: card.rows.map((r) => [...r, '']) })}>
          <PlusIcon width={12} height={12} /> {tx('Sütun')}
        </Button>
      </div>
    </div>
  );
}

function TextBody({ card, change }: { card: BoardCard; change: Change }) {
  const quote = card.kind === 'quote';
  return (
    <div className="flex h-full flex-col gap-1 p-1.5">
      <textarea
        value={card.text}
        onChange={(e) => change({ text: e.target.value })}
        aria-label={quote ? tx('Alıntı metni') : tx('Not metni')}
        placeholder={quote ? tx('Sayfadan veya PDF’ten kopyaladığınız metni yapıştırın.') : tx('Not yazın')}
        className={`min-h-0 w-full flex-1 resize-none bg-transparent px-1 text-[13px] ${quote ? 'border-l-2 border-accent pl-2 italic' : ''}`}
      />
      {quote && (
        <div className="flex items-center gap-1">
          <input value={card.url} onChange={(e) => change({ url: e.target.value })} aria-label={tx('Alıntının kaynağı')} placeholder={tx('Kaynak adresi')} className={`${inputClass} !min-h-7 !text-xs`} />
          {webAddress(card.url) && (
            <Button className="!min-h-7 shrink-0" onClick={() => useUI.getState().newTab({ url: webAddress(card.url) })}>
              {tx('Aç')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const KIND = { web: mark('WEB'), note: mark('NOT'), quote: mark('ALINTI'), table: mark('TABLO') };

export default function Card({
  card,
  layer,
  live,
  zoom,
  joining,
  change,
  remove,
  front,
  join,
}: {
  card: BoardCard;
  /** Higher lies on top; the elements themselves never move, or clicks would be lost. */
  layer: number;
  live: boolean;
  zoom: number;
  /** This card is the first end of a line being drawn. */
  joining: boolean;
  change: Change;
  remove: () => void;
  front: () => void;
  join: () => void;
}) {
  const name = card.title || tx(KIND[card.kind]);
  const move = (x: number, y: number) => (dx: number, dy: number) => change({ x: Math.round(x + dx / zoom), y: Math.round(y + dy / zoom) });
  const size = (w: number, h: number) => (dx: number, dy: number) =>
    change({ w: Math.round(Math.min(1200, Math.max(160, w + dx / zoom))), h: Math.round(Math.min(900, Math.max(100, h + dy / zoom))) });
  return (
    <section
      aria-label={name}
      data-card={card.kind}
      onPointerDown={(e) => {
        e.stopPropagation();
        front();
      }}
      className={`absolute flex flex-col overflow-hidden rounded-lg border bg-surface ${joining ? 'border-accent' : 'border-line-strong'}`}
      style={{ ...STILL, left: card.x, top: card.y, width: card.w, height: card.h, zIndex: layer + 1 }}
    >
      <header
        tabIndex={0}
        aria-label={tx('{0}: ok tuşlarıyla taşıyın', name)}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('input, button')) return;
          front();
          drag(e, move(card.x, card.y));
        }}
        onKeyDown={(e) => arrows(e, move(card.x, card.y))}
        className="flex shrink-0 cursor-move touch-none items-center gap-1 border-b border-line bg-raised px-1.5"
        style={{ height: BAR }}
      >
        <span className="telemetry shrink-0 text-ink-faint">{tx(KIND[card.kind])}</span>
        <input value={card.title} onChange={(e) => change({ title: e.target.value })} aria-label={tx('Kart başlığı')} placeholder={tx('Başlık')} className="min-w-0 flex-1 bg-transparent px-1 text-xs font-medium" />
        <Button className="!min-h-6 !px-1.5 !text-[11px]" aria-pressed={joining} onClick={join}>
          {tx('Bağla')}
        </Button>
        <IconButton label={tx('Kartı sil')} onClick={remove}>
          <CloseIcon width={13} height={13} />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1">
        {card.kind === 'web' ? <WebBody card={card} live={live} zoomed={zoom !== 1} change={change} /> : card.kind === 'table' ? <TableBody card={card} change={change} /> : <TextBody card={card} change={change} />}
      </div>
      <button
        type="button"
        aria-label={tx('{0}: ok tuşlarıyla boyutlandırın', name)}
        onPointerDown={(e) => drag(e, size(card.w, card.h))}
        onKeyDown={(e) => arrows(e, size(card.w, card.h))}
        className="absolute right-0 bottom-0 h-3.5 w-3.5 cursor-se-resize touch-none border-r-2 border-b-2 border-ink-faint"
      />
    </section>
  );
}
