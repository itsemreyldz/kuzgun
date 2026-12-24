// "An update is ready". A strip under the toolbar: pages are native windows drawn above the interface, so a floating
// box would be hidden. It never comes into a game, a recording or a focus session; the mark in the toolbar stays.
import { Button } from '../../components/ui';
import { language, tx } from '../../lib/lang';
import { activeTab, useUI } from '../../store';
import { useFocus } from '../addons/focusSession';
import { useRecording } from '../studio/capture';
import { Forward } from './Install';
import { fixesSecurity, spoken, summary } from './notes';
import { headline, waiting } from './say';

const REMIND_AFTER_MS = 24 * 60 * 60_000;

export function UpdateCard() {
  const update = useUI((s) => s.updater);
  const hiddenUntil = useUI((s) => s.updateHiddenUntil);
  const playing = useUI((s) => s.pulse.active);
  const recording = useRecording((s) => s.since !== null);
  const focusing = useFocus((s) => s.phase === 'work');
  // The settings hold the page that says the same, and the menu the mark that leads there.
  const there = useUI((s) => activeTab(s)?.view === 'settings');
  if (there || !waiting(update) || update.stage === 'failed' || playing || recording || focusing || Date.now() < hiddenUntil) return null;
  const { title } = headline(update);
  const points = summary(spoken(update.notes, language()), 2);
  return (
    <div className="flex shrink-0 justify-end border-b border-line bg-ground px-3 py-2">
      <section aria-label={title} data-testid="update-card" className="flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line-strong bg-surface py-2 pr-2 pl-4">
        <div className="min-w-0 max-w-md">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <p className="truncate text-xs text-ink-dim">{fixesSecurity(update.notes) ? tx('Güvenlik düzeltmesi içerir.') : points.join(' · ')}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="quiet" onClick={() => useUI.setState({ updateHiddenUntil: Date.now() + REMIND_AFTER_MS })}>
            {tx('Daha sonra')}
          </Button>
          <Button variant="quiet" onClick={() => useUI.getState().openSettings('updates')}>
            {tx('Ayrıntılar')}
          </Button>
          <Forward />
        </div>
      </section>
    </div>
  );
}
