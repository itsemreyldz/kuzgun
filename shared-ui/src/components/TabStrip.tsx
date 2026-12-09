import { tx, locale } from '../lib/lang';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { hiddenIds, useUI, visibleIds } from '../store';
import { hearing, useHeld } from '../store/audioDebounce';
import { useHoverCard } from '../features/tabs/HoverCard';
import { containerOf, CONTAINERS, openLabel } from '../lib/containers';
import { BOOST_STEP, MAX_VOLUME } from '../lib/volume';
import { spaceTunnel } from '../features/addons/tunnelRoute';
import { useFlip } from '../lib/flip';
import { groupTabs } from '../lib/groups';
import { snoozeChoices } from '../lib/snooze';
import { TAGS, tagOf } from '../lib/tags';
import { hostOf } from '../lib/url';
import type { Tab } from '../lib/types';
import { Menu, type MenuItem } from './Menu';
import { IconButton } from './ui';
import { openTabOverview } from './TabOverview';
import { ClockIcon, CloseIcon, EyeOffIcon, GearIcon, GridIcon, MoonIcon, MuteIcon, PinIcon, PlusIcon, SplitIcon, SyncIcon, VolumeIcon } from './icons';
import { sendTabToDevice } from '../features/mesh/drop';

/** Minutes offered for a tab countdown. */
const COUNTDOWNS = [5, 15, 25, 60];

/** One-letter site mark. Favicons are not fetched: that would be an extra request per site. */
export function monogram(tab: Pick<Tab, 'url' | 'title'>): string {
  const source = hostOf(tab.url).replace(/^www\./, '') || tab.title;
  return (source.trim()[0] ?? '·').toLocaleUpperCase(locale());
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
        className={`grid h-5 w-5 min-w-5 shrink-0 cursor-pointer place-items-center rounded hover:bg-wash/10 ${t.muted ? 'text-warn' : 'text-accent'}`}
      >
        {t.muted ? <MuteIcon width={12} height={12} /> : <VolumeIcon width={12} height={12} />}
      </button>
    </span>
  );
}

