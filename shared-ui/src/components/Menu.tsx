import type { ReactNode } from 'react';
import { popup } from '../lib/popup';
import { MenuInPage } from './MenuInPage';
import { PopupMenu } from './PopupMenu';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
  /** Draw a separator above this item. */
  separated?: boolean;
  /** A second level, shown in place of this one. */
  items?: MenuItem[];
  run?: () => void;
}

/** A level control above the lines (a tab's volume). */
export interface MenuSliderSpec {
  label: string;
  value: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}

export interface MenuProps {
  label: string;
  at: { x: number; y: number };
  items: MenuItem[];
  slider?: MenuSliderSpec;
  onClose: () => void;
}

/**
 * A menu at a window point. In the desktop shell it floats in a window of its own, so the
 * pages under it stay on screen; elsewhere it is drawn inside the window.
 */
export function Menu(props: MenuProps) {
  return popup.available() ? <PopupMenu {...props} /> : <MenuInPage {...props} />;
}
