import { OpenWifiChip, WindowControls } from '../../components/Chrome';
import { AlertIcon, LockIcon, RestoreIcon, ShieldIcon } from '../../components/icons';
import { ShieldPopover } from '../../components/ShieldPopover';
import { StatusPill } from '../../components/StatusPill';
import { useTopHeight } from '../../components/useTopHeight';
import { Kbd } from '../../components/ui';
import { tx } from '../../lib/lang';
import { siteOf } from '../../lib/site';
import { comboName } from '../../lib/shortcuts';
import { activeTab, useUI } from '../../store';
import BridgeChip from '../mesh/BridgeChip';
import { PermissionChip } from '../shield/PermissionChip';
import RecordingChip from '../studio/RecordingChip';

/**
 * All that is left of the tools while only the page is wanted. It is always there: a page that draws a
 * false address bar would be drawn under this one, which names the real site.
 */
export function CalmBar() {
  const tab = useUI(activeTab);
  const shieldOpen = useUI((s) => s.shieldOpen);
  const shieldOn = useUI((s) => s.stats?.enabled !== false && !s.shieldPauses[siteOf(activeTab(s)?.url)] && !s.vault?.data.shield_exceptions.includes(siteOf(activeTab(s)?.url)));
  const keys = useUI((s) => s.vault?.data.settings.shortcuts.calm) || 'ctrl+shift+f';
  const top = useTopHeight();
  const s = useUI.getState();
  const url = tab?.url && URL.canParse(tab.url) ? new URL(tab.url) : null;
  const secure = url?.protocol === 'https:';

  return (
    <header ref={top} data-testid="calm-bar" className="kz-chrome relative z-50 flex h-8 shrink-0 items-stretch border-b border-line">
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-1 pl-2">
        {url && (
          <>
            <button
              type="button"
              aria-label={tx('Kalkan denetimi')}
              aria-expanded={shieldOpen}
              title={shieldOn ? tx('Kalkan açık') : tx('Kalkan kapalı')}
              onClick={() => s.setShieldOpen(!shieldOpen)}
              className={`grid h-6 w-7 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-wash/10 ${shieldOn ? 'text-ink-dim' : 'text-warn'}`}
            >
              <ShieldIcon width={15} height={15} />
            </button>
            <button
              type="button"
              aria-label={tx('{0}, {1}. Adresi göster', url.host, secure ? tx('Şifreli bağlantı') : tx('Şifresiz bağlantı'))}
              title={tab!.url}
              onClick={() => s.runShortcut('focus_address')}
              className="flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs hover:bg-wash/10"
            >
              {secure ? <LockIcon width={12} height={12} className="shrink-0 text-ink-dim" /> : <AlertIcon width={12} height={12} className="shrink-0 text-warn" />}
              <span className="truncate font-medium text-ink">{url.host}</span>
            </button>
            <PermissionChip />
          </>
        )}
        <div data-tauri-drag-region className="min-w-4 flex-1 self-stretch" />
        <OpenWifiChip />
        <RecordingChip />
        <BridgeChip />
        <StatusPill />
        <button type="button" onClick={() => s.setCalm(false)} className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-ink-dim hover:bg-wash/10 hover:text-ink">
          <RestoreIcon width={13} height={13} />
          {tx('Araçları göster')}
          <Kbd>{comboName(keys)}</Kbd>
        </button>
      </div>
      <WindowControls />
      {shieldOpen && <ShieldPopover />}
    </header>
  );
}
