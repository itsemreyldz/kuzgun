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

export type Asset = 'fx' | 'gold' | 'crypto' | 'stock';

export interface Holding {
  asset: Asset;
  symbol: string;
  amount: number;
  cost: number;
}

export interface Quote {
  asset: Asset;
  symbol: string;
  lira: number;
  change: number | null;
}

export interface MarketData {
  date: string;
  quotes: Quote[];
  worth: number;
  paid: number;
  worth_of_paid: number;
  failed: string[];
}

export interface LeakReport {
  checked: number;
  unchecked: number;
  found: { id: string; title: string; username: string; seen: number }[];
}

export interface Tunnel {
  id: string;
  name: string;
  address: string;
}

export interface Addons {
  look?: { id: string; colors: { accent: string; background: string; surface: string; raised: string } } | null;
  on: string[];
  sources: Source[];
  cards: Flashcard[];
  prices: Tracked[];
  blocked: string[];
  read: string[];
  holdings: Holding[];
  strip: boolean;
  tunnels: Tunnel[];
  space_tunnels: Record<string, string>;
}
