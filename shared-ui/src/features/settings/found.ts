// The settings as rows of the command palette. Loaded when the palette opens, with the settings page they lead to.

import { mark, tx } from '../../lib/lang';
import type { PaletteItem } from '../../components/CommandPalette';
import { useUI } from '../../store';
import { rowId, sectionsFor } from './SettingsPage';

export function settingItems(): PaletteItem[] {
  return sectionsFor(!!useUI.getState().info?.guest).flatMap((section) =>
    section.groups.flatMap((group) =>
      group.rows.map((row) => ({
        id: `set:${rowId(row)}`,
        group: mark('Ayarlar'),
        title: tx(row.label),
        detail: tx(section.title),
        words: [row.hint, group.title].flatMap((w) => (w ? [tx(w)] : [])).join(', '),
        run: () => useUI.getState().openSettings(section.id, rowId(row)),
      })),
    ),
  );
}
