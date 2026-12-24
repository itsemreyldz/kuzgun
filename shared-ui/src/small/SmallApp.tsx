// The frame of the small window. It knows nothing of tabs or the vault: it draws the address it was
// given and reports what was pressed. The page below the bar is a webview of its own.
import { useEffect, useState, type PointerEvent } from 'react';
import { CloseIcon, GlobeIcon, LockIcon, MinimizeIcon, PlusIcon } from '../components/icons';
import { Button, IconButton } from '../components/ui';
import { bridge } from '../lib/bridge';
import type { SmallAct, SmallView } from '../lib/bridgeParts';
import { loadLanguage, tx, isLang } from '../lib/lang';
import { applyVaultTheme } from '../lib/theme';

declare global {
  interface Window {
    __kzSmall?: (view: SmallView) => void;
  }
}

const act = (action: SmallAct) => void bridge.smallAct(action).catch(() => {});

export default function SmallApp() {
  const [view, setView] = useState<SmallView | null>(null);

  useEffect(() => {
    window.__kzSmall = setView;
    void bridge.smallContext().then(async (c) => {
      if (isLang(c.lang)) await loadLanguage(c.lang);
      if (c.theme) applyVaultTheme({ theme: c.theme, addons: { on: [], look: undefined } });
      // News that came meanwhile is newer than what was asked for.
      setView((now) => now ?? c.view);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'w') act('close');
    };
    document.addEventListener('keydown', onKey);
    return () => {
      delete window.__kzSmall;
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!view || !URL.canParse(view.url)) return null;
  const url = new URL(view.url);
  const drag = (e: PointerEvent) => {
    if (e.button === 0 && !(e.target as HTMLElement).closest('button')) act('drag');
  };
  return (
    <div className="flex h-full flex-col border border-line-strong bg-obsidian">
      {/* As tall as BAR in small.rs, the window's own edge included. */}
      <header onPointerDown={drag} className="kz-chrome flex h-[43px] shrink-0 items-center gap-1.5 border-b border-line pr-1.5 pl-3">
        {url.protocol === 'https:' ? <LockIcon width={14} height={14} className="shrink-0 text-ink-dim" aria-label={tx('Şifreli bağlantı')} /> : <GlobeIcon width={14} height={14} className="shrink-0 text-warn" aria-label={tx('Şifresiz bağlantı')} />}
        <h1 className="min-w-0 flex-1 cursor-default truncate text-[13px] font-normal text-ink-dim select-none" title={view.url} data-testid="small-address">
          <span className="font-semibold text-ink">{url.host}</span>
          {url.pathname + url.search + url.hash}
        </h1>
        <Button variant="quiet" className="shrink-0" onClick={() => act('keep')}>
          <PlusIcon width={14} height={14} />
          {tx('Ana pencereye taşı')}
        </Button>
        <IconButton label={tx('Küçült')} onClick={() => act('minimize')}>
          <MinimizeIcon width={16} height={16} />
        </IconButton>
        <IconButton label={tx('Kapat')} onClick={() => act('close')}>
          <CloseIcon width={16} height={16} />
        </IconButton>
      </header>
      <div className="grid min-h-0 flex-1 place-content-center gap-3 p-6 text-center">
        {view.failed && (
          <>
            <p role="alert" className="text-[13px] text-ink-dim">{tx('Bu adres burada açılamadı. Nedenini ve seçenekleri sekmede görürsünüz.')}</p>
            <Button onClick={() => act('keep')}>{tx('Sekmede aç')}</Button>
          </>
        )}
      </div>
    </div>
  );
}
