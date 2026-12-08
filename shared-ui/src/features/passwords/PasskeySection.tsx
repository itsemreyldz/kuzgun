import { useEffect, useState } from 'react';
import { Button, IconButton } from '../../components/ui';
import { CloseIcon } from '../../components/icons';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { tx } from '../../lib/lang';
import { type PasskeyMeta } from '../../lib/types';
import { activeTab, useUI } from '../../store';

/** Mirrors `secure_for_passkeys` in core-vault: https and a named host, or localhost. */
function canUsePasskeys(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    if (/^[\d.]+$/.test(hostname) || hostname.startsWith('[')) return false;
    return protocol === 'https:' || (protocol === 'http:' && /(^|\.)localhost$/.test(hostname));
  } catch {
    return false;
  }
}

/** Offer the vault's passkeys to the page on screen, and manage the saved ones. */
export function PasskeySection() {
  const tab = useUI(activeTab);
  const waiting = useUI((s) => s.passkeyWaiting);
  const [keys, setKeys] = useState<PasskeyMeta[]>([]);
  const load = () => void bridge.passkeysList()?.then((k) => setKeys(k ?? []), () => {});
  // Read again once the engine has made or used one.
  useEffect(load, [waiting]);

  const arm = async () => {
    if (!tab) return;
    try {
      const { keys: offered } = await bridge.passkeyArm(tab.id);
      useUI.setState({ passkeyWaiting: true });
      useUI.getState().showToast(
        offered
          ? tx('Hazır: iki dakika içinde sitedeki passkey ile giriş düğmesine basın.')
          : tx('Hazır: iki dakika içinde sitede passkey oluşturun. Kasada bu siteye ait anahtar yok.'),
      );
    } catch (e) {
      const err = toCmdError(e);
      useUI.getState().showToast(errorText(err.code, err.message));
    }
  };

  return (
    <div className="space-y-2">
      {waiting ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-xs">
          <span role="status">{tx('Passkey bekleniyor…')}</span>
          <Button
            variant="quiet"
            onClick={() => {
              useUI.setState({ passkeyWaiting: false });
              void bridge.passkeyDisarm();
            }}
          >
            {tx('Vazgeç')}
          </Button>
        </div>
      ) : (
        <Button className="w-full" disabled={!canUsePasskeys(tab?.url)} onClick={() => void arm()}>
          {tx('Bu sayfada passkey kullan')}
        </Button>
      )}
      {keys.length > 0 && (
        <ul aria-label={tx('Kasadaki passkey’ler')} className="divide-y divide-line text-xs">
          {keys.map((k) => (
            <li key={k.credential_id} className="flex min-h-9 items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-mono">{k.rp_id}</span> <span className="text-ink-dim">{k.user_name}</span>
              </span>
              <IconButton
                label={tx('{0} için {1} passkey’ini sil', k.rp_id, k.user_name)}
                onClick={() => void bridge.passkeysRemove(k.credential_id)?.then(load)}
              >
                <CloseIcon width={14} height={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
