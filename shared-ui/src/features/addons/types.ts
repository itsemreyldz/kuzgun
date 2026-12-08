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

export interface Addons {
  on: string[];
  sources: Source[];
  cards: Flashcard[];
}
