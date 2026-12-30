import { handMoved } from '../lib/useMenuKeys';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { routeOf } from '../features/addons/tunnelRoute';
import { localAnswer, moneyAnswer, moneyQuery, type Answer } from '../lib/answers';
import { bridge } from '../lib/bridge';
import { tx } from '../lib/lang';
import { usePaneSuspend } from '../lib/panes';
import { suggest, type Suggestion } from '../lib/suggest';
import { shortUrl } from '../lib/telemetry';
import type { Rates, Tab } from '../lib/types';
import { hostOf, isSearchUrl, normalizeInput, searchBase } from '../lib/url';
import { pasteChoices, type PasteChoice } from '../lib/pasted';
import { activeTab, publicNetwork, useUI } from '../store';
import { ClockIcon, CopyIcon, GlobeIcon, SearchIcon, StarIcon } from './icons';
import { Monogram } from './Monogram';

// Typing where to go: the same words, answers and keys in the address field and in the middle of a new tab.

/** Only what is typed here opens these: a site can never ask for them. */
const OWN_PAGE = /^kuzgun:\/\/(settings|canvas|studio|health|history|downloads)\/?$/i;

const PREFETCH_DELAY_MS = 120;
const KIND_LABEL: Record<Suggestion['kind'], string> = { get tab() {
    return tx('Sekmeye geç');
  }, get bookmark() {
    return tx('Yer imi');
  }, get history() {
    return tx('Geçmiş');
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
  const allowed = useUI((s) => !!s.vault?.data.settings.daily_rates);
  const [rated, setRated] = useState<{ typed: string; answer: Answer } | null>(null);
  useEffect(() => {
    if (!money || !allowed) return;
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
  }, [money, typed, allowed]);
  if (!local && money && !allowed) return { text: tx('Günlük kuru göster'), copy: '', note: tx('Herkese açık kur listesi Merkez Bankası’ndan (TCMB) alınır; yazdığınız gönderilmez.'), asks: true };
  return local ?? (money && rated?.typed === typed ? rated.answer : null);
}

function mayPrefetch(s: ReturnType<typeof useUI.getState>) {
  const current = activeTab(s);
  const settings = s.vault?.data.settings;
  return !!current && s.phase === 'unlocked' && !s.ghost && !current.isPrivate && !!settings?.preconnect &&
    !settings.dpi_optimize && !routeOf(s, current) && !publicNetwork(s);
}

const NO_TABS: Tab[] = [];
const NO_CHOICES: PasteChoice[] = [];
const PASTE_LABEL: Record<PasteChoice['kind'], string> = { get open() {
    return tx('Adresi aç');
  }, get search() {
    return tx('Bu metni ara');
  }, get clean() {
    return tx('Temiz bağlantıyı kopyala');
  } };

/** What a field of this kind holds and offers. `address` is what it shows while nobody types. */
export function useOmni(input: RefObject<HTMLInputElement | null>, address: string) {
  const tab = useUI(activeTab);
  const vault = useUI((s) => s.vault?.data);
  const [value, setValue] = useState(address);
  const [editing, setEditing] = useState(false);
  // Only while somebody types: a page must not be drawn again because another tab got its title.
  const tabs = useUI((s) => (editing ? s.tabs : NO_TABS));
  const [index, setIndex] = useState(-1);
  // Only what the user pastes here, only until the field is left.
  const [pasted, setPasted] = useState('');
  const warmed = useRef<string | null>(null);

  useEffect(() => {
    setValue(address);
    setEditing(false);
    setIndex(-1);
  }, [tab?.id, address]);

  const suggestions = useMemo(
    () =>
      editing && vault
        ? suggest(value, { tabs: tab?.isPrivate ? tabs : tabs.filter((t) => !t.isPrivate), bookmarks: vault.bookmarks, history: vault.history, currentTabId: tab?.id })
        : [],
    [editing, value, tabs, vault, tab?.id, tab?.isPrivate],
  );
  const answer = useAnswer(editing ? value : '');
  const choices = useMemo(() => (editing && pasted && value.trim() === pasted ? pasteChoices(pasted, !!vault?.settings.search_cockpit) : NO_CHOICES), [editing, pasted, value, vault?.settings.search_cockpit]);
  // The choices for pasted text come first; the arrows go through both.
  const lines = choices.length + suggestions.length;
  /** What Enter does with the words as they stand: said in the list, chosen until another line is. */
  const plain = useMemo(() => {
    const url = editing && !choices.length ? normalizeInput(value, searchBase(!!vault?.settings.search_cockpit)) : null;
    if (!url || OWN_PAGE.test(value.trim())) return null;
    return isSearchUrl(url) ? { search: true, words: value.trim(), where: hostOf(url).startsWith('duck') ? 'DuckDuckGo' : 'Google' } : { search: false, words: hostOf(url), where: '' };
  }, [editing, choices.length, value, vault?.settings.search_cockpit]);
  const open = lines > 0 || !!answer || !!plain;
  usePaneSuspend(open, 'suggest'); // the list drops over the page

  // Warm up DNS for the likely destination. Never from a private tab.
  const preconnect = useUI(mayPrefetch);
  useEffect(() => {
    if (!editing || !preconnect || !tab?.id) {
      warmed.current = null;
      return;
    }
    const url = prefetchTarget(value, suggestions[0]);
    if (!url || !URL.canParse(url)) return;
    const { origin, protocol } = new URL(url);
    if ((protocol !== 'http:' && protocol !== 'https:') || warmed.current === origin) return;
    const pane = tab.id;
    const id = window.setTimeout(() => {
      const state = useUI.getState();
      if (state.activeTabId !== pane || !mayPrefetch(state)) return;
      warmed.current = origin;
      void bridge.netPrefetch(origin, pane).catch(() => {});
    }, PREFETCH_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [value, editing, preconnect, suggestions, tab?.id]);

  const rest = () => {
    setPasted('');
    setEditing(false);
    setIndex(-1);
  };
  const done = () => {
    rest();
    input.current?.blur();
  };
  const choose = (s: Suggestion) => {
    done();
    if (!tab) return;
    if (s.kind === 'tab' && s.tabId) useUI.getState().selectTab(s.tabId);
    else void useUI.getState().navigate(tab.id, s.url);
  };
  const take = ({ kind, url }: PasteChoice) => {
    done();
    if (kind === 'clean') void useUI.getState().copyClean(url);
    else if (tab) void useUI.getState().navigate(tab.id, url);
  };
  /** Enter: the marked line, else what was typed. */
  const go = () => {
    const choice = choices[index];
    if (choice) return take(choice);
    const picked = suggestions[index - choices.length];
    if (picked) return choose(picked);
    if (!tab || !value.trim()) return;
    done();
    // Only what is typed here opens KUZGUN's own pages: a site can never ask for them.
    const own = OWN_PAGE.exec(value.trim())?.[1]?.toLowerCase();
    if (own) {
      const s = useUI.getState();
      return { settings: s.openSettings, canvas: s.openCanvas, studio: s.openStudio, health: s.openHealth, history: s.openHistory, downloads: s.openDownloads }[own as 'health']();
    }
    void useUI.getState().navigate(tab.id, value);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Past either end the choice comes back to what was typed (-1).
    if (e.key === 'ArrowDown' && lines) setIndex((i) => (i + 1 < lines ? i + 1 : plain ? -1 : 0));
    else if (e.key === 'ArrowUp' && lines) setIndex((i) => (i > 0 ? i - 1 : i === 0 && plain ? -1 : lines - 1));
    else if (e.key === 'Escape') {
      if (editing) {
        rest();
        setValue(address);
        requestAnimationFrame(() => input.current?.select());
      }
    } else return;
    e.preventDefault();
  };

  return {
    open,
    answer,
    choices,
    take,
    plain,
    suggestions,
    index,
    setIndex,
    choose,
    go,
    field: {
      ref: input,
      role: 'combobox',
      'aria-expanded': open,
      'aria-autocomplete': 'list',
      value,
      onChange: (e: { target: { value: string } }) => {
        setValue(e.target.value);
        setEditing(true);
        setIndex(-1);
      },
      onPaste: (e: ClipboardEvent<HTMLInputElement>) => setPasted(e.clipboardData.getData('text').replace(/[\r\n]+/g, '').trim()),
      onBlur: rest,
      onKeyDown,
      autoComplete: 'off',
      spellCheck: false,
    } as const,
  };
}

/** The lines under the field. `name` keeps the ids of two fields apart. */
export function OmniList({ omni, name, className }: { omni: ReturnType<typeof useOmni>; name: string; className: string }) {
  const { answer, choices, take, plain, suggestions, index, setIndex, choose, go } = omni;
  if (!omni.open) return null;
  return (
    <div className={`glass kz-suggest kz-drop absolute inset-x-0 z-50 p-1.5 text-left ${className}`}>
      {answer && (
        <button
          type="button"
          data-testid="instant-answer"
          // mousedown, not click: the input's blur would remove the list first
          onMouseDown={(e) => {
            e.preventDefault();
            const ui = useUI.getState();
            const settings = ui.vault?.data.settings;
            if (answer.asks) void (settings && ui.saveSettings({ ...settings, daily_rates: true }));
            else if (answer.copy) void ui.copyText(answer.copy, tx('Sonuç panoya kopyalandı.'));
          }}
          className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left hover:bg-wash/[0.08]"
        >
          <span className="min-w-0 truncate text-sm font-semibold text-accent">{answer.text}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-ink-faint">{answer.note}</span>
          <span className="telemetry shrink-0 text-ink-faint">{answer.asks ? tx('İzin ver') : answer.copy ? tx('Kopyala') : ''}</span>
        </button>
      )}
      <ul id={`${name}-suggestions`} role="listbox" aria-label={tx('Adres önerileri')}>
        {plain && (
          <li
            role="option"
            data-testid="typed-line"
            aria-selected={index < 0}
            onMouseDown={(e) => {
              e.preventDefault();
              go();
            }}
            // A pointer at rest where the list opens chooses nothing: only one that moves does.
            onMouseMove={(e) => index !== -1 && handMoved(e) && setIndex(-1)}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 ${index < 0 ? 'bg-wash/[0.08]' : ''}`}
          >
            <span className="grid h-[18px] w-[18px] shrink-0 place-items-center text-ink-dim">{plain.search ? <SearchIcon width={14} height={14} /> : <GlobeIcon width={14} height={14} />}</span>
            <span className="min-w-0 flex-1 truncate text-[13px]">{plain.words}</span>
            <span className="telemetry shrink-0 text-ink-dim">{plain.search ? tx('{0} ile ara', plain.where) : tx('Adresi aç')}</span>
          </li>
        )}
        {choices.map((c, i) => (
          <li
            key={c.kind + c.url}
            id={`${name}-suggestion-${i}`}
            role="option"
            aria-selected={i === index}
            onMouseDown={(e) => {
              e.preventDefault();
              take(c);
            }}
            onMouseMove={(e) => index !== i && handMoved(e) && setIndex(i)}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 ${i === index ? 'bg-wash/[0.08]' : ''}`}
          >
            <span className="grid h-[18px] w-[18px] shrink-0 place-items-center text-ink-dim">
              {c.kind === 'clean' ? <CopyIcon width={14} height={14} /> : c.kind === 'search' ? <SearchIcon width={14} height={14} /> : <GlobeIcon width={14} height={14} />}
            </span>
            <span className="shrink-0 text-[13px]">{PASTE_LABEL[c.kind]}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-ink-faint">{c.shown}</span>
            <span className="telemetry shrink-0 text-ink-faint">{tx('Yapıştırılan')}</span>
          </li>
        ))}
        {suggestions.map((s, at) => {
          const i = at + choices.length;
          return (
          <li
            key={s.url}
            id={`${name}-suggestion-${i}`}
            role="option"
            aria-selected={i === index}
            // mousedown, not click: the input's blur would remove the list first
            onMouseDown={(e) => {
              e.preventDefault();
              choose(s);
            }}
            onMouseMove={(e) => index !== i && handMoved(e) && setIndex(i)}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 ${i === index ? 'bg-wash/[0.08]' : ''}`}
          >
            <Monogram site={s} className="h-[18px] w-[18px] rounded-[5px] text-[10.5px]" />
            <span className="min-w-0 max-w-[50%] truncate text-[13px]">{s.title}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-ink-faint">{shortUrl(s.url, 80)}</span>
            <span className="telemetry flex shrink-0 items-center gap-1.5 text-ink-faint">
              {s.kind === 'bookmark' ? <StarIcon width={12} height={12} /> : s.kind === 'history' ? <ClockIcon width={12} height={12} /> : <GlobeIcon width={12} height={12} />}
              {KIND_LABEL[s.kind]}
            </span>
          </li>
          );
        })}
      </ul>
    </div>
  );
}
