import { tx } from '../lib/lang';
import { useEffect, useState } from 'react';
import { isLive, useUI } from '../store';
import { bridge, windowControls } from '../lib/bridge';
import type { Watcher } from '../lib/types';
import { usePaneSuspend } from '../lib/panes';
import { IconButton } from './ui';
import { CloseIcon, MinimizeIcon, MuteIcon, PinIcon, RestoreIcon, VolumeIcon } from './icons';

/**
 * The whole interface of the small corner window: what is playing (or watched),
 * and the way back. Pages keep running behind it.
 */
export function MiniBar() {
  const tab = useUI((s) => s.tabs.find((t) => t.playing && isLive(t)) ?? s.tabs.find((t) => t.id === s.activeTabId));
  const [watched, setWatched] = useState<Watcher>();
  useEffect(() => {
    // Read once when the strip appears; the checks themselves run on their own schedule.
    void bridge.watchersList()?.then((list) => setWatched(list?.find((w) => w.value)), () => {});
  }, []);
  const onTop = useUI((s) => s.miniOnTop);
  // What the button did last; the page itself reports only "making sound".
  const [paused, setPaused] = useState(false);
  usePaneSuspend(true, 'mini');
  const ui = () => useUI.getState();
  const live = !!tab && isLive(tab);

  return (
    <div role="toolbar" aria-label={tx('Mini mod')} data-tauri-drag-region className="fixed inset-0 z-[60] flex items-center gap-1 border border-line-strong bg-surface px-2">
      {live && (
        <>
          <button
            type="button"
            onClick={() => {
              const play = paused || !tab.playing;
              setPaused(!play);
              void ui().mediaToggle(tab.id, play);
            }}
            className="h-8 shrink-0 cursor-pointer rounded-md border border-line px-2 text-xs hover:bg-white/[0.08]"
          >
            {paused || !tab.playing ? tx('Oynat') : tx('Duraklat')}
          </button>
          <IconButton label={tab.muted ? tx('Sesi aç') : tx('Sessize al')} onClick={() => ui().toggleMute(tab.id)}>
            {tab.muted ? <MuteIcon width={15} height={15} /> : <VolumeIcon width={15} height={15} />}
          </IconButton>
        </>
      )}
      <div data-tauri-drag-region className="min-w-0 flex-1 px-1">
        <p data-tauri-drag-region className="truncate text-xs">
          {tab?.title ?? tx('KUZGUN')}
        </p>
        {watched && (
          <p data-tauri-drag-region className="truncate font-mono text-[10px] text-ink-faint">
            {watched.label}: {watched.value}
          </p>
        )}
      </div>
      <IconButton label={onTop ? tx('Her zaman üstte: açık') : tx('Her zaman üstte: kapalı')} pressed={onTop} onClick={() => ui().setMiniOnTop(!onTop)}>
        <PinIcon width={15} height={15} />
      </IconButton>
      <IconButton label={tx('Tam pencereye dön')} onClick={() => ui().setMini(false)}>
        <RestoreIcon width={15} height={15} />
      </IconButton>
      <IconButton label={tx('Küçült')} onClick={() => void windowControls.minimize()}>
        <MinimizeIcon width={15} height={15} />
      </IconButton>
      <IconButton label={tx('Kapat')} onClick={() => void windowControls.close()}>
        <CloseIcon width={15} height={15} />
      </IconButton>
    </div>
  );
}
