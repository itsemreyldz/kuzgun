/** Mirrors `core_vault::addons`. */
export interface Source {
  url: string;
  title: string;
  authors: string[];
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
  published: string;
  accessed: string;
  site: string;
  journal: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
  doi: string;
}

export interface Flashcard {
  front: string;
  back: string;
  url: string;
}

export interface Tracked {
  url: string;
  name: string;
  currency: string;
  /** Oldest first, one a day. */
  seen: { day: number; price: number; claimed: number }[];
}

export type Verdict =
  | { kind: 'learning'; days: number }
  | { kind: 'no_claim' }
  | { kind: 'inflated'; highest: number; days: number }
  | { kind: 'not_lowest'; lowest: number }
  | { kind: 'real' };

export interface PriceLook {
  verdict: Verdict;
  tracked: Tracked;
}

export interface Addons {
  on: string[];
  sources: Source[];
  cards: Flashcard[];
  prices: Tracked[];
  blocked: string[];
  read: string[];
}
