// The quick launcher window: search the vault, calculate, translate, ask.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { copiedShort } from '../../lib/clipboard';
import { Button } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { ACTIONS, nameOf, sayOf, wordsOf, type ActionId } from '../../lib/actionList';
import { mark, tx } from '../../lib/lang';
import { useFit } from '../../lib/useFit';
import { searchPalette, type PaletteRow } from '../../lib/palette';
import { calculate, written } from './calc';
import type { LauncherHit } from './types';

const KINDS: Record<LauncherHit['kind'], string> = {
  login: mark('Parola'),
  bookmark: mark('Yer imi'),
  note: mark('Not'),
  history: mark('Geçmiş'),
  action: mark('Komut'),
};

/** Commands by name; the main window runs them. */
function commands(query: string): LauncherHit[] {
  if (query.trim().length < 2) return [];
  const rows = (Object.keys(ACTIONS) as ActionId[])
    .filter((id) => !ACTIONS[id].inside)
    .map((id) => ({ id, group: mark('Komutlar'), title: tx(sayOf(id)), words: `${tx(nameOf(id))}, ${wordsOf(id)}` }) satisfies PaletteRow);
  return searchPalette(rows, query)
    .slice(0, 4)
    .map(({ id, title }) => ({ kind: 'action', id, title, detail: '', url: '' }));
}

export default function Launcher({ locked }: { locked: boolean }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<LauncherHit[]>([]);
  const [at, setAt] = useState(0);
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useFit(box, bridge.spotlightFit);
  const sum = calculate(query);

  const complain = (e: unknown) => {
    const err = toCmdError(e);
    setSay(errorText(err.code, err.message));
  };

  useEffect(() => {
    const turn = ++asked.current;
    setAt(0);
    setSay('');
    if (locked || !query.trim()) return setHits([]);
    // Only the newest search may answer.
    void bridge.spotlightSearch(query).then((found) => turn === asked.current && setHits([...commands(query), ...found]), complain);
  }, [query, locked]);

  const act = (hit: LauncherHit) => {
    if (hit.kind === 'login') {
      void bridge.spotlightCopy(hit.id).then((seconds) => setSay(copiedShort(seconds)), complain);
    } else if (hit.kind === 'action') {
      void bridge.spotlightRun(hit.id).catch(complain);
    } else if (hit.kind === 'note') {
      void bridge.spotlightNotes().catch(complain);
    } else {
      void bridge.spotlightOpen(hit.url).catch(complain);
    }
  };

  const ask = (translate: boolean) => {
    setBusy(true);
    setSay(tx('Yerel model düşünüyor…'));
    void bridge
      .spotlightAi(translate, query)
      .then(setSay, complain)
      .finally(() => setBusy(false));
  };

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') void bridge.spotlightClose();
    else if (e.key === 'ArrowDown') setAt((i) => Math.min(i + 1, hits.length - 1));
    else if (e.key === 'ArrowUp') setAt((i) => Math.max(i - 1, 0));
    else if (e.key === 'Enter' && sum !== null) void navigator.clipboard.writeText(written(sum)).then(() => setSay(tx('Kopyalandı.')));
    else if (e.key === 'Enter' && hits[at]) act(hits[at]);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={box} className="flex max-h-[420px] flex-col gap-2 border border-line-strong bg-obsidian p-3 text-ink" onKeyDown={keys}>
      <input
        autoFocus
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="launcher-hits"
        aria-label={tx('Hızlı çubuk')}
        aria-activedescendant={hits[at] ? `hit-${at}` : undefined}
        placeholder={locked ? tx('Hesap yazın (kasa kilitli)') : tx('Kasada ara, hesapla, çevir veya sor')}
        className="w-full rounded border border-line bg-surface px-3 py-2.5 text-base outline-none focus:border-accent"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {sum !== null && (
        <p data-testid="launcher-sum" className="px-3 font-mono text-lg">
          = {written(sum)}
        </p>
      )}
      <ul id="launcher-hits" role="listbox" aria-label={tx('Sonuçlar')} className={`min-h-0 flex-1 overflow-y-auto ${hits.length ? '' : 'hidden'}`}>
        {hits.map((hit, i) => (
          <li
            key={`${hit.kind}-${hit.id}-${hit.url}`}
            id={`hit-${i}`}
            role="option"
            aria-selected={i === at}
            className={`flex cursor-pointer items-baseline gap-2 rounded px-3 py-1.5 text-sm ${i === at ? 'bg-raised' : ''}`}
            // Not on entering: the list may open under a pointer at rest.
            onMouseMove={() => i !== at && setAt(i)}
            onClick={() => act(hit)}
          >
            <span className="w-16 shrink-0 text-xs text-ink-faint">{tx(KINDS[hit.kind])}</span>
            <span className="min-w-0 truncate">{hit.title || hit.detail}</span>
            <span className="min-w-0 truncate text-xs text-ink-faint">{hit.detail}</span>
          </li>
        ))}
      </ul>
      {say && (
        <p role="status" className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-line p-2 text-sm">
          {say}
        </p>
      )}
      <div className="flex items-center gap-2">
        {!locked && (
          <>
            <Button disabled={busy || !query.trim()} onClick={() => ask(true)}>
              {tx('Çevir')}
            </Button>
            <Button disabled={busy || !query.trim()} onClick={() => ask(false)}>
              {tx('Yerel modele sor')}
            </Button>
          </>
        )}
        <Button variant="quiet" className="ml-auto" onClick={() => void bridge.spotlightClose()}>
          {tx('Kapat')}
        </Button>
      </div>
    </div>
  );
}
