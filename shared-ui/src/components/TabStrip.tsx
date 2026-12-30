import { readLater } from '../lib/reading';
import { tx, locale } from '../lib/lang';
import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { hiddenIds, useUI, visibleIds } from '../store';
import { hearing, useHeld } from '../store/audioDebounce';
import { useHoverCard } from '../features/tabs/HoverCard';
import { markedItems, useMarks } from '../features/tabs/marks';
import { containerOf, CONTAINERS, openLabel } from '../lib/containers';
import { BOOST_STEP, MAX_VOLUME } from '../lib/volume';
import { spaceTunnel } from '../features/addons/tunnelRoute';
import { toggleRule } from '../features/workspaces/SiteRules';
import { hostKey } from '../lib/site';
import { rowLength, showIn, tabsSliding, useFlip } from '../lib/flip';
import { freshName, groupNames, groupTabs, MAX_GROUP_NAME, type TabGroup } from '../lib/groups';
import { snoozeChoices } from '../lib/snooze';
import { TAGS, tagOf } from '../lib/tags';
import { Emblem } from '../features/brand/Brand';
import type { Tab } from '../lib/types';
import { Menu, type MenuItem } from './Menu';
import { Monogram } from './Monogram';
import { IconButton } from './ui';
import { openTabOverview } from './TabOverview';
import { ActivityIcon, BackIcon, ForwardIcon, ClockIcon, CloseIcon, DownloadIcon, EditIcon, EyeOffIcon, GearIcon, GridIcon, LayersIcon, MoonIcon, MuteIcon, NoteIcon, PinIcon, PlusIcon, SplitIcon, SyncIcon, VolumeIcon, GlobeIcon, RefreshIcon } from './icons';
import { sendTabToDevice } from '../features/mesh/drop';

/** Minutes offered for a tab countdown. */
const COUNTDOWNS = [5, 15, 25, 60];

/** KUZGUN's own pages are known by a picture, not by a letter. */
const VIEW_ICONS: Record<NonNullable<Tab['view']>, typeof ClockIcon> = {
  settings: GearIcon,
  canvas: GridIcon,
  studio: EditIcon,
  health: ActivityIcon,
  history: ClockIcon,
  downloads: DownloadIcon,
};

/** The small tile at the head of a tab: the site's mark, or what kind of tab it is. */
export function TabMark({ t, ring }: { t: Tab; ring?: string }) {
  const style = ring ? { boxShadow: ring } : undefined;
  const box = 'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px]';
  if (!t.isPrivate && !t.asleep && !t.view && t.url) {
    return (
      <span aria-hidden="true" className="flex shrink-0 rounded-[5px]" style={style}>
        <Monogram site={t} className="h-[18px] w-[18px] rounded-[5px] text-[10.5px]" />
      </span>
    );
  }
  const Icon = t.isPrivate ? EyeOffIcon : t.asleep ? MoonIcon : t.view ? VIEW_ICONS[t.view] : null;
  return (
    <span aria-hidden="true" className={`${box} ${t.isPrivate ? 'bg-private/15 text-private' : 'bg-wash/[0.08] text-ink-dim'}`} style={style}>
      {Icon ? <Icon width={12} height={12} /> : <Emblem size={13} />}
    </span>
  );
}

function tabLabel(t: Tab, routed: boolean): string {
  const tag = tagOf(t.tag);
  const box = containerOf(t.container);
  return [t.title, t.pinned && tx('sabitlenmiş'), box && tx('{0} konteyneri', box.label), t.isPrivate && tx('gizli'), routed && tx('tünelli'), tag && tx('{0} etiketi', tag.label), t.asleep && tx('uyuyor')]
    .filter(Boolean)
    .join(', ');
}

/**
 * The speaker (or muted speaker) of a tab. It lives in a slot of fixed width that opens and
 * closes smoothly, and lets go 1.5 s after the sound stops, so the tab beside it does not jump.
 */
