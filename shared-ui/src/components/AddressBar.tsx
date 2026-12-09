import { tx } from '../lib/lang';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { activeTab, publicNetwork, useUI } from '../store';
import { localAnswer, moneyAnswer, moneyQuery, type Answer } from '../lib/answers';
import { bridge } from '../lib/bridge';
import type { Rates } from '../lib/types';
import { usePaneSuspend } from '../lib/panes';
import { siteOf } from '../lib/site';
import { suggest, type Suggestion } from '../lib/suggest';
import { isSearchUrl, normalizeInput } from '../lib/url';
import { shortUrl } from '../lib/telemetry';
import { ShieldPopover } from './ShieldPopover';
import { ClockIcon, GlobeIcon, ShieldIcon, StarIcon } from './icons';

const PREFETCH_DELAY_MS = 120;
const KIND_LABEL: Record<Suggestion['kind'], string> = { get tab() {
    return tx('SEKMEYE GEÇ');
  }, get bookmark() {
    return tx('YER İMİ');
  }, get history() {
    return tx('GEÇMİŞ');
  } };

/** The address worth resolving ahead of Enter, or `null` (searches and partial words are not). */
export function prefetchTarget(typed: string, best: Suggestion | undefined): string | null {
  const text = typed.trim().toLowerCase();
  if (text.length < 3) return null;
  if (best && best.url.replace(/^https?:\/\/(www\.)?/, '').toLowerCase().startsWith(text.replace(/^https?:\/\/(www\.)?/, ''))) {
    return best.url;
  }
  const url = normalizeInput(typed);
  return url && !isSearchUrl(url) ? url : null;
}

/** The day's rates, asked for at most once every six hours. */
let rateCache: { at: number; rates: Promise<Rates> } | null = null;
function dailyRates(): Promise<Rates> {
  if (!rateCache || Date.now() - rateCache.at > 6 * 3_600_000) {
    const rates = bridge.exchangeRates();
    rateCache = { at: Date.now(), rates };
    rates.catch(() => (rateCache = null));
  }
  return rateCache.rates;
}

