import { tx } from '../lib/lang';
import { useState } from 'react';
import { isOn, isReady, runAction, staysOn, ActionIcon } from '../features/actions/run';
import { ACTIONS, known, type ActionId } from '../lib/actionList';
import { SPACES } from '../lib/spaces';
import { useUI } from '../store';
import { waiting } from '../features/updates/say';
import { LayersIcon, GridIcon, MoreIcon, PaletteIcon, RefreshIcon, ScanIcon } from './icons';
import { Menu, type MenuItem } from './Menu';
import { IconButton } from './ui';

const line = (id: ActionId, separated = false): MenuItem => {
  const s = useUI.getState();
  return {
    label: tx(ACTIONS[id].name),
    icon: <ActionIcon id={id} />,
    hint: ACTIONS[id].keys,
    ...(staysOn(id) ? { checked: isOn(id, s) } : {}),
    disabled: !isReady(id, s),
    separated,
    run: () => runAction(id),
  };
};

/** The commands the toolbar shows: the compact bar has no room for clearing. */
export const toolbarActions = (compact: boolean): ActionId[] =>
  known(useUI.getState().vault?.data.settings.toolbar ?? []).filter((id) => !(compact && id === 'clear'));

/** The menu: what is wanted every day on top, the rest by what it is about. */
export function moreItems({ compact }: { compact: boolean }): MenuItem[] {
  const s = useUI.getState();
  // What was taken off the toolbar is found here.
  const shown = toolbarActions(compact);
  const missing = (['passwords', 'palette', 'clear', 'lock'] as const).filter((id) => !shown.includes(id) || (id === 'lock' && s.info?.guest));
  return [
    ...(waiting(s.updater)
      ? [{ label: s.updater.stage === 'ready' ? tx('Güncelleme hazır') : tx('Yeni güncelleme'), icon: <RefreshIcon width={16} height={16} />, run: () => s.openSettings('updates') }]
      : []),
    line('private', waiting(s.updater)),
    line('bookmarks', true),
    line('history'),
    line('downloads'),
    {
      label: tx('Çalışma alanları'),
      icon: <LayersIcon width={16} height={16} />,
      items: SPACES.map((space) => ({ label: space.label, checked: s.space === space.id, run: () => s.switchSpace(space.id) })),
    },
    {
      label: tx('Görünüm'),
      icon: <PaletteIcon width={16} height={16} />,
      separated: true,
      items: [line('split'), line('calm'), line('bookmarks_bar'), line('reading'), line('dark'), line('theme', true)],
    },
    {
      label: tx('Bu sayfa'),
      icon: <ScanIcon width={16} height={16} />,
      items: [line('find'), line('print'), line('zoom_in', true), line('zoom_out'), line('zoom_reset'), line('player', true), line('page_tools'), line('summarize'), line('media'), line('screenshot', true), line('read_area'), line('qr'), line('agent', true), line('xray')],
    },
    {
      label: tx('Araçlar'),
      icon: <GridIcon width={16} height={16} />,
      items: [line('sessions'), line('duplicates', true), line('canvas'), line('studio'), line('ai'), line('memory'), line('basket', true), line('bag'), line('station'), line('auto'), line('ring', true), line('game'), line('health'), ...(s.info?.guest ? [] : [line('sync')])],
    },
    ...(s.info?.guest ? [] : [line('extensions', true), line('guest')]),
    ...missing.map((id, i) => (s.info?.guest && id === 'lock' ? { ...line(id), label: tx('Misafir oturumunu bitir') } : line(id, !!s.info?.guest && i === 0))),
    line('settings'),
  ];
}

/** The "more tools" menu at the end of the toolbar. */
export function MoreButton({ compact = false }: { compact?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // The menu is built from the state as it is when it opens, and again when that changes.
  const news = useUI((s) => waiting(s.updater));
  useUI((s) => at && `${s.xray} ${s.split.enabled} ${s.pulse.active} ${s.space} ${s.activeTabId}`);

  return (
    <>
      <IconButton
        label={tx('Diğer araçlar')}
        hint={news ? tx('Yeni güncelleme') : undefined}
        data-news={news || undefined}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right - 208, y: r.bottom + 4 });
        }}
      >
        <MoreIcon width={16} height={16} />
      </IconButton>
      {at && <Menu label={tx('Diğer araçlar')} at={at} items={moreItems({ compact })} onClose={() => setAt(null)} />}
    </>
  );
}