function AudioSlot({ tab: t }: { tab: Tab }) {
  const shown = useHeld((s) => hearing(t, s)) || t.muted;
  return (
    <span
      data-testid={`audio-slot-${t.id}`}
      aria-hidden={shown ? undefined : true}
      style={{ width: shown ? 20 : 0, opacity: shown ? 1 : 0 }}
      className="flex shrink-0 self-center overflow-hidden transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
    >
      <button
        type="button"
        tabIndex={shown ? 0 : -1}
        aria-label={t.muted ? tx('{0}: sesi aç', t.title) : tx('{0}: sessize al', t.title)}
        title={t.muted ? tx('Sesi aç') : tx('Sessize al')}
        onClick={() => useUI.getState().toggleMute(t.id)}
        className={`grid h-6 w-6 min-w-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-wash/10 ${t.muted ? 'text-warn' : 'text-accent'}`}
      >
        {t.muted ? <MuteIcon width={12} height={12} /> : <VolumeIcon width={12} height={12} />}
      </button>
    </span>
  );
}

// Keep drag and hover handlers outside the memoized subtree. Language is a
// render input even when the tab object itself has not changed.
const TabContent = memo(function TabContent({ t, on, marked, vertical, iconOnly, routed, groupColor }: {
  t: Tab;
  on: boolean;
  marked: boolean;
  vertical: boolean;
  iconOnly: boolean;
  routed: boolean;
  groupColor: string | undefined;
  language: string;
}) {
  const tag = tagOf(t.tag);
  const box = containerOf(t.container);
  return (
    <>
      <button
        type="button"
        role="tab"
        data-tab={t.id}
        aria-selected={on}
        aria-label={marked ? tx('{0}, seçime eklendi', tabLabel(t, routed)) : tabLabel(t, routed)}
        tabIndex={on ? 0 : -1}
        onClick={() => useUI.getState().selectTab(t.id)}
        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 focus-visible:-outline-offset-2 ${
          iconOnly ? 'justify-center' : 'pl-2.5 pr-1.5'
        } text-xs ${on ? 'text-ink' : 'text-ink-dim'} ${t.asleep ? 'opacity-60' : ''}`}
      >
        <TabMark t={t} ring={box ? `0 0 0 1.5px ${box.color}` : groupColor ? `0 2px 0 ${groupColor}` : undefined} />
        {!iconOnly && <span className="truncate">{t.title}</span>}
        {!iconOnly && routed && <span aria-hidden="true" className="telemetry shrink-0 text-accent">{tx('Tünel')}</span>}
        {!iconOnly && t.alarmAt !== null && <ClockIcon width={11} height={11} className="shrink-0 text-warn" aria-label={tx('Geri sayım sürüyor')} />}
      </button>
      {!iconOnly && <AudioSlot tab={t} />}
      {!iconOnly && !t.pinned && (
        <button
          type="button"
          data-close
          aria-label={tx('{0} sekmesini kapat', t.title)}
          tabIndex={on ? 0 : -1}
          onClick={() => useUI.getState().closeTab(t.id)}
          className={`mr-1 grid h-6 w-6 shrink-0 cursor-pointer place-items-center self-center rounded-full text-ink-faint hover:bg-wash/10 hover:text-ink focus-visible:opacity-100 ${
            on ? '' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <CloseIcon width={12} height={12} />
        </button>
      )}
      {tag && <span aria-hidden="true" data-tag={tag.id} className={`absolute ${vertical ? 'inset-y-1.5 left-0 w-0.5' : 'inset-x-3 top-0 h-0.5'} rounded-full`} style={{ background: tag.color }} />}
    </>
  );
});

/** The head of a group while it is being named. */
function GroupName({ name, onDone }: { name: string; onDone: () => void }) {
  const [value, setValue] = useState(name);
  const given = useRef(false);
  const finish = (keep: boolean) => {
    if (given.current) return;
    given.current = true;
    if (keep) useUI.getState().renameGroup(name, value);
    onDone();
  };
  return (
    <input
      autoFocus
      aria-label={tx('Grubun adı')}
      value={value}
      maxLength={MAX_GROUP_NAME}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        // The arrows move in the text here, not from tab to tab.
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') finish(e.key === 'Enter');
      }}
      className="mx-1 h-6 w-28 shrink-0 self-center rounded border border-line-strong bg-surface px-1.5 text-[11px]"
    />
  );
}

/** The whole of the open tab, not only its name: the key that closes it stands beside the name. */
const openTab = (list: HTMLElement | null) => list?.querySelector('[aria-selected="true"]')?.closest<HTMLElement>('.kz-tab');
function showOpenTab(list: HTMLElement | null): void {
  const tab = openTab(list);
  if (list && tab) showIn(list, tab);
}