export function TabStrip({ vertical = false }: { vertical?: boolean }) {
  const tabs = useUI((s) => s.tabs);
  const hidden = useUI((s) => hiddenIds(s).join(' '));
  const activeId = useUI((s) => s.activeTabId);
  const split = useUI((s) => s.split);
  const around = useUI(spaceTunnel);
  const grouping = useUI((s) => !!s.vault?.data.settings.group_tabs);
  const selectTab = useUI((s) => s.selectTab);
  const closeTab = useUI((s) => s.closeTab);
  const newTab = useUI((s) => s.newTab);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [narrow, setNarrow] = useState(false);
  const hover = useHoverCard(vertical);
  const list = useRef<HTMLDivElement>(null);
  const compact = vertical && narrow;
  useFlip(list);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);

  const openMenu = (e: MouseEvent, id: string) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    // Keyboard-initiated context menus have no pointer position.
    setMenu({ id, x: e.clientX || r.left, y: e.clientY || r.bottom });
  };

  const onKey = (e: KeyboardEvent) => {
    const [back, ahead] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const i = tabs.findIndex((t) => t.id === activeId);
    const to = e.key === ahead ? i + 1 : e.key === back ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    if (!next) return;
    selectTab(next.id);
    list.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  const shown = visibleIds({ split, activeTabId: activeId });
  const target = menu ? tabs.find((t) => t.id === menu.id) : undefined;

  const menuItems = (t: Tab): MenuItem[] => {
    const s = useUI.getState();
    const inSplit = split.enabled && (split.left === t.id || split.right === t.id);
    return [
      { label: t.pinned ? tx('Sabitlemeyi kaldır') : tx('Sekmeyi sabitle'), icon: <PinIcon width={14} height={14} />, run: () => s.togglePin(t.id) },
      ...(/^https?:/i.test(t.url) && !t.isPrivate ? [{ label: tx('Cihaza gönder'), icon: <SyncIcon width={14} height={14} />, run: () => void sendTabToDevice(t.url, t.title) }] : []),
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
      { label: tx('Bu konudaki sekmeleri süpür'), disabled: !t.url || tabs.length < 2, run: () => s.openSweep(t.id) },
      { label: tx('Hızlı Dok’a sabitle'), disabled: !t.url || t.isPrivate, run: () => void s.pinToDock(t.id) },
      { label: tx('Diğer sekmeleri kapat'), disabled: tabs.length < 2, run: () => s.closeOtherTabs(t.id) },
      {
        label: t.url ? tx('Bu sayfayı ayrı hesapla aç') : tx('Ayrı hesapla sekme'),
        items: CONTAINERS.map((c) => ({ label: openLabel(c), checked: t.container === c.id, run: () => void s.newTab({ url: t.url, container: c.id, after: t.id }) })),
      },
      { label: tx('Sekmeyi kapat'), icon: <CloseIcon width={14} height={14} />, hint: 'Ctrl+W', run: () => s.closeTab(t.id) },
    ];
  };

  const edge = vertical ? 'border-b' : 'border-r';

  const renderTab = (t: Tab, groupColor?: string) => {
    const on = t.id === activeId;
    const tag = tagOf(t.tag);
    const iconOnly = compact || (!vertical && t.pinned);
    return (
      <div
        key={t.id}
        role="presentation"
        data-flip={t.id}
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
          if (moved) useUI.getState().moveTab(moved, t.id);
          useUI.getState().setDragTab(null);
        }}
        onContextMenu={(e) => {
          hover.close();
          openMenu(e, t.id);
        }}
        onMouseEnter={(e) => hover.enter(t, e.currentTarget)}
        onMouseLeave={hover.leave}
        onClickCapture={hover.close}
        onAuxClick={(e) => e.button === 1 && !t.pinned && closeTab(t.id)}
        className={`kz-tab kz-spot group flex items-stretch border-line ${edge} ${
          vertical ? 'h-8 shrink-0' : iconOnly ? 'w-10 shrink-0' : 'w-48 min-w-[120px] shrink'
        } ${on ? 'bg-surface' : shown.includes(t.id) ? 'bg-wash/[0.04]' : 'hover:bg-wash/[0.03]'}`}
      >
        <button
          type="button"
          role="tab"
          data-tab={t.id}
          aria-selected={on}
          aria-label={tabLabel(t, !!(t.tunnel || around))}
          tabIndex={on ? 0 : -1}
          onClick={() => selectTab(t.id)}
          className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 focus-visible:-outline-offset-2 ${
            iconOnly ? 'justify-center' : 'pl-2.5 pr-1'
          } text-xs ${on ? 'text-ink' : 'text-ink-dim'} ${t.asleep ? 'opacity-60' : ''}`}
        >
          <span
            aria-hidden="true"
            className={`grid h-4 w-4 shrink-0 place-items-center rounded font-mono text-[10px] font-semibold ${
              t.isPrivate ? 'bg-ghost/20 text-danger-ink' : 'bg-wash/10 text-ink'
            }`}
            style={
              containerOf(t.container)
                ? { boxShadow: `0 0 0 1.5px ${containerOf(t.container)!.color}` }
                : groupColor
                  ? { boxShadow: `inset 0 -2px 0 ${groupColor}` }
                  : undefined
            }
          >
            {t.isPrivate ? <EyeOffIcon width={11} height={11} /> : t.asleep ? <MoonIcon width={11} height={11} /> : t.view ? <GearIcon width={11} height={11} /> : monogram(t)}
          </span>
          {!iconOnly && <span className="truncate">{t.title}</span>}
          {!iconOnly && (t.tunnel || around) && <span aria-hidden="true" className="telemetry shrink-0 text-accent">{tx('TÜNEL')}</span>}
          {!iconOnly && t.alarmAt !== null && <ClockIcon width={11} height={11} className="shrink-0 text-warn" aria-label={tx('Geri sayım sürüyor')} />}
        </button>
        {!iconOnly && <AudioSlot tab={t} />}
        {!iconOnly && !t.pinned && (
          <button
            type="button"
            aria-label={tx('{0} sekmesini kapat', t.title)}
            tabIndex={on ? 0 : -1}
            onClick={() => closeTab(t.id)}
            className={`mr-1 grid h-5 w-5 shrink-0 cursor-pointer place-items-center self-center rounded text-ink-faint hover:bg-wash/10 hover:text-ink focus-visible:opacity-100 ${
              on ? '' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <CloseIcon width={12} height={12} />
          </button>
        )}
        {tag && <span aria-hidden="true" data-tag={tag.id} className="absolute inset-x-0 top-0 h-0.5" style={{ background: tag.color }} />}
        {on && (
          <span
            aria-hidden="true"
            className={`absolute ${vertical ? 'inset-y-0 left-0 w-0.5' : 'inset-x-0 bottom-0 h-px'} ${t.isPrivate ? 'bg-ghost' : 'bg-accent'}`}
          />
        )}
      </div>
    );
  };

  const inStrip = hidden ? tabs.filter((t) => !hidden.split(' ').includes(t.id)) : tabs;
  const rows = grouping ? groupTabs(inStrip) : inStrip.map((tab) => ({ tab }));
  const toggleFold = (site: string) =>
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(site)) next.add(site);
      return next;
    });

  const newButtons = (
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
          <span aria-hidden="true">{narrow ? '»' : '«'}</span>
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
        className={`no-scrollbar flex min-w-0 items-stretch ${vertical ? 'min-h-0 flex-1 flex-col overflow-y-auto' : 'overflow-x-auto'}`}
        data-no-ring
      >
        {rows.map((row) => {
          if ('tab' in row) return renderTab(row.tab);
          const { site, color, tabs: members } = row.group;
          const closed = folded.has(site);
          return [
            <button
              key={`group:${site}`}
              type="button"
              data-flip={`group:${site}`}
              aria-expanded={!closed}
              aria-label={tx('{0} grubu, {1} sekme', site, members.length)}
              title={site}
              onClick={() => toggleFold(site)}
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 border-line px-2 text-[11px] text-ink-dim hover:text-ink ${edge} ${vertical ? 'h-7' : ''}`}
            >
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color }} />
              {!compact && <span className="max-w-24 truncate">{site}</span>}
              <span className="font-mono text-[10px]">{members.length}</span>
            </button>,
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
        <nav aria-label={tx('Dikey sekmeler')} className={`flex shrink-0 flex-col border-r border-line bg-obsidian ${narrow ? 'w-11' : 'w-52'}`}>
          {body}
        </nav>
      ) : (
        body
      )}
      {hover.card}
      {menu && target && (
        <Menu
          label={tx('{0} sekmesi', target.title)}
          at={menu}
          slider={target.url ? { label: tx('Bu sekmenin ses düzeyi'), value: target.volume ?? 100, max: MAX_VOLUME, step: BOOST_STEP, onChange: (v) => useUI.getState().setVolume(target.id, v) } : undefined}
          items={menuItems(target)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
