// A web address copied elsewhere, offered when KUZGUN is returned to. The
// clipboard is looked at only then, and the address is kept in memory only.

import { useEffect, useState } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { activeTab, useUI } from '../../store';

/** Addresses already offered once. */
const offered = new Set<string>();
export const forgetOffers = () => offered.clear();

// Locking the vault forgets what was seen.
useUI.subscribe((s, prev) => {
  if (s.phase !== 'unlocked' && prev.phase === 'unlocked') forgetOffers();
});

/** The clipboard text, if it is one web address and nothing else. */
export function copiedLink(text: string): string | null {
  const one = text.trim();
  if (one.length > 2048 || /\s/.test(one) || !/^https?:\/\//i.test(one)) return null;
  try {
    return new URL(one).hostname ? one : null;
  } catch {
    return null;
  }
}

export function ClipboardCapsule() {
  const on = useUI((s) => !!s.vault?.data.settings.clipboard_links);
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    if (!on) {
      setLink(null);
      return;
    }
    let alive = true;
    const look = async () => {
      const found = copiedLink((await bridge.clipboardRead().catch(() => '')) ?? '');
      if (!alive || !found || offered.has(found) || found === activeTab(useUI.getState())?.url) return;
      offered.add(found);
      setLink(found);
    };
    void look();
    // The shell reports the window's focus too: a page may be holding the keyboard.
    window.addEventListener('focus', look);
    const unlisten = bridge.onAppFocus(() => void look());
    return () => {
      alive = false;
      window.removeEventListener('focus', look);
      void unlisten.then((stop) => stop());
    };
  }, [on]);

  if (!link) return null;
  const open = () => {
    const s = useUI.getState();
    const tab = activeTab(s);
    if (tab && !tab.url && !tab.view) void s.navigate(tab.id, link);
    else s.newTab({ url: link });
    setLink(null);
  };

  return (
    <div role="region" aria-label={tx('Kopyalanan bağlantı')} className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-1">
      <span className="telemetry shrink-0 text-ink-faint">{tx('Kopyalanan')}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-dim" title={link}>
        {link}
      </span>
      <Button onClick={open}>{tx('Kopyalanan bağlantıyı aç')}</Button>
      <IconButton label={tx('Öneriyi kapat')} onClick={() => setLink(null)}>
        <CloseIcon />
      </IconButton>
    </div>
  );
}
