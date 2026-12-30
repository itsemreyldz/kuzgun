import type { Lang } from './lang';
import type { Theme } from './types';

/** What may float above the pages. Mirrors `PopupKind` in `popup.rs`. */
export type PopupKind = 'menu' | 'workspaces' | 'overflow' | 'palette' | 'tabpreview' | 'qr' | 'shield';

/** A box in the main window's content, in CSS pixels. */
export interface PopupAnchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PopupContext {
  /** Which menu this is; 0 when there is none. */
  serial: number;
  kind: PopupKind | null;
  payload: unknown;
  lang: Lang;
  theme: Theme | null;
}

/** One line of a menu as the popup draws it: plain data, so it can cross to another window. */
export interface MenuNode {
  id: string;
  label: string;
  /** Static SVG markup of one of KUZGUN's own icons. */
  icon?: string;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
  separated?: boolean;
  items?: MenuNode[];
}

/** A level control above the lines of a menu (a tab's volume). */
export interface MenuSlider {
  label: string;
  value: number;
  max: number;
  step: number;
}

export interface MenuPayload {
  label: string;
  /** Opened with the pointer: no line is ringed until a key is pressed. */
  quiet?: boolean;
  items: MenuNode[];
  slider?: MenuSlider;
}

/** What a popup tells the main window. A closed set: the main window only acts on these. */
export type PopupAction = { do: 'menu'; id: string } | { do: 'slider'; value: number } | { do: 'palette'; id: string };
