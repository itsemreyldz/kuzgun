import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { useUI } from '../store';
import { bridge, toCmdError, windowControls } from '../lib/bridge';
import { GhostModeSwitch } from './GhostModeSwitch';
import { openRing } from './RadialCommandRing';
import { BorderBeam, DynamicIsland, type IslandNote } from './fx';
import { IconButton, Telemetry } from './ui';
import {
  BackIcon,
  CloseIcon,
  EyeIcon,
  ForwardIcon,
  LockIcon,
  MaximizeIcon,
  MinimizeIcon,
  PaletteIcon,
  PlusIcon,
  RefreshIcon,
  RestoreIcon,
  RingIcon,
  ShieldIcon,
  SparkIcon,
  SplitIcon,
} from './icons';

/** Height of the drag strip (title row). The command deck below it sizes itself. */
const STRIP = 'h-10';

// ───────────────────────────── Dynamic Island host ─────────────────────────────

/** Turns shield / summary / update store changes into one island note at a time. */
function IslandHost() {
  const blocked = useUI((s) => s.stats?.blocked_total ?? null);
  const summary = useUI((s) => s.summary);
  const update = useUI((s) => s.update);
  const installUpdate = useUI((s) => s.installUpdate);
  const [note, setNote] = useState<IslandNote | null>(null);
  const timer = useRef<number | null>(null);
  const prevBlocked = useRef<number | null>(null);

  const show = useCallback((n: IslandNote, ms?: number) => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = ms ? window.setTimeout(() => setNote(null), ms) : null;
    setNote(n);
  }, []);
  useEffect(() => () => void (timer.current != null && window.clearTimeout(timer.current)), []);

  // Shield: announce what was stopped since the last poll (the first value is only a baseline).
  useEffect(() => {
    const before = prevBlocked.current;
    prevBlocked.current = blocked;
    if (blocked == null || before == null || blocked <= before) return;
    show(
      {
        id: 'shield',
        tone: 'shield',
        icon: <ShieldIcon width={16} height={16} />,
        title: `+${blocked - before} ENGELLENDİ`,
        detail: `${blocked} TOPLAM`,
      },
      3500,
    );
  }, [blocked, show]);

  // Summary: working → done / failed.
  useEffect(() => {
    if (summary.status === 'loading') {
      show({ id: 'summary', tone: 'info', icon: <SparkIcon width={16} height={16} />, title: 'ÖZETLENİYOR', detail: 'CİHAZDA', busy: true });
    } else if (summary.status === 'done') {
      show(
        {
          id: 'summary',
          tone: 'shield',
          icon: <SparkIcon width={16} height={16} />,
          title: 'ÖZET HAZIR',
          detail: `${summary.result?.sentences.length ?? 0} CÜMLE`,
        },
        4000,
      );
    } else if (summary.status === 'error') {
      show({ id: 'summary', tone: 'warn', icon: <SparkIcon width={16} height={16} />, title: 'ÖZET ALINAMADI' }, 4500);
    } else {
      setNote((n) => (n?.id === 'summary' ? null : n));
    }
  }, [summary.status, summary.result, show]);

  // Updates: a signed build is ready.
  const version = update?.version ?? null;
  useEffect(() => {
    if (!version) return;
    show(
      {
        id: 'update',
        tone: 'shield',
        icon: <RefreshIcon width={16} height={16} />,
        title: 'GÜNCELLEME HAZIR',
        detail: `v${version}`,
        action: { label: 'YÜKLE', onClick: () => void installUpdate() },
      },
      9000,
    );
  }, [version, installUpdate, show]);

  return <DynamicIsland note={note} onDismiss={() => setNote(null)} />;
}

// ───────────────────────────── window controls ─────────────────────────────

