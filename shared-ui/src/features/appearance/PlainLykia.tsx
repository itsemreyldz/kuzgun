// One press to the plain arrangement, for whoever still has an older one. Nothing is changed before it.
import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { plainLykia } from '../../lib/layouts';
import { useUI } from '../../store';

/** Puts the plain arrangement on and offers the way back. */
export async function wearPlainLykia(): Promise<void> {
  const s = useUI.getState();
  const before = s.vault?.data.settings;
  if (!before || !(await s.saveSettings(plainLykia(before)))) return;
  s.showToast(tx('Sade Lykia düzenine geçildi.'), { label: tx('Geri al'), run: () => void useUI.getState().saveSettings(before) });
}

/** Whether the window is already arranged that way. */
export const isPlain = (settings: Parameters<typeof plainLykia>[0]): boolean => !settings.show_status_bar && settings.compact_bar && !settings.vertical_tabs && !settings.bookmarks_bar;

export function PlainLykia({ variant = 'quiet' }: { variant?: 'quiet' | 'primary' }) {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings || isPlain(settings)) return null;
  return (
    <Button variant={variant} onClick={() => void wearPlainLykia()}>
      {tx('Sade Lykia düzenini uygula')}
    </Button>
  );
}
