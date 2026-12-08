// How a board changes, and which of its web cards can show their page. Pure.

import type { Board, BoardCard, CardKind } from '../../lib/types';

/** Where the plane is seen from. */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const ZOOMS = [0.5, 0.75, 1, 1.25] as const;
/** Height of a card's title bar; the page of a web card sits under it. */
export const BAR = 34;
/** Room under the title bar for the address of a web card. */
export const ADDRESS = 36;
export const MAX_LIVE = 4;

/** For whatever carries a live page: the reduced-motion rule gives every element a tiny
 *  transition, and a box measured right after a move would still be at the old place. */
export const STILL = { transitionProperty: 'none' } as const;

export const newId = () => crypto.randomUUID().replace(/-/g, '');

const SIZE: Record<CardKind, [number, number]> = { web: [480, 360], note: [260, 180], quote: [320, 200], table: [420, 220] };

export function newCard(kind: CardKind, x: number, y: number, over: Partial<BoardCard> = {}): BoardCard {
  const [w, h] = SIZE[kind];
  const rows = kind === 'table' ? [['', '', ''], ['', '', ''], ['', '', '']] : [];
  return { id: newId(), kind, x: Math.round(x), y: Math.round(y), w, h, title: '', text: '', url: '', rows, ...over };
}

export const newBoard = (name: string): Board => ({ id: newId(), name, cards: [], links: [], updated_ms: 0 });

export const patchCard = (board: Board, id: string, patch: Partial<BoardCard>): Board => ({
  ...board,
  cards: board.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
});

export const removeCard = (board: Board, id: string): Board => ({
  ...board,
  cards: board.cards.filter((c) => c.id !== id),
  links: board.links.filter(([a, b]) => a !== id && b !== id),
});

/** The card drawn over the others is the last one. */
export function toFront(board: Board, id: string): Board {
  const card = board.cards.find((c) => c.id === id);
  if (!card || board.cards[board.cards.length - 1] === card) return board;
  return { ...board, cards: [...board.cards.filter((c) => c !== card), card] };
}

/** Join two cards, or take the line away when they are already joined. */
export function toggleLink(board: Board, a: string, b: string): Board {
  if (a === b) return board;
  const links = board.links.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)));
  return { ...board, links: links.length < board.links.length ? links : [...links, [a, b]] };
}

/** Where a new card goes: the first free place on screen, else the middle, stepped. */
export function freeSpot(board: Board, view: View, width: number, height: number, kind: CardKind): [number, number] {
  const [w, h] = SIZE[kind];
  const left = -view.x / view.zoom;
  const top = -view.y / view.zoom;
  for (let y = top + 24; y + h <= top + height / view.zoom; y += 40) {
    for (let x = left + 24; x + w <= left + width / view.zoom; x += 40) {
      if (!board.cards.some((c) => x < c.x + c.w + 16 && c.x < x + w + 16 && y < c.y + c.h + 16 && c.y < y + h + 16)) return [x, y];
    }
  }
  const step = (board.cards.length % 8) * 28;
  return [left + width / view.zoom / 2 - w / 2 + step, top + height / view.zoom / 2 - h / 2 + step];
}

const overlaps = (a: BoardCard, b: BoardCard) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Web cards whose page may be drawn. A native page lies over everything, so it is
 * shown only at 100 %, wholly on screen and with no card on top of it.
 */
export function liveCards(cards: BoardCard[], view: View, width: number, height: number): Set<string> {
  if (view.zoom !== 1) return new Set();
  const fits = cards.filter((card, i) => {
    if (card.kind !== 'web' || !card.url) return false;
    const left = card.x + view.x;
    const top = card.y + view.y;
    const inside = left >= 0 && top >= 0 && left + card.w <= width && top + card.h <= height;
    return inside && !cards.slice(i + 1).some((above) => overlaps(card, above));
  });
  return new Set(fits.slice(-MAX_LIVE).map((c) => c.id));
}

/** A web address, with the scheme filled in; '' when it is not one. */
export function webAddress(text: string): string {
  const raw = text.trim();
  if (!raw || /\s/.test(raw)) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return (url.protocol === 'http:' || url.protocol === 'https:') && (url.hostname.includes('.') || url.hostname === 'localhost') ? url.href : '';
  } catch {
    return '';
  }
}
