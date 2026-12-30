// The whole of the window's tools in one line: where to go on the left, the address in the middle, what to
// do on the right. What stands here only while it matters: another space, an ambience, sound, a download, a recording.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { tx } from '../lib/lang';
import { isLive, useUI } from '../store';
import FocusChip from '../features/addons/FocusChip';
import BridgeChip from '../features/mesh/BridgeChip';
import RecordingChip from '../features/studio/RecordingChip';
import { AccountButton } from './AccountButton';
import { AddressBar } from './AddressBar';
import { AmbientChip, DownloadsButton, GameChip, GuestChip, MediaButton, NavigationButtons, OpenWifiChip, PlacesButton, SpaceSwitcher } from './chromeParts';
import { PlusIcon } from './icons';
import { MoreButton } from './MoreMenu';
import { PlayerButton } from './PlayerButton';
import { StatusPill } from './StatusPill';
import { TabStrip } from './TabStrip';
import { ToolbarActions } from './ToolbarActions';
import { IconButton } from './ui';
import { WindowControls } from './WindowControls';

/** The narrowest a tab gets here, the width at which its name can still be read beside its keys, and what stands to the left. */
const TAB = 108;
const NAMED = 150;
const LEADING = 134;

/**
 * How the middle is shared. The address stays in the middle of the window for as long as the tabs fit beside
 * it, first at its full width, then narrower; after that the tabs come first and the address moves aside.
 */
export function roomFor(width: number, tabs: number): 'rest' | 'tight' | 'crowded' {
  if (LEADING + tabs * NAMED <= (width - 480) / 2) return 'rest';
  return LEADING + tabs * TAB <= (width - 352) / 2 ? 'tight' : 'crowded';
}

function useWidth(): [(node: HTMLElement | null) => void, number] {
  const [width, setWidth] = useState(1280);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  const watch = useCallback((node: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!node) return;
    const read = () => node.clientWidth && setWidth(node.clientWidth);
    observer.current = new ResizeObserver(read);
    observer.current.observe(node);
    read();
  }, []);
  return [watch, width];
}

export function SingleRow({ trusted }: { trusted: CSSProperties | undefined }) {
  const vertical = useUI((s) => !!s.vault?.data.settings.vertical_tabs);
  const count = useUI((s) => s.tabs.length);
  const elsewhere = useUI((s) => s.space !== 'daily');
  const live = useUI((s) => s.tabs.some(isLive));
  const statusHidden = useUI((s) => s.vault?.data.settings.show_status_bar === false);
  const [row, width] = useWidth();

  return (
    <div ref={row} data-tauri-drag-region className="kz-row" data-room={roomFor(width, vertical ? 0 : count)} data-live={live || undefined}>
      <div data-tauri-drag-region className="flex h-full min-w-0 items-center gap-0.5 pl-2">
        <PlacesButton />
        <NavigationButtons reload={false} />
        {elsewhere && <SpaceSwitcher />}
        <AmbientChip />
        {!vertical && <TabStrip oneRow />}
      </div>
      <AddressBar oneRow style={trusted} />
      <div data-tauri-drag-region className="flex h-full min-w-0 items-center justify-end gap-0.5">
        {/* Without a status bar these say here what must not go unseen. */}
        {statusHidden && (
          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden px-1 empty:hidden">
            <GameChip />
            <OpenWifiChip />
            <RecordingChip />
            <BridgeChip />
            <FocusChip />
          </span>
        )}
        <GuestChip />
        <StatusPill />
        <AccountButton />
        <PlayerButton />
        <MediaButton />
        <DownloadsButton quiet />
        {!vertical && (
          <IconButton label={tx('Yeni sekme')} hint="Ctrl+T" onClick={() => useUI.getState().newTab()}>
            <PlusIcon width={16} height={16} />
          </IconButton>
        )}
        <ToolbarActions compact />
        <MoreButton compact />
        <WindowControls oneRow />
      </div>
    </div>
  );
}
