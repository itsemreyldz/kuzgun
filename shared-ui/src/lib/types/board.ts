// Project boards (core-vault boards.rs).

export type CardKind = 'web' | 'note' | 'quote' | 'table';

export interface BoardCard {
  id: string;
  kind: CardKind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  text: string;
  /** The page of a web card, or the source of a quotation. */
  url: string;
  rows: string[][];
}

export interface Board {
  id: string;
  name: string;
  cards: BoardCard[];
  /** Pairs of card ids. */
  links: [string, string][];
  updated_ms: number;
}
