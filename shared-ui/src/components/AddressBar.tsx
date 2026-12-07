import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { siteOf } from '../lib/site';
import { suggest, type Suggestion } from '../lib/suggest';
import { normalizeInput, SEARCH_URL } from '../lib/url';
import { shortUrl } from '../lib/telemetry';
import { ShieldPopover } from './ShieldPopover';
import { ClockIcon, GlobeIcon, ShieldIcon, StarIcon } from './icons';

const PREFETCH_DELAY_MS = 120;
const KIND_LABEL: Record<Suggestion['kind'], string> = { tab: 'SEKMEYE GEÇ', bookmark: 'YER İMİ', history: 'GEÇMİŞ' };

/** The address worth resolving ahead of Enter, or `null` (searches and partial words are not). */
export function prefetchTarget(typed: string, best: Suggestion | undefined): string | null {
  const text = typed.trim().toLowerCase();
  if (text.length < 3) return null;
  if (best && best.url.replace(/^https?:\/\/(www\.)?/, '').toLowerCase().startsWith(text.replace(/^https?:\/\/(www\.)?/, ''))) {
    return best.url;
  }
  const url = normalizeInput(typed);
  return url && !url.startsWith(SEARCH_URL) ? url : null;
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
  const [value, setValue] = useState(tab?.url ?? '');
  const [editing, setEditing] = useState(false);
  const [index, setIndex] = useState(-1);
  const warmed = useRef(new Set<string>());

  useEffect(() => {
    setValue(tab?.url ?? '');
    setEditing(false);
    setIndex(-1);
  }, [tab?.id, tab?.url]);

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
  const open = suggestions.length > 0;
  usePaneSuspend(open, 'suggest'); // the list drops over the page

  // Warm up DNS for the likely destination. Never from a private tab.
  const preconnect = vault?.settings.preconnect && !tab?.isPrivate;
  useEffect(() => {
    if (!editing || !preconnect) return;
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
    void useUI.getState().navigate(tab.id, value);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && open) setIndex((i) => (i + 1) % suggestions.length);
    else if (e.key === 'ArrowUp' && open) setIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    else if (e.key === 'Escape') {
      if (editing) {
        setEditing(false);
        setIndex(-1);
        setValue(tab?.url ?? '');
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
    <div className="relative min-w-0 flex-1">
      <form
        onSubmit={submit}
        role="search"
        className="flex h-8 items-center gap-1 rounded-md border border-line bg-obsidian pl-1 pr-0.5 focus-within:border-line-strong"
      >
        <button
          type="button"
          aria-label="Kalkan denetimi"
          aria-expanded={shieldOpen}
          title="Kalkan denetimi"
          onClick={() => setShieldOpen(!shieldOpen)}
          className={`telemetry flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 ${
            protecting ? 'text-accent hover:bg-accent/10' : 'bg-warn/10 text-warn hover:bg-warn/20'
          }`}
        >
          <ShieldIcon width={13} height={13} />
          {protecting ? 'SHIELD ON' : 'SHIELD OFF'}
          {blockedHere > 0 && <span className="rounded bg-white/10 px-1 text-ink">{blockedHere}</span>}
        </button>
        <span aria-hidden="true" className="h-4 w-px bg-line" />
        <label htmlFor="address-bar" className="sr-only">
          Adres çubuğu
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
          placeholder={tab?.isPrivate ? 'Gizli arama veya adres' : 'Ara veya adres gir'}
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-xs outline-none placeholder:text-ink-faint"
        />
        <button
          type="button"
          aria-label={bookmarked ? 'Yer imini düzenle' : 'Yer imi ekle'}
          aria-pressed={bookmarked}
          title={`${bookmarked ? 'Yer imini düzenle' : 'Yer imi ekle'} (Ctrl+D)`}
          disabled={!tab?.url}
          onClick={() => void useUI.getState().bookmarkCurrent()}
          className={`grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-white/10 disabled:cursor-default disabled:opacity-30 ${
            bookmarked ? 'text-warn' : 'text-ink-dim'
          }`}
        >
          <StarIcon width={14} height={14} fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
      </form>

      {open && (
        <ul
          id="address-suggestions"
          role="listbox"
          aria-label="Adres önerileri"
          className="glass kz-pop absolute inset-x-0 top-9 z-50 rounded-lg p-1 shadow-2xl"
        >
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
              className={`flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 ${i === index ? 'bg-white/[0.08]' : ''}`}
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
      )}

      {shieldOpen && <ShieldPopover />}
    </div>
  );
}