/** `oneRow`: beside the address in the single line, where the buttons for new tabs have places of their own. */
export function TabStrip({ vertical = false, oneRow = false }: { vertical?: boolean; oneRow?: boolean }) {
  const tabs = useUI((s) => s.tabs);
  const hidden = useUI((s) => hiddenIds(s).join(' '));
  const activeId = useUI((s) => s.activeTabId);
  const split = useUI((s) => s.split);
  const around = useUI(spaceTunnel);
  const grouping = useUI((s) => !!s.vault?.data.settings.group_tabs);
  const selectTab = useUI((s) => s.selectTab);
  const closeTab = useUI((s) => s.closeTab);
  const newTab = useUI((s) => s.newTab);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; many: boolean } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [narrow, setNarrow] = useState(false);
  const hover = useHoverCard(vertical);
  const list = useRef<HTMLDivElement>(null);
  const dropped = useRef<string | null>(null);
  // While tabs are closed with the pointer they keep their width, so the next one's key comes to where the pointer is.
  const [held, setHeld] = useState<number | null>(null);
  const compact = vertical && narrow;
  // Closing some other tab does not move the strip: the next one must come under the pointer, not the open one.
  const before = useRef({ activeId, count: tabs.length });
  const closedAnother = () => before.current.activeId === activeId && tabs.length < before.current.count;
  // Tabs that do not fit are one press away; asked again when the room or the tabs change.
  const [spilling, setSpilling] = useState(false);
  useEffect(() => {
    const node = list.current;
    if (!oneRow || !node) return;
    const [still, room] = [closedAnother(), node.clientWidth];
    const look = () => {
      setSpilling(rowLength(node) > node.clientWidth + 1);
      if (!still || node.clientWidth !== room) showOpenTab(node);
    };
    const observer = new ResizeObserver(look);
    observer.observe(node);
    // The open tab widens after it was chosen: it is brought into sight again at its full width.
    const open = openTab(node);
    if (open) observer.observe(open);
    look();
    return () => observer.disconnect();
  }, [oneRow, tabs.length, activeId]);
  useFlip(list, dropped);

  useEffect(() => {
    if (!closedAnother()) showOpenTab(list.current);
    before.current = { activeId, count: tabs.length };
  }, [activeId, tabs.length]);

  const openMenu = (e: MouseEvent, id: string) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    // Keyboard-initiated context menus have no pointer position.
    // A tab outside the choice is a new one: the menu is about that tab alone.
    const many = marks.marked.has(id);
    if (!many) marks.clear();
    setMenu({ id, x: e.clientX || r.left, y: e.clientY || r.bottom, many });
  };

  const onKey = (e: KeyboardEvent) => {
    if (marks.key(e, (e.target as HTMLElement).dataset.tab)) return;
    const [back, ahead] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (![ahead, back, 'Home', 'End'].includes(e.key)) return;
    const visible = Array.from(list.current?.querySelectorAll<HTMLElement>('[role="tab"][data-tab]') ?? []);
    const i = visible.findIndex(el => el.dataset.tab === activeId);
    if (i < 0) return;
    const to = e.key === ahead ? i + 1 : e.key === back ? i - 1 : e.key === 'Home' ? 0 : visible.length - 1;
    e.preventDefault();
    const next = visible[(to + visible.length) % visible.length];
    if (!next?.dataset.tab) return;
    if (e.shiftKey) marks.upTo(next.dataset.tab);
    else marks.clear();
    selectTab(next.dataset.tab);
    next.focus();
  };

  const hold = (tab: HTMLElement, id: string) => {
    // The last one has no neighbour that could come under the pointer.
    if (!vertical && tabs.at(-1)?.id !== id) setHeld(tab.offsetWidth);
  };

  const shown = visibleIds({ split, activeTabId: activeId });
  const target = menu ? tabs.find((t) => t.id === menu.id) : undefined;

  const menuItems = (t: Tab): MenuItem[] => {
    const s = useUI.getState();
    const ruleHost = t.isPrivate ? '' : hostKey(t.url);
    const ruled = !!s.vault?.data.settings.site_rules.some((r) => r.host === ruleHost && !r.exempt);
    const inSplit = split.enabled && (split.left === t.id || split.right === t.id);
    return [
      { label: t.pinned ? tx('Sabitlemeyi kaldır') : tx('Sekmeyi sabitle'), icon: <PinIcon width={14} height={14} />, run: () => s.togglePin(t.id) },
      {
        label: inSplit ? tx('Bölünmüş görünümden çıkar') : tx('Yan yana aç'),
        icon: <SplitIcon width={14} height={14} />,
        disabled: !inSplit && tabs.length < 2,
        run: () => (inSplit ? s.toggleSplit() : s.splitWith(t.id, 'right')),
      },
      {
        label: t.muted ? tx('Sesi aç') : tx('Sekmeyi sessize al'),
        icon: t.muted ? <VolumeIcon width={14} height={14} /> : <MuteIcon width={14} height={14} />,
        disabled: !t.url,
        run: () => s.toggleMute(t.id),
      },
      {
        label: tx('Etiket'),
        separated: true,
        items: TAGS.map((tag) => ({
          label: tx('Etiket: {0}', tag.label),
          icon: <span className="h-2.5 w-2.5 rounded-sm" style={{ background: tag.color }} />,
          checked: t.tag === tag.id,
          run: () => s.setTag(t.id, t.tag === tag.id ? null : tag.id),
        })),
      },
      {
        label: tx('Grup'),
        disabled: t.pinned,
        items: [
          { label: tx('Yeni grup'), run: () => s.groupThem([t.id], freshName(tabs, t)) },
          ...groupNames(tabs).map((name) => ({ label: name, checked: t.group === name, run: () => s.groupThem([t.id], name) })),
          { label: tx('Gruptan çıkar'), disabled: !t.group, separated: true, run: () => s.ungroup([t.id]) },
        ],
      },
      {
        label: tx('Sakla veya gönder'),
        icon: <NoteIcon width={14} height={14} />,
        disabled: !/^https?:/i.test(t.url) || t.isPrivate,
        items: [
          { label: tx('Okuma listesine ekle'), icon: <NoteIcon width={14} height={14} />, run: () => void readLater(t) },
          { label: tx('Hızlı Dok’a sabitle'), icon: <PinIcon width={14} height={14} />, run: () => void s.pinToDock(t.id) },
          { label: tx('Cihaza gönder'), icon: <SyncIcon width={14} height={14} />, run: () => void sendTabToDevice(t.url, t.title) },
        ],
      },
      {
        label: tx('Sekmeyi ertele'),
        icon: <ClockIcon width={14} height={14} />,
        disabled: !t.url || t.isPrivate,
        items: snoozeChoices().map((c) => ({ label: c.label, run: () => void s.snooze(t.id, c.at) })),
      },
      {
        label: tx('Geri sayım'),
        items: [
          ...COUNTDOWNS.map((m) => ({ label: tx('{0} dakika sonra öne getir', m), run: () => s.setAlarm(t.id, m) })),
          { label: tx('Geri sayımı durdur'), disabled: t.alarmAt === null, separated: true, run: () => s.setAlarm(t.id, null) },
        ],
      },
      {
        label: tx('Sekmeyi uyut'),
        icon: <MoonIcon width={14} height={14} />,
        separated: true,
        disabled: !t.url || t.asleep || shown.includes(t.id),
        run: () => s.sleepTab(t.id),
      },
      ...(ruleHost
        ? [
            {
              label: tx('Bu site için kural'),
              icon: <GlobeIcon width={14} height={14} />,
              items: [
                { label: tx('Bu siteyi hiç uyutma'), checked: !!s.vault?.data.settings.never_sleep.includes(ruleHost), run: () => s.toggleNeverSleep(ruleHost) },
                { label: tx('Bu siteyi hep burada aç'), checked: ruled, run: () => toggleRule(t) },
              ],
            },
          ]
        : []),
      {
        label: t.url ? tx('Bu sayfayı ayrı hesapla aç') : tx('Ayrı hesapla sekme'),
        items: CONTAINERS.map((c) => ({ label: openLabel(c), checked: t.container === c.id, run: () => void s.newTab({ url: t.url, container: c.id, after: t.id }) })),
      },
      { label: tx('Kapatılan sekmeyi geri aç'), icon: <RefreshIcon width={14} height={14} />, hint: 'Ctrl+Shift+T', separated: true, run: () => s.reopenTab() },
      { label: tx('Bu konudaki sekmeleri süpür'), disabled: !t.url || tabs.length < 2, run: () => s.openSweep(t.id) },
      { label: tx('Diğer sekmeleri kapat'), disabled: tabs.length < 2, run: () => s.closeOtherTabs(t.id) },
      { label: tx('Sekmeyi kapat'), icon: <CloseIcon width={14} height={14} />, hint: 'Ctrl+W', run: () => s.closeTab(t.id) },
    ];
  };

  const edge = vertical ? 'border-b' : 'border-r';

  const renderTab = (t: Tab, groupColor?: string) => {
    const on = t.id === activeId;
    const iconOnly = compact || (!vertical && t.pinned);
    return (
      <div
        key={t.id}
        role="presentation"
        data-flip={t.id}
        data-private={t.isPrivate || undefined}
        data-marked={marks.marked.has(t.id) || undefined}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/kuzgun-tab', t.id);
          e.dataTransfer.effectAllowed = 'move';
          useUI.getState().setDragTab(t.id);
          hover.close();
        }}
        onDragEnd={() => useUI.getState().setDragTab(null)}
        onDragOver={(e) => e.dataTransfer.types.includes('text/kuzgun-tab') && e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const moved = e.dataTransfer.getData('text/kuzgun-tab');
          dropped.current = moved || null;
          if (moved) useUI.getState().moveTab(moved, t.id);
          useUI.getState().setDragTab(null);
        }}
        onContextMenu={(e) => {
          hover.close();
          openMenu(e, t.id);
        }}
        onMouseEnter={(e) => hover.enter(t, e.currentTarget)}
        onMouseLeave={hover.leave}
        onClickCapture={(e) => {
          hover.close();
          if ((e.target as HTMLElement).closest('[data-close]') && e.detail > 0) {
            // The second press of a double click falls on a tab that has only just slid under it.
            if (tabsSliding()) return e.stopPropagation();
            hold(e.currentTarget, t.id);
          }
          // Only a press on the tab itself chooses; its small keys keep their own meaning.
          if ((e.target as HTMLElement).closest('[role="tab"]') && marks.press(e, t.id)) e.stopPropagation();
        }}
        onAuxClick={(e) => {
          if (e.button !== 1 || t.pinned || tabsSliding()) return;
          hold(e.currentTarget, t.id);
          closeTab(t.id);
        }}
        className={`kz-tab kz-spot group flex items-stretch border-line ${edge} ${
          vertical ? 'h-9 shrink-0' : iconOnly ? 'w-10 shrink-0' : `w-[var(--kz-tab,208px)] shrink ${oneRow ? 'min-w-[104px]' : 'min-w-[120px]'}`
        } ${on ? 'kz-selected-tab' : shown.includes(t.id) ? 'bg-wash/[0.04]' : 'hover:bg-wash/[0.05]'}`}
      >
        <TabContent t={t} on={on} marked={marks.marked.has(t.id)} vertical={vertical} iconOnly={iconOnly} routed={!!(t.tunnel || around)} groupColor={groupColor} language={locale()} />
      </div>
    );
  };

  const excluded = hidden ? new Set(hidden.split(' ')) : null;
  const inStrip = excluded ? tabs.filter((t) => !excluded.has(t.id)) : tabs;
  const rows = groupTabs(inStrip, grouping);
  const foldKey = (g: Pick<TabGroup, 'name' | 'own'>) => `${g.own ? 'own ' : ''}${g.name}`;
  const marks = useMarks(
    rows.flatMap((row) => ('tab' in row ? [row.tab.id] : row.group.tabs.filter((t) => !folded.has(foldKey(row.group)) || t.id === activeId).map((t) => t.id))),
    activeId,
  );
  const chosen = tabs.filter((t) => marks.marked.has(t.id));
  const toggleFold = (site: string) =>
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(site)) next.add(site);
      return next;
    });

  const newButtons = oneRow ? (
    spilling && (
      <IconButton label={tx('Tüm sekmeleri göster')} onClick={() => void openTabOverview()} className="px-1.5">
        <GridIcon width={16} height={16} />
        <span className="text-[11px] tabular-nums">{tabs.length}</span>
      </IconButton>
    )
  ) : (
    <div className={`flex shrink-0 items-center gap-0.5 px-1 ${vertical ? 'flex-wrap justify-center border-t border-line py-1' : ''}`}>
      <IconButton label={tx('Yeni sekme')} hint="Ctrl+T" onClick={() => newTab()} className="h-7 min-w-7">
        <PlusIcon width={16} height={16} />
      </IconButton>
      <IconButton label={tx('Tüm sekmeleri göster')} onClick={() => void openTabOverview()} className="h-7 min-w-7">
        <GridIcon width={15} height={15} />
      </IconButton>
      <IconButton label={tx('Yeni gizli sekme')} hint="Ctrl+Shift+N" onClick={() => newTab({ isPrivate: true })} className="h-7 min-w-7">
        <EyeOffIcon width={15} height={15} />
      </IconButton>
      {vertical && (
        <IconButton label={narrow ? tx('Sekme listesini genişlet') : tx('Sekme listesini daralt')} onClick={() => setNarrow(!narrow)} className="h-7 min-w-7">
          {narrow ? <ForwardIcon aria-hidden="true" width={15} /> : <BackIcon aria-hidden="true" width={15} />}
        </IconButton>
      )}
    </div>
  );

  const body = (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={tx('Sekmeler')}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        onKeyDown={onKey}
        onPointerLeave={() => setHeld(null)}
        style={held ? ({ '--kz-tab': `${held}px` } as CSSProperties) : undefined}
        className={`no-scrollbar flex min-w-0 items-stretch ${vertical ? 'min-h-0 flex-1 flex-col overflow-y-auto' : 'overflow-x-auto'}`}
        data-no-ring
      >
        {rows.map((row) => {
          if ('tab' in row) return renderTab(row.tab);
          const { name, own, color, tabs: members } = row.group;
          const key = foldKey(row.group);
          const closed = folded.has(key);
          return [
            renaming === name && own ? (
              <GroupName key={`group:${key}`} name={name} onDone={() => setRenaming(null)} />
            ) : (
            <button
              key={`group:${key}`}
              type="button"
              data-flip={`group:${key}`}
              onContextMenu={(e) => {
                if (!own) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setGroupMenu({ name, x: e.clientX || r.left, y: e.clientY || r.bottom });
              }}
              aria-expanded={!closed}
              aria-label={tx('{0} grubu, {1} sekme', name, members.length)}
              title={name}
              onClick={() => toggleFold(key)}
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 border-line px-2 text-[11px] text-ink-dim hover:text-ink ${edge} ${vertical ? 'h-7' : ''}`}
            >
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color }} />
              {!compact && <span className="max-w-24 truncate">{name}</span>}
              <span className="font-mono text-[10px]">{members.length}</span>
            </button>
            ),
            // A folded group still shows the tab the user is on.
            ...members.filter((t) => !closed || t.id === activeId).map((t) => renderTab(t, color)),
          ];
        })}
      </div>
      {newButtons}
    </>
  );

  return (
    <>
      {vertical ? (
        <nav aria-label={tx('Dikey sekmeler')} className={`kz-rail flex shrink-0 flex-col border-r border-line ${narrow ? 'w-12' : 'w-[var(--kz-rail,224px)]'}`}>
          {body}
        </nav>
      ) : (
        body
      )}
      {hover.card}
      {groupMenu && (
        <Menu
          label={tx('{0} grubu', groupMenu.name)}
          at={groupMenu}
          items={[
            { label: tx('Adını değiştir'), icon: <EditIcon width={14} height={14} />, run: () => setRenaming(groupMenu.name) },
            { label: folded.has(`own ${groupMenu.name}`) ? tx('Genişlet') : tx('Daralt'), run: () => toggleFold(`own ${groupMenu.name}`) },
            { label: tx('Grubu sakla ve kapat'), icon: <LayersIcon width={14} height={14} />, separated: true, disabled: !tabs.some((t) => t.group === groupMenu.name && t.url && !t.isPrivate), run: () => void useUI.getState().archiveGroup(groupMenu.name) },
            { label: tx('Grubu dağıt'), run: () => useUI.getState().ungroup(tabs.filter((t) => t.group === groupMenu.name).map((t) => t.id)) },
          ]}
          onClose={() => setGroupMenu(null)}
        />
      )}
      {menu && target && (
        <Menu
          label={menu.many ? tx('{0} sekme seçili', chosen.length) : tx('{0} sekmesi', target.title)}
          at={menu}
          slider={!menu.many && target.url ? { label: tx('Bu sekmenin ses düzeyi'), value: target.volume ?? 100, max: MAX_VOLUME, step: BOOST_STEP, onChange: (v) => useUI.getState().setVolume(target.id, v) } : undefined}
          items={menu.many ? markedItems(chosen, marks.clear) : menuItems(target)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