/** What the typed text works out to, if it is a question KUZGUN can answer itself. */
function useAnswer(typed: string): Answer | null {
  const local = useMemo(() => localAnswer(typed), [typed]);
  const money = useMemo(() => moneyQuery(typed), [typed]);
  const [rated, setRated] = useState<{ typed: string; answer: Answer } | null>(null);
  useEffect(() => {
    if (!money) return;
    let current = true;
    // A short pause so half-typed currency names do not start a download.
    const id = window.setTimeout(() => {
      void dailyRates().then(
        (rates) => {
          const answer = moneyAnswer(money, rates);
          if (current && answer) setRated({ typed, answer });
        },
        () => current && setRated({ typed, answer: { text: tx('Kur alınamadı'), copy: '', note: tx('İnternet bağlantınızı kontrol edin') } }),
      );
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(id);
    };
  }, [money, typed]);
  return local ?? (money && rated?.typed === typed ? rated.answer : null);
}

/** Address capsule: shield badge, autocomplete from local data only, bookmark star. */
export function AddressBar() {
  const tab = useUI(activeTab);
  const tabs = useUI((s) => s.tabs);
  const vault = useUI((s) => s.vault?.data);
  const shieldOn = useUI((s) => s.stats?.enabled !== false);
  const events = useUI((s) => s.events);
  const shieldOpen = useUI((s) => s.shieldOpen);
  const setShieldOpen = useUI((s) => s.setShieldOpen);
  const focusRequest = useUI((s) => s.addressFocus);

  const input = useRef<HTMLInputElement>(null);
  const address = tab?.view ? `kuzgun://${tab.view}` : (tab?.url ?? '');
  const [value, setValue] = useState(address);
  const [editing, setEditing] = useState(false);
  const [index, setIndex] = useState(-1);
  const warmed = useRef(new Set<string>());

  useEffect(() => {
    setValue(address);
    setEditing(false);
    setIndex(-1);
  }, [tab?.id, address]);

  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    input.current?.select();
  }, [focusRequest]);

  const suggestions = useMemo(
    () =>
      editing && vault
        ? suggest(value, { tabs, bookmarks: vault.bookmarks, history: vault.history, currentTabId: tab?.id })
        : [],
    [editing, value, tabs, vault, tab?.id],
  );
  const answer = useAnswer(editing ? value : '');
  const open = suggestions.length > 0 || !!answer;
  usePaneSuspend(open, 'suggest'); // the list drops over the page

  // Warm up DNS for the likely destination. Never from a private tab.
  const preconnect = vault?.settings.preconnect && !tab?.isPrivate;
  useEffect(() => {
    // Nothing is resolved ahead on a network anyone can listen to.
    if (!editing || !preconnect || publicNetwork(useUI.getState())) return;
    const url = prefetchTarget(value, suggestions[0]);
    if (!url || warmed.current.has(url)) return;
    const id = window.setTimeout(() => {
      warmed.current.add(url);
      void bridge.netPrefetch(url).catch(() => {});
    }, PREFETCH_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [value, editing, preconnect, suggestions]);

  const done = () => {
    setEditing(false);
    setIndex(-1);
    input.current?.blur();
  };

  const choose = (s: Suggestion) => {
    done();
    if (!tab) return;
    if (s.kind === 'tab' && s.tabId) useUI.getState().selectTab(s.tabId);
    else void useUI.getState().navigate(tab.id, s.url);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const picked = suggestions[index];
    if (picked) return choose(picked);
    if (!tab) return;
    done();
    // Only what is typed here opens KUZGUN's own pages: a site can never ask for them.
    const own = /^kuzgun:\/\/(settings|canvas|studio|health|history|downloads)\/?$/i.exec(value.trim())?.[1]?.toLowerCase();
    if (own) {
      const s = useUI.getState();
      return { settings: s.openSettings, canvas: s.openCanvas, studio: s.openStudio, health: s.openHealth, history: s.openHistory, downloads: s.openDownloads }[own as 'health']();
    }
    void useUI.getState().navigate(tab.id, value);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && open) setIndex((i) => (i + 1) % suggestions.length);
    else if (e.key === 'ArrowUp' && open) setIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    else if (e.key === 'Escape') {
      if (editing) {
        setEditing(false);
        setIndex(-1);
        setValue(address);
        requestAnimationFrame(() => input.current?.select());
      }
    } else return;
    e.preventDefault();
  };

  const site = siteOf(tab?.url);
  const excepted = !!site && !!vault?.shield_exceptions.includes(site);
  const protecting = shieldOn && !excepted;
  const blockedHere = site ? events.filter((e) => siteOf(e.source) === site).length : 0;
  const bookmarked = !!tab?.url && !!vault?.bookmarks.some((b) => b.url === tab.url);

  return (
    <div className="relative mx-auto w-full min-w-0 max-w-2xl flex-1">
      <form
        onSubmit={submit}
        role="search"
        className="flex h-8 items-center gap-1 rounded-full border border-line bg-obsidian pl-1.5 pr-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30"
      >
        <button
          type="button"
          aria-label={tx('Kalkan denetimi')}
          aria-expanded={shieldOpen}
          title={tx('Kalkan denetimi')}
          onClick={() => setShieldOpen(!shieldOpen)}
          className={`telemetry flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 ${
            protecting ? 'text-accent hover:bg-accent/10' : 'bg-warn/10 text-warn hover:bg-warn/20'
          }`}
        >
          <ShieldIcon width={13} height={13} />
          {protecting ? tx('SHIELD ON') : tx('SHIELD OFF')}
          {blockedHere > 0 && <span className="rounded bg-wash/10 px-1 text-ink">{blockedHere}</span>}
        </button>
        <span aria-hidden="true" className="h-4 w-px bg-line" />
        <label htmlFor="address-bar" className="sr-only">
          {tx('Adres çubuğu')}
        </label>
        <input
          ref={input}
          id="address-bar"
          role="combobox"
          aria-expanded={open}
          aria-controls="address-suggestions"
          aria-autocomplete="list"
          aria-activedescendant={index >= 0 ? `suggestion-${index}` : undefined}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setEditing(true);
            setIndex(-1);
          }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => {
            setEditing(false);
            setIndex(-1);
          }}
          onKeyDown={onKey}
          placeholder={tab?.isPrivate ? tx('Gizli arama veya adres') : tx('Ara veya adres gir')}
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-xs outline-none placeholder:text-ink-faint"
        />
        <button
          type="button"
          aria-label={bookmarked ? tx('Yer imini düzenle') : tx('Yer imi ekle')}
          aria-pressed={bookmarked}
          title={tx('{0} (Ctrl+D)', bookmarked ? tx('Yer imini düzenle') : tx('Yer imi ekle'))}
          disabled={!tab?.url}
          onClick={() => void useUI.getState().bookmarkCurrent()}
          className={`grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-wash/10 disabled:cursor-default disabled:opacity-30 ${
            bookmarked ? 'text-warn' : 'text-ink-dim'
          }`}
        >
          <StarIcon width={14} height={14} fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
      </form>

      {open && (
        <div className="glass kz-pop absolute inset-x-0 top-9 z-50 rounded-lg p-1 shadow-2xl">
          {answer && (
            <button
              type="button"
              data-testid="instant-answer"
              // mousedown, not click: the input's blur would remove the list first
              onMouseDown={(e) => {
                e.preventDefault();
                void useUI.getState().copyText(answer.copy, tx('Sonuç panoya kopyalandı.'));
              }}
              className="kz-spot flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left hover:bg-wash/[0.08]"
            >
              <span className="min-w-0 truncate font-mono text-sm text-accent">{answer.text}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-ink-faint">{answer.note}</span>
              <span className="telemetry shrink-0 text-ink-faint">{tx('KOPYALA')}</span>
            </button>
          )}
        <ul id="address-suggestions" role="listbox" aria-label={tx('Adres önerileri')}>
          {suggestions.map((s, i) => (
            <li
              key={s.url}
              id={`suggestion-${i}`}
              role="option"
              aria-selected={i === index}
              // mousedown, not click: the input's blur would remove the list first
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setIndex(i)}
              className={`flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 ${i === index ? 'bg-wash/[0.08]' : ''}`}
            >
              <span aria-hidden="true" className="text-ink-faint">
                {s.kind === 'bookmark' ? <StarIcon width={13} height={13} /> : s.kind === 'history' ? <ClockIcon width={13} height={13} /> : <GlobeIcon width={13} height={13} />}
              </span>
              <span className="min-w-0 max-w-[50%] truncate text-[13px]">{s.title}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-faint">{shortUrl(s.url, 80)}</span>
              <span className="telemetry shrink-0 text-ink-faint">{KIND_LABEL[s.kind]}</span>
            </li>
          ))}
        </ul>
        </div>
      )}

      {shieldOpen && <ShieldPopover />}
    </div>
  );
}
