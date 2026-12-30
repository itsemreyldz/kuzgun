// What the result panels share: copy and save actions, the card that names the
// page, the loading placeholder and the foot with word count and engine.

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, GlobeIcon, NoteIcon } from '../../components/icons';
import { IconButton } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { isPassing } from '../../lib/keeping';
import { tx } from '../../lib/lang';
import { hostOf } from '../../lib/url';
import { useUI } from '../../store';

const COPIED_MS = 2000;
const WORDS_PER_MINUTE = 200;

export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

const say = (toast: string) => useUI.setState({ toast });

/** Copy to the clipboard and save to the notes in the vault. */
export function PanelActions({ title, text, url }: { title: string; text: string; url?: string }) {
  const [copied, setCopied] = useState(false);
  const passing = useUI((s) => isPassing(s, url));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!text) return null;

  const copy = async () => {
    try {
      await bridge.clipboardWrite(text);
    } catch {
      return say(tx('Kopyalanamadı.'));
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  const save = async () => {
    try {
      if (url && /^https?:/.test(url)) await bridge.notesAddPage(url, title, text);
      else await bridge.notesSave(null, title, text);
      say(tx('Notlara kaydedildi.'));
    } catch {
      say(tx('Not kaydedilemedi.'));
    }
  };

  return (
    <>
      <IconButton label={copied ? tx('Kopyalandı') : tx('Panoya kopyala')} onClick={() => void copy()} className={copied ? '!text-accent' : ''}>
        {copied ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
      </IconButton>
      {!passing && (
        <IconButton label={tx('Notlara kaydet')} onClick={() => void save()}>
          <NoteIcon width={16} height={16} />
        </IconButton>
      )}
    </>
  );
}

/** The icon the engine already holds for this tab; no request is made for it. */
function useFavicon(tabId?: string, url?: string): string | null {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setIcon(null);
    if (tabId) {
      void bridge.paneFavicon(tabId).then(
        (data) => current && setIcon(data),
        () => {},
      );
    }
    return () => {
      current = false;
    };
  }, [tabId, url]);
  return icon;
}

export function ContextCard({ url, title, tabId }: { url: string; title?: string; tabId?: string }) {
  const icon = useFavicon(tabId, url);
  const host = hostOf(url).replace(/^www\./, '');
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-raised text-ink-faint">
        {icon ? <img data-testid="favicon" src={icon} alt="" width={18} height={18} /> : <GlobeIcon aria-hidden="true" width={18} height={18} />}
      </span>
      <span className="min-w-0">
        {title && title !== host && <span className="block truncate text-[13px] font-medium">{title}</span>}
        <span className="inline-block max-w-full truncate rounded border border-line px-1.5 font-mono text-[11px] text-ink-dim">{host}</span>
      </span>
    </div>
  );
}

/** Placeholder lines while a result is being made; `shown` also writes the progress out. */
export function Skeleton({ label, shown = false }: { label: string; shown?: boolean }) {
  return (
    <div role="status" className="space-y-2.5 py-2">
      <span className={shown ? 'block text-xs text-ink-dim' : 'sr-only'}>{label}</span>
      {['w-full', 'w-11/12', 'w-full', 'w-4/5', 'w-2/3'].map((width, i) => (
        <div key={i} aria-hidden="true" className={`kz-shimmer h-3 rounded ${width}`} />
      ))}
    </div>
  );
}

export function PanelFooter({ words, engine }: { words: number; engine: string }) {
  return (
    <footer className="telemetry flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-4 py-1.5 text-ink-faint">
      {words > 0 && (
        <>
          <span>{tx('{0} kelime', words)}</span>
          <span>{tx('{0} dk okuma', Math.max(1, Math.round(words / WORDS_PER_MINUTE)))}</span>
        </>
      )}
      <span className="ml-auto rounded border border-line px-1.5 text-ink-dim">{engine}</span>
    </footer>
  );
}
