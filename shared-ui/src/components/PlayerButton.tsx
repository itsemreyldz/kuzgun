// The small player, one press away while the page in front shows a video.
import { useEffect, useState } from 'react';
import { clockOf } from '../lib/telemetry';
import { tx } from '../lib/lang';
import { activeTab, isLive, useUI } from '../store';
import { PipIcon } from './icons';
import { Menu } from './Menu';
import { IconButton } from './ui';

export function PlayerButton() {
  const id = useUI((s) => activeTab(s)?.id);
  const url = useUI((s) => activeTab(s)?.url);
  const awake = useUI((s) => { const t = activeTab(s); return !!t && isLive(t) && !t.suspended && !t.error; });
  const shown = useUI((s) => { const t = activeTab(s); return !!t?.url && s.films[t.id] === t.url; });
  const choice = useUI((s) => (s.filmChoice && s.filmChoice.id === s.activeTabId && s.filmChoice.url === activeTab(s)?.url ? s.filmChoice : null));
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  // Asked once for each address and when its tab comes to the front; a video that starts later says so itself.
  useEffect(() => {
    if (id && url && awake) void useUI.getState().lookForFilm(id);
  }, [id, url, awake]);
  if (!shown || !awake) return null;
  // Measuring makes the engine lay the window out: only when the list needs a place to open.
  const at = choice ? button?.getBoundingClientRect() : undefined;
  return (
    <>
      <IconButton ref={setButton} label={tx('Küçük oynatıcı (video)')} hint={tx('Video köşede, diğer pencerelerin üstünde oynar')} onClick={() => void useUI.getState().pressPlayer(id)}>
        <PipIcon width={16} height={16} />
      </IconButton>
      {choice && at && (
        <Menu
          label={tx('Hangi video?')}
          at={{ x: at.left, y: at.bottom + 4 }}
          items={choice.films.map((f, i) => ({
            label: tx('Video {0}', i + 1),
            hint: `${f.paused ? tx('Durdu') : tx('Çalıyor')} • ${clockOf(f.time)}${f.duration ? ` / ${clockOf(f.duration)}` : ''}`,
            run: () => void useUI.getState().pressPlayer(choice.id, f.film),
          }))}
          onClose={() => useUI.getState().setFilmChoice(null)}
        />
      )}
    </>
  );
}
