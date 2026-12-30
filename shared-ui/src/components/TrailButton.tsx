// Back and forward, with the way this tab came behind them.
import { useEffect, useRef, useState } from 'react';
import { errorText } from '../i18n';
import { bridge, toCmdError } from '../lib/bridge';
import { tx } from '../lib/lang';
import { shortUrl } from '../lib/telemetry';
import type { TrailStep } from '../lib/types';
import { hostOf } from '../lib/url';
import { activeTab, useUI } from '../store';
import { BackIcon, ForwardIcon } from './icons';
import { Menu } from './Menu';
import { IconButton } from './ui';

/** Held this long, the button opens what lies behind it. */
const HOLD_MS = 450;

/** One step back or forward; held or right-clicked, the pages of this tab that lie that way. */
export function TrailButton({ way, disabled }: { way: 'back' | 'forward'; disabled: boolean }) {
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; steps: TrailStep[] } | null>(null);
  const holding = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const front = useUI((s) => s.activeTabId);
  useEffect(() => () => clearTimeout(holding.current), []);
  // Another tab came to the front: this list was not about it.
  useEffect(() => setMenu(null), [front]);

  const open = async (button: HTMLElement) => {
    const tab = activeTab(useUI.getState());
    if (!tab) return;
    const r = button.getBoundingClientRect();
    const all = await bridge.paneTrail(tab.id).catch(() => [] as TrailStep[]);
    const steps = all.filter((s) => (way === 'back' ? s.away < 0 : s.away > 0)).sort((a, b) => Math.abs(a.away) - Math.abs(b.away));
    if (activeTab(useUI.getState())?.id === tab.id) setMenu({ x: r.left, y: r.bottom + 4, id: tab.id, steps });
  };
  const label = way === 'back' ? tx('Geri') : tx('İleri');
  const Icon = way === 'back' ? BackIcon : ForwardIcon;
  const fail = (e: unknown) => {
    const err = toCmdError(e);
    useUI.getState().showToast(err.code === 'not_found' ? tx('Bu sayfa sekmenin geçmişinde artık yok.') : errorText(err.code, err.message));
  };
  return (
    <>
      <IconButton
        label={label}
        hint={tx('basılı tutun: bu sekmenin sayfaları')}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        disabled={disabled}
        onPointerDown={(e) => {
          held.current = false;
          if (e.button !== 0) return;
          const button = e.currentTarget;
          holding.current = setTimeout(() => {
            held.current = true;
            void open(button);
          }, HOLD_MS);
        }}
        onPointerUp={() => clearTimeout(holding.current)}
        onPointerLeave={() => clearTimeout(holding.current)}
        onPointerCancel={() => clearTimeout(holding.current)}
        onContextMenu={(e) => {
          e.preventDefault();
          clearTimeout(holding.current);
          void open(e.currentTarget);
        }}
        onClick={() => {
          // The end of a long press is no click.
          if (held.current) held.current = false;
          else void useUI.getState().pageAction(way);
        }}
      >
        <Icon width={16} height={16} />
      </IconButton>
      {menu && (
        <Menu
          label={way === 'back' ? tx('Bu sekmede geride kalanlar') : tx('Bu sekmede ileride kalanlar')}
          at={menu}
          items={
            menu.steps.length
              ? menu.steps.map((s) => ({ label: s.title.trim() || shortUrl(s.url, 60), hint: hostOf(s.url), run: () => void bridge.paneTrailGo(menu.id, s.entry).catch(fail) }))
              : [{ label: way === 'back' ? tx('Geride sayfa yok') : tx('İleride sayfa yok'), disabled: true }]
          }
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
