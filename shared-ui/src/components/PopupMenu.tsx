// A menu that floats in the popup window. The functions stay here; the popup is given
// plain data (labels, ids, icon markup) and says which id was chosen.

import { useRef } from 'react';
import { usePopupSession } from '../lib/usePopupSession';
import type { MenuNode, MenuPayload } from '../lib/popupTypes';
import { byPointer } from '../lib/hand';
import type { MenuItem, MenuProps } from './Menu';

type Markup = (icon: NonNullable<MenuItem['icon']>) => string;

/** The lines as plain data; `runs` remembers what each id does. Ids are paths: `2`, `2.0`. */
function describe(items: MenuItem[], parent: string, runs: Map<string, () => void>, markup: Markup): MenuNode[] {
  return items.map((it, i) => {
    const id = parent ? `${parent}.${i}` : String(i);
    if (it.run && !it.disabled) runs.set(id, it.run);
    return {
      id,
      label: it.label,
      ...(it.icon ? { icon: markup(it.icon) } : {}),
      ...(it.hint ? { hint: it.hint } : {}),
      ...(it.checked !== undefined ? { checked: it.checked } : {}),
      ...(it.disabled ? { disabled: true } : {}),
      ...(it.separated ? { separated: true } : {}),
      ...(it.items ? { items: describe(it.items, id, runs, markup) } : {}),
    };
  });
}

export function PopupMenu({ label, at, items, slider, onClose }: MenuProps) {
  // What each id does, kept across renders: the choice may come back after the parent drew again.
  const runs = useRef(new Map<string, () => void>()).current;
  usePopupSession({
    kind: 'menu',
    // A y of `at.y - 4` with a height of 4: the window's top edge lands on the point asked for.
    anchor: { x: at.x, y: at.y - 4, w: 1, h: 4 },
    payload: async (): Promise<MenuPayload> => {
      const quiet = byPointer();
      // Only needed once a menu opens: kept out of the main bundle.
      const { renderToStaticMarkup } = await import('react-dom/server');
      return {
        label,
        ...(quiet ? { quiet } : {}),
        items: describe(items, '', runs, (icon) => renderToStaticMarkup(icon)),
        ...(slider ? { slider: { label: slider.label, value: slider.value, max: slider.max, step: slider.step } } : {}),
      };
    },
    onAction: (a) => {
      if (a.do === 'slider') {
        slider?.onChange(a.value);
        return false;
      }
      if (a.do !== 'menu') return false;
      runs.get(a.id)?.();
      return true;
    },
    onEnd: onClose,
  });
  return null;
}
