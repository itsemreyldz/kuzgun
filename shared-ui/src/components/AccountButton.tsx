import { useEffect, useState } from 'react';
import { errorText } from '../i18n';
import { pastSignIn } from '../lib/accounts';
import { bridge, toCmdError } from '../lib/bridge';
import { tx } from '../lib/lang';
import type { CredentialMeta } from '../lib/types';
import { activeTab, useUI } from '../store';
import { LockIcon } from './icons';
import { IconButton } from './ui';

/**
 * Shown only on a site where something says you already have an account. With one saved login it
 * fills that login when the user presses it (the page never asks); with several it opens the panel.
 */
export function AccountButton() {
  const url = useUI((s) => activeTab(s)?.url ?? '');
  const tabId = useUI((s) => s.activeTabId);
  const history = useUI((s) => s.vault?.data.history);
  const panel = useUI((s) => s.panel);
  const [saved, setSaved] = useState<CredentialMeta[]>([]);

  useEffect(() => {
    let current = true;
    setSaved([]);
    if (url.startsWith('http')) {
      void bridge.passwordsForUrl(url).then(
        (m) => current && setSaved(m),
        () => {},
      );
    }
    return () => {
      current = false;
    };
    // The passwords panel may have added or removed one.
  }, [url, panel]);

  if (!saved.length && !pastSignIn(url, history ?? [])) return null;

  const only = saved.length === 1 && tabId ? saved[0] : undefined;
  const fill = async (entry: CredentialMeta, pane: string) => {
    const say = (message: string) => useUI.getState().showToast(message);
    try {
      const done = await bridge.passwordsFill(pane, entry.id);
      say(done === 'ok' ? tx('Giriş formu dolduruldu.') : tx('Kullanıcı adı dolduruldu; parola alanı sonraki adımda.'));
    } catch (e) {
      const err = toCmdError(e);
      say(errorText(err.code, err.message));
    }
  };

  const label = only
    ? tx('Kayıtlı hesapla doldur: {0}', only.username || only.title)
    : saved.length
      ? tx('Bu sitede kayıtlı hesabınız var')
      : tx('Bu sitede daha önce giriş sayfası açmışsınız');
  return (
    <IconButton label={label} onClick={() => (only && tabId ? void fill(only, tabId) : useUI.getState().setPanel('passwords'))}>
      <LockIcon width={14} height={14} className={saved.length ? 'text-accent' : 'text-ink-faint'} />
    </IconButton>
  );
}
