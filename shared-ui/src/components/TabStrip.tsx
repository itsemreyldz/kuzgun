import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useUI, visibleIds } from '../store';
import { TAGS, tagOf } from '../lib/tags';
import { hostOf } from '../lib/url';
import type { Tab } from '../lib/types';
import { Menu, type MenuItem } from './Menu';
import { IconButton } from './ui';
import { CloseIcon, EyeOffIcon, MoonIcon, PinIcon, PlusIcon } from './icons';

/** One-letter site mark. Favicons are not fetched: that would be an extra request per site. */
export function monogram(tab: Pick<Tab, 'url' | 'title'>): string {
  const source = hostOf(tab.url).replace(/^www\./, '') || tab.title;
  return (source.trim()[0] ?? '·').toLocaleUpperCase('tr-TR');
}

function tabLabel(t: Tab): string {
  const tag = tagOf(t.tag);
  return [t.title, t.pinned && 'sabitlenmiş', t.isPrivate && 'gizli', tag && `${tag.label} etiketi`, t.asleep && 'uyuyor']
    .filter(Boolean)
    .join(', ');
}

export function TabStrip() {
  const tabs = useUI((s) => s.tabs);
  const activeId = useUI((s) => s.activeTabId);
  const split = useUI((s) => s.split);
  const selectTab = useUI((s) => s.selectTab);
  const closeTab = useUI((s) => s.closeTab);
  const newTab = useUI((s) => s.newTab);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);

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
    const i = tabs.findIndex((t) => t.id === activeId);
    const to =
      e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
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
    return [
      { label: t.pinned ? 'Sabitlemeyi kaldır' : 'Sekmeyi sabitle', icon: <PinIcon width={14} height={14} />, run: () => s.togglePin(t.id) },
      ...TAGS.map((tag, i) => ({
        label: `Etiket: ${tag.label}`,
        icon: <span className="h-2.5 w-2.5 rounded-sm" style={{ background: tag.color }} />,
        checked: t.tag === tag.id,
        separated: i === 0,
        run: () => s.setTag(t.id, t.tag === tag.id ? null : tag.id),
      })),
      {
        label: 'Sekmeyi uyut',
        icon: <MoonIcon width={14} height={14} />,
        separated: true,
        disabled: !t.url || t.asleep || shown.includes(t.id),
        run: () => s.sleepTab(t.id),
      },
      { label: 'Diğer sekmeleri kapat', disabled: tabs.length < 2, run: () => s.closeOtherTabs(t.id) },
      { label: 'Sekmeyi kapat', icon: <CloseIcon width={14} height={14} />, hint: 'Ctrl+W', run: () => s.closeTab(t.id) },
    ];
  };

  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label="Sekmeler"
        onKeyDown={onKey}
        className="no-scrollbar flex min-w-0 items-stretch overflow-x-auto"
        data-no-ring
      >
        {tabs.map((t) => {
          const on = t.id === activeId;
          const tag = tagOf(t.tag);
          return (
            <div
              key={t.id}
              role="presentation"
              onContextMenu={(e) => openMenu(e, t.id)}
              onAuxClick={(e) => e.button === 1 && !t.pinned && closeTab(t.id)}
              className={`group relative flex items-stretch border-r border-line ${
                t.pinned ? 'w-10 shrink-0' : 'w-48 min-w-24 shrink'
              } ${on ? 'bg-surface' : shown.includes(t.id) ? 'bg-white/[0.04]' : 'hover:bg-white/[0.03]'}`}
            >
              <button
                type="button"
                role="tab"
                data-tab={t.id}
                aria-selected={on}
                aria-label={tabLabel(t)}
                tabIndex={on ? 0 : -1}
                title={t.title}
                onClick={() => selectTab(t.id)}
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 focus-visible:-outline-offset-2 ${
                  t.pinned ? 'justify-center' : 'pl-2.5 pr-1'
                } text-xs ${on ? 'text-ink' : 'text-ink-dim'} ${t.asleep ? 'opacity-60' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`grid h-4 w-4 shrink-0 place-items-center rounded font-mono text-[10px] font-semibold ${
                    t.isPrivate ? 'bg-ghost/20 text-danger-ink' : 'bg-white/10 text-ink'
                  }`}
                >
                  {t.isPrivate ? <EyeOffIcon width={11} height={11} /> : t.asleep ? <MoonIcon width={11} height={11} /> : monogram(t)}
                </span>
                {!t.pinned && <span className="truncate">{t.title}</span>}
              </button>
              {!t.pinned && (
                <button
                  type="button"
                  aria-label={`${t.title} sekmesini kapat`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => closeTab(t.id)}
                  className={`mr-1 grid h-5 w-5 shrink-0 cursor-pointer place-items-center self-center rounded text-ink-faint hover:bg-white/10 hover:text-ink focus-visible:opacity-100 ${
                    on ? '' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <CloseIcon width={12} height={12} />
                </button>
              )}
              {tag && <span aria-hidden="true" data-tag={tag.id} className="absolute inset-x-0 top-0 h-0.5" style={{ background: tag.color }} />}
              {on && <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-px ${t.isPrivate ? 'bg-ghost' : 'bg-accent'}`} />}
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 px-1">
        <IconButton label="Yeni sekme" hint="Ctrl+T" onClick={() => newTab()} className="h-7 min-w-7">
          <PlusIcon width={16} height={16} />
        </IconButton>
        <IconButton label="Yeni gizli sekme" hint="Ctrl+Shift+N" onClick={() => newTab({ isPrivate: true })} className="h-7 min-w-7">
          <EyeOffIcon width={15} height={15} />
        </IconButton>
      </div>

      {menu && target && (
        <Menu label={`${target.title} sekmesi`} at={menu} items={menuItems(target)} onClose={() => setMenu(null)} />
      )}
    </>
  );
}
