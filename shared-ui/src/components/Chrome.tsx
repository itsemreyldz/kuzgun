import { tx } from '../lib/lang';
import { activeTab, isLive, useUI } from '../store';
import { AccountButton } from './AccountButton';
import { AddressBar } from './AddressBar';
import { BookmarksBar, useBookmarksBarOn } from './BookmarksBar';
import { AmbientChip, DownloadsButton, GameChip, GuestChip, Launcher, MediaButton, NavigationButtons, OpenWifiChip, SpaceSwitcher } from './chromeParts';
import { MoreButton } from './MoreMenu';
import { PlayerButton } from './PlayerButton';
import { SingleRow } from './SingleRow';
import { StatusPill } from './StatusPill';
import { TabStrip } from './TabStrip';
import { ToolbarActions } from './ToolbarActions';
import { Kbd, Telemetry } from './ui';
import { useSiteTint } from './useSiteTint';
import { useTopHeight } from './useTopHeight';
import { WindowControls } from './WindowControls';
import RecordingChip from '../features/studio/RecordingChip';
import BridgeChip from '../features/mesh/BridgeChip';
import FocusChip from '../features/addons/FocusChip';

export { OpenWifiChip } from './chromeParts';
export { TitleStrip, WindowControls } from './WindowControls';

/**
 * Frameless window chrome. The single line is KUZGUN's own arrangement; the classic one has two: tabs and
 * window controls above, navigation, address and tools below. The empty part drags the window.
 * It all lives above the native page webviews, so they can never cover it. Its height
 * is measured (see `useTopHeight`): drawers start right below it.
 */
export function TopBar() {
  const privately = useUI((s) => activeTab(s)?.isPrivate || undefined);
  const vertical = useUI((s) => !!s.vault?.data.settings.vertical_tabs);
  const oneRow = useUI((s) => !!s.vault?.data.settings.compact_bar);
  const statusHidden = useUI((s) => s.vault?.data.settings.show_status_bar === false);
  const siteTint = useSiteTint();
  const header = useTopHeight();
  const barOn = useBookmarksBarOn();

  return (
    <header
      ref={header}
      data-compact={oneRow || undefined}
      data-private={privately}
      className={`kz-chrome relative z-50 shrink-0 transition-colors duration-300 ease-[var(--kz-spring)] ${oneRow ? '' : 'border-b border-line'}`}
      style={siteTint?.chrome}
    >
      {oneRow ? (
        <SingleRow trusted={siteTint?.trusted} />
      ) : (
        <>
          <div data-tauri-drag-region className="flex h-10 items-stretch">
            <Launcher />
            <SpaceSwitcher />
            <AmbientChip />
            {!vertical && <TabStrip />}
            <div data-tauri-drag-region className="min-w-8 flex-1" />
            <WindowControls />
          </div>
          {/* Equal sides keep the address in the middle of the window, not of what the tools leave over. */}
          <div className="kz-toolbar grid h-[43px] grid-cols-[minmax(max-content,1fr)_minmax(0,42rem)_minmax(max-content,1fr)] items-center gap-2 px-2">
            <NavigationButtons />
            <AddressBar style={siteTint?.trusted} />
            <div className="flex items-center justify-end gap-0.5">
              {statusHidden && (
                <>
                  <OpenWifiChip />
                  <RecordingChip />
                  <BridgeChip />
                  <FocusChip />
                </>
              )}
              <GuestChip />
              <StatusPill />
              <AccountButton />
              <PlayerButton />
              <MediaButton />
              <DownloadsButton />
              <ToolbarActions />
              <MoreButton />
            </div>
          </div>
        </>
      )}
      {barOn && <BookmarksBar />}
    </header>
  );
}

/** 26px telemetry strip: live shield counter, tab count, shortcut hints. */
export function StatusBar() {
  const stats = useUI((s) => s.stats);
  const tabs = useUI((s) => s.tabs);
  const asleep = tabs.filter((t) => t.asleep && !isLive(t)).length;
  const shieldOn = stats?.enabled !== false;

  return (
    <footer className="kz-status relative z-30 flex h-[26px] shrink-0 items-center gap-4 overflow-hidden border-t border-line px-3">
      {/* First on the left: notices cover the middle of this bar. */}
      <GameChip />
      <Telemetry blocked={stats?.blocked_total ?? 0} active />
      <span className={`telemetry flex shrink-0 items-center gap-1.5 ${shieldOn ? 'text-ink-faint' : 'text-warn'}`}>
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${shieldOn ? 'bg-ink-faint' : 'bg-warn'}`} />
        {shieldOn ? tx('Kalkan açık') : tx('Kalkan kapalı')}
      </span>
      <OpenWifiChip />
      <RecordingChip />
      <BridgeChip />
      <FocusChip />
      <span className="telemetry shrink-0 text-ink-faint" data-testid="tab-count">
        {tx('{0} sekme', tabs.length)}{asleep ? tx(' • {0} uyuyor', asleep) : ''}
      </span>
      <div className="min-w-0 flex-1" />
      <p className="hidden shrink-0 items-center gap-1.5 text-[11.5px] text-ink-faint lg:flex" aria-label={tx('Klavye kısayolları')}>
        <Kbd>{'Ctrl K'}</Kbd>{' '}{tx('Komutlar')}{' '}<span aria-hidden="true" className="w-1" /><Kbd>{tx('Ctrl ⇧ X')}</Kbd>{' '}{tx('Panik')}
      </p>
    </footer>
  );
}
