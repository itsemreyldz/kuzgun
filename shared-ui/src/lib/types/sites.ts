/** What a page may be given for a while. */
export type Want = 'camera' | 'microphone' | 'location' | 'clipboard';

/** A permission the user gave one site in one account. */
export interface Grant {
  id: number;
  origin: string;
  what: Want;
  /** Unix milliseconds; null until the vault locks. */
  until: number | null;
  /** When a page last made use of it. */
  used: number | null;
  /** The account, as `scopeOf` names it. */
  scope: string;
}

export interface GrantNews {
  grants: Grant[];
  /** Tabs whose page was closed together with a permission. */
  closed: string[];
}

export interface SiteKept {
  cookies: number;
  bytes: number;
}
