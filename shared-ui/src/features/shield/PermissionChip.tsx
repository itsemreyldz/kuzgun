import { CameraIcon, CopyIcon, MicIcon, PlaceIcon } from '../../components/icons';
import { tx } from '../../lib/lang';
import { grantsFor, originOf, untilText, wantName } from '../../lib/permits';
import type { Want } from '../../lib/types/sites';
import { activeTab, useUI } from '../../store';

export const WANT_ICON: Record<Want, typeof CameraIcon> = { camera: CameraIcon, microphone: MicIcon, location: PlaceIcon, clipboard: CopyIcon };

/** Stands beside the address while the page may use something, or was refused it. Opens the Shield card. */
export function PermissionChip() {
  const tab = useUI(activeTab);
  const all = useUI((s) => s.grants);
  const asked = useUI((s) => s.asked);
  const grants = grantsFor(tab, all);
  const origin = originOf(tab?.url);
  const wishes = tab ? (asked[tab.id] ?? []).filter((a) => a.origin === origin && !grants.some((g) => g.what === a.what)) : [];
  if (!grants.length && !wishes.length) return null;
  const label = [
    ...grants.map((g) => tx('{0} izni açık: {1}', wantName(g.what), untilText(g.until))),
    ...wishes.map((w) => tx('{0} istendi ve engellendi', wantName(w.what))),
  ].join('. ');
  return (
    <button
      type="button"
      data-testid="permission-chip"
      aria-label={label}
      title={label}
      onClick={() => useUI.getState().setShieldOpen(true)}
      className={`flex h-[26px] shrink-0 cursor-pointer items-center gap-1 rounded-[10px] px-1.5 ${grants.length ? 'bg-warn/10 text-warn hover:bg-warn/20' : 'text-ink-dim hover:bg-wash/8 hover:text-ink'}`}
    >
      {(grants.length ? grants : wishes).map(({ what }) => {
        const Icon = WANT_ICON[what];
        return <Icon key={what} width={15} height={15} />;
      })}
      {!grants.length && <span className="text-xs">{tx('Engellendi')}</span>}
    </button>
  );
}