function WindowControls() {
  const [maxed, setMaxed] = useState(false);

  useEffect(() => {
    let alive = true;
    let off: () => void = () => {};
    const sync = () => void windowControls.isMaximized().then((m) => alive && setMaxed(m));
    sync();
    void windowControls.onResized(sync).then((un) => (alive ? (off = un) : un()));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const base =
    'grid w-12 cursor-pointer place-items-center text-ink-dim transition-colors duration-150 focus-visible:-outline-offset-2';
  return (
    <div className="flex items-stretch" role="group" aria-label="Pencere denetimleri">
      <button type="button" aria-label="Küçült" title="Küçült" onClick={() => void windowControls.minimize()} className={`${base} hover:bg-white/10 hover:text-ink`}>
        <MinimizeIcon width={18} height={18} />
      </button>
      <button
        type="button"
        aria-label={maxed ? 'Eski boyuta getir' : 'Büyüt'}
        title={maxed ? 'Eski boyuta getir' : 'Büyüt'}
        onClick={() => void windowControls.toggleMaximize()}
        className={`${base} hover:bg-white/10 hover:text-ink`}
      >
        {maxed ? <RestoreIcon width={18} height={18} /> : <MaximizeIcon width={18} height={18} />}
      </button>
      <button
        type="button"
        aria-label="Pencereyi kapat"
        title="Pencereyi kapat"
        onClick={() => void windowControls.close()}
        className={`${base} hover:bg-ghost hover:text-black`}
      >
        <CloseIcon width={18} height={18} />
      </button>
    </div>
  );
}

// ───────────────────────────── cockpit ─────────────────────────────

/**
 * The frameless Liquid Obsidian cockpit. Row 1 is the drag strip (emblem · tabs · window controls);
 * row 2 is one glass command deck (navigation · address capsule · tools).
 * Everything here lives in HTML above the native page webviews, so nothing can be covered by them.
 */
export function TopBar() {
  const tabs = useUI((s) => s.tabs);
  const activeId = useUI((s) => s.activeTabId);
  const xray = useUI((s) => s.xray);
  const split = useUI((s) => s.split);
  const shieldOn = useUI((s) => s.stats?.enabled !== false);
  const selectTab = useUI((s) => s.selectTab);
  const closeTab = useUI((s) => s.closeTab);
  const newTab = useUI((s) => s.newTab);
  const navigate = useUI((s) => s.navigate);
  const toggleXray = useUI((s) => s.toggleXray);
  const setSplit = useUI((s) => s.setSplit);
  const setThemeOpen = useUI((s) => s.setThemeOpen);
  const summarize = useUI((s) => s.summarize);
  const lock = useUI((s) => s.lock);
  const showToast = useUI((s) => s.showToast);

  const active = tabs.find((t) => t.id === activeId);
  const [address, setAddress] = useState('');
  useEffect(() => setAddress(active?.url ?? ''), [active?.id, active?.url]);
  const [tabStrip] = useAutoAnimate<HTMLDivElement>({ duration: 180, easing: 'ease-out' });

  const go = (e: FormEvent) => {
    e.preventDefault();
    if (active) void navigate(active.id, address);
  };

  const history = async (action: 'back' | 'forward' | 'reload') => {
    if (!active?.url) return;
    try {
      await bridge.paneHistory(active.id, action);
    } catch (e) {
      showToast(toCmdError(e).message);
    }
  };
  const hasPage = Boolean(active?.url);

  return (
    <header className="relative z-30 flex flex-col border-b border-line bg-black">
      {/* Row 1 — drag strip */}
      <div data-tauri-drag-region className={`flex ${STRIP} items-stretch`}>
        <div data-tauri-drag-region className="flex shrink-0 items-center gap-2.5 pl-3 pr-5">
          <img
            src="/kuzgun-icon.svg"
            alt=""
            width={22}
            height={22}
            draggable={false}
            className="pointer-events-none drop-shadow-[0_0_8px_var(--kz-accent)]"
          />
          <span className="telemetry pointer-events-none font-semibold tracking-[0.22em] text-ink">
            KUZGUN <span className="text-accent">OS</span>
          </span>
        </div>

        <div ref={tabStrip} role="tablist" aria-label="Sekmeler" data-tauri-drag-region className="flex min-w-0 flex-1 items-stretch gap-0.5">
          {tabs.map((t) => {
            const on = t.id === activeId;
            return (
              <div
                key={t.id}
                role="presentation"
                className={`group relative flex min-w-[76px] max-w-[210px] flex-1 items-stretch rounded-t-lg transition-colors duration-150 ${
                  on ? 'bg-gradient-to-b from-white/[0.08] to-transparent' : 'hover:bg-white/[0.04]'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => selectTab(t.id)}
                  className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 pl-3 pr-1 text-sm ${on ? 'text-ink' : 'text-ink-dim'}`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${t.isPrivate ? 'bg-ghost' : 'bg-accent'}`}
                    aria-label={t.isPrivate ? 'Gizli sekme' : undefined}
                    role={t.isPrivate ? 'img' : undefined}
                  />
                  <span className="truncate">{t.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={`${t.title} sekmesini kapat`}
                  onClick={() => closeTab(t.id)}
                  className={`grid min-w-8 cursor-pointer place-items-center text-ink-dim hover:text-ink focus-visible:opacity-100 ${
                    on ? '' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <CloseIcon width={14} height={14} />
                </button>
                {on && (
                  <motion.span
                    layoutId="kz-tab-underline"
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full"
                    style={{
                      background: t.isPrivate ? 'var(--kz-ghost)' : 'var(--kz-accent)',
                      boxShadow: `0 0 10px 1px ${t.isPrivate ? 'var(--kz-ghost)' : 'var(--kz-accent)'}`,
                    }}
                    transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.8 }}
                  />
                )}
              </div>
            );
          })}
          <div className="flex shrink-0 items-center">
            <IconButton label="Yeni sekme" onClick={() => newTab()} className="min-h-9 min-w-9">
              <PlusIcon />
            </IconButton>
            <IconButton label="Yeni gizli sekme" onClick={() => newTab({ isPrivate: true })} tone="ghost" className="min-h-9 min-w-9">
              <PlusIcon />
            </IconButton>
          </div>
        </div>

        <WindowControls />
      </div>

      {/* Row 2 — one-piece glass command deck */}
      <div className="glass mx-2 mb-2 flex items-center gap-1.5 rounded-2xl p-1">
        <div className="flex items-center" role="group" aria-label="Gezinme">
          <IconButton label="Geri" disabled={!hasPage} onClick={() => void history('back')}>
            <BackIcon />
          </IconButton>
          <IconButton label="İleri" disabled={!hasPage} onClick={() => void history('forward')}>
            <ForwardIcon />
          </IconButton>
          <IconButton label="Yenile" disabled={!hasPage} onClick={() => void history('reload')}>
            <RefreshIcon />
          </IconButton>
        </div>

        <form onSubmit={go} className="relative flex min-w-0 flex-1 items-center rounded-xl bg-black/60" role="search">
          <BorderBeam size={110} duration={7} colorFrom="var(--kz-accent)" colorTo="var(--kz-ghost)" />
          <BorderBeam size={70} duration={7} delay={3.5} colorFrom="var(--kz-ghost)" colorTo="var(--kz-accent)" reverse />
          <span
            className={`telemetry ml-2 flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 ${
              shieldOn ? 'border-accent/40 bg-accent/10 text-accent' : 'border-ghost/50 bg-ghost/10 text-ghost'
            }`}
          >
            <ShieldIcon width={14} height={14} />
            {shieldOn ? 'SHIELD ON' : 'SHIELD OFF'}
          </span>
          <label htmlFor="address-bar" className="sr-only">
            Adres çubuğu
          </label>
          <input
            id="address-bar"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="Ara veya adres gir"
            autoComplete="off"
            spellCheck={false}
            className="min-h-11 min-w-0 flex-1 bg-transparent px-3 font-mono text-sm placeholder:text-ink-dim/70"
          />
        </form>

        <div className="flex items-center gap-0.5">
          <IconButton label="Sayfayı özetle" onClick={() => void summarize()}>
            <SparkIcon />
          </IconButton>
          <IconButton label="X-Ray aç/kapat" pressed={xray} onClick={toggleXray}>
            <EyeIcon />
          </IconButton>
          <IconButton
            label="Bölünmüş görünüm"
            pressed={split.enabled}
            disabled={tabs.length < 2 && !split.enabled}
            onClick={() => setSplit({ enabled: !split.enabled })}
          >
            <SplitIcon />
          </IconButton>
          <IconButton label="Komut halkası" onClick={() => openRing()}>
            <RingIcon />
          </IconButton>
          <IconButton label="Tema Stüdyosu" onClick={() => setThemeOpen(true)}>
            <PaletteIcon />
          </IconButton>
          <IconButton label="Kasayı kilitle" onClick={() => void lock()}>
            <LockIcon />
          </IconButton>
        </div>
        <GhostModeSwitch />
      </div>

      <IslandHost />
    </header>
  );
}

/** Monospace telemetry strip along the bottom edge. */
export function StatusBar() {
  const stats = useUI((s) => s.stats);
  const info = useUI((s) => s.info);
  return (
    <footer className="glass relative z-30 flex min-h-9 items-center justify-between gap-4 rounded-none border-x-0 border-b-0 px-3">
      <Telemetry seed={info?.data_dir ?? 'kuzgun'} blocked={stats?.blocked_total ?? 0} active />
      <p className="telemetry hidden text-ink-dim sm:block">
        {stats?.enabled === false ? 'KALKAN KAPALI' : '0 LEAKS'}
        {info?.portable ? ' • PORTABLE' : ''}
        {info?.version ? ` • v${info.version}` : ''}
      </p>
    </footer>
  );
}
