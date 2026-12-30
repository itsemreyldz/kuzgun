// What each command of lib/actionList.ts does, its icon, and whether it is on.
import type { SVGProps } from 'react';
import {
  ActivityIcon, AlertIcon, ClockIcon, CopyIcon, DownloadIcon, EraserIcon, EyeIcon, EyeOffIcon, FingerprintIcon, FolderIcon, GamepadIcon, GearIcon, GridIcon, KeyIcon,
  LayersIcon, LockIcon, MaximizeIcon, MiniIcon, MinimizeIcon, MoonIcon, NoteIcon, PaletteIcon, PipIcon, PlusIcon, PuzzleIcon, QrIcon, RefreshIcon, RingIcon, ScanIcon, SearchIcon, ShieldIcon, SparkIcon, SplitIcon, StarIcon,
  MuteIcon, SyncIcon, TrashIcon, UserIcon, VolumeIcon,
} from '../../components/icons';
import { openTabOverview } from '../../components/TabOverview';
import { ACTIONS, isAction, type ActionId } from '../../lib/actionList';
import { bookmarksBarOn } from '../../lib/bookmarksBar';
import { tx } from '../../lib/lang';
import { openRing } from '../../lib/radial';
import { endGuest, startGuest } from '../usage/guest';
import { activeTab, useUI } from '../../store';
import type { Panel, UIState } from '../../store/types';

interface Runner {
  icon: (props: SVGProps<SVGSVGElement>) => React.JSX.Element;
  run: (s: UIState) => unknown;
  /** Only for what stays on: a menu shows it with a tick. */
  on?: (s: UIState) => boolean;
  /** The side panel it opens; its toolbar button closes it again. */
  panel?: Panel;
}

const panel = (icon: Runner['icon'], id: Panel): Runner => ({ icon, panel: id, run: (s) => s.setPanel(id) });

/** The owner's own; a guest session has none of it. */
const OWNERS = new Set<ActionId>(['guest', 'sync', 'extensions', 'import', 'updates']);

const RUNNERS: Record<ActionId, Runner> = {
  new_tab: { icon: PlusIcon, run: (s) => s.runShortcut('new_tab') },
  private: { icon: EyeOffIcon, run: (s) => s.newTab({ isPrivate: true }) },
  guest: { icon: UserIcon, run: (s) => startGuest(s) },
  reopen: { icon: RefreshIcon, run: (s) => s.reopenTab() },
  overview: { icon: GridIcon, run: () => openTabOverview() },
  bookmarks: panel(StarIcon, 'bookmarks'),
  history: { icon: ClockIcon, run: (s) => s.openHistory() },
  downloads: { icon: DownloadIcon, run: (s) => s.openDownloads() },
  sessions: panel(LayersIcon, 'sessions'),
  duplicates: { icon: CopyIcon, run: (s) => s.openTool({ kind: 'duplicates' }) },
  passwords: panel(KeyIcon, 'passwords'),
  records: panel(NoteIcon, 'records'),
  palette: { icon: SearchIcon, run: (s) => s.setPalette(!s.paletteOpen) },
  split: { icon: SplitIcon, run: (s) => s.toggleSplit(), on: (s) => s.split.enabled },
  bookmarks_bar: { icon: StarIcon, run: (s) => s.toggleBookmarksBar(), on: (s) => !!s.vault && bookmarksBarOn(s.vault.data.settings, s.space) },
  calm: { icon: MaximizeIcon, run: (s) => s.setCalm(!s.calm), on: (s) => s.calm },
  reading: { icon: NoteIcon, run: (s) => s.toggleReading() },
  dark: { icon: MoonIcon, run: (s) => s.toggleForceDark(), on: (s) => !!activeTab(s)?.dark },
  theme: { icon: PaletteIcon, run: (s) => s.setThemeOpen(true) },
  player: { icon: PipIcon, run: (s) => s.pressPlayer() },
  mini: { icon: MiniIcon, run: (s) => s.setMini(true) },
  find: { icon: SearchIcon, run: (s) => s.findInPage() },
  print: { icon: NoteIcon, run: (s) => s.printPage() },
  zoom_in: { icon: PlusIcon, run: (s) => s.zoomPage('in') },
  zoom_out: { icon: MinimizeIcon, run: (s) => s.zoomPage('out') },
  zoom_reset: { icon: MaximizeIcon, run: (s) => s.zoomPage('reset') },
  page_tools: panel(ScanIcon, 'page'),
  summarize: { icon: SparkIcon, run: (s) => s.summarize() },
  media: panel(VolumeIcon, 'media'),
  hush: { icon: MuteIcon, run: (s) => s.hushOthers(), on: (s) => s.tabs.some((t) => t.hushed) },
  find_sound: { icon: VolumeIcon, run: (s) => s.findSound() },
  screenshot: { icon: ScanIcon, run: (s) => s.screenshot('screen') },
  screenshot_region: { icon: ScanIcon, run: (s) => s.screenshot('region') },
  screenshot_full: { icon: ScanIcon, run: (s) => s.screenshot('page') },
  video_frame: { icon: ScanIcon, run: (s) => s.takeFrame() },
  read_area: { icon: ScanIcon, run: (s) => s.readArea() },
  lens: { icon: SearchIcon, run: (s) => s.readArea(true) },
  translate_selection: { icon: NoteIcon, run: (s) => s.translateSelection() },
  qr: { icon: QrIcon, run: (s) => s.showQr() },
  agent: panel(SparkIcon, 'agent'),
  xray: { icon: EyeIcon, run: (s) => s.toggleXray(), on: (s) => s.xray },
  shield: { icon: ShieldIcon, run: (s) => s.setShieldOpen(true) },
  persona: { icon: UserIcon, run: (s) => s.fillPersona() },
  alias: { icon: UserIcon, run: (s) => s.fillAlias() },
  copy_clean: { icon: CopyIcon, run: (s) => s.copyClean() },
  share: { icon: CopyIcon, run: (s) => s.shareSelection() },
  canvas: { icon: GridIcon, run: (s) => s.openCanvas() },
  studio: { icon: PaletteIcon, run: (s) => s.openStudio() },
  ai: panel(SparkIcon, 'ai'),
  memory: panel(ClockIcon, 'memory'),
  basket: panel(FolderIcon, 'basket'),
  bag: panel(FolderIcon, 'bag'),
  station: panel(PuzzleIcon, 'station'),
  auto: panel(FolderIcon, 'auto'),
  phone: { icon: QrIcon, run: (s) => s.openTool({ kind: 'phone' }) },
  compare: { icon: SplitIcon, run: (s) => s.openTool({ kind: 'compare' }) },
  redact: { icon: AlertIcon, run: (s) => s.openTool({ kind: 'redact' }) },
  open_copied: { icon: CopyIcon, run: (s) => s.openCopied() },
  plain: { icon: CopyIcon, run: (s) => s.plainClipboard() },
  ring: { icon: RingIcon, run: () => openRing() },
  game: { icon: GamepadIcon, run: (s) => s.toggleGameMode(), on: (s) => s.pulse.active },
  health: { icon: ActivityIcon, run: (s) => s.openHealth() },
  sync: panel(SyncIcon, 'sync'),
  extensions: panel(PuzzleIcon, 'extensions'),
  addons: panel(PuzzleIcon, 'addons'),
  identity: { icon: FingerprintIcon, run: (s) => s.openTool({ kind: 'rotate' }) },
  email: { icon: UserIcon, run: (s) => s.openTool({ kind: 'email' }) },
  import: { icon: LayersIcon, run: (s) => s.openTool({ kind: 'import' }) },
  updates: { icon: RefreshIcon, run: (s) => (s.openSettings('updates'), s.checkUpdates()) },
  settings: { icon: GearIcon, run: (s) => s.openSettings() },
  clear_history: { icon: TrashIcon, run: (s) => s.showToast(tx('Geçmişin tamamı silinsin mi?'), { label: tx('Evet, hepsini sil'), run: () => void s.clearHistory() }) },
  clear: { icon: EraserIcon, run: (s) => s.setClearOpen(true) },
  ghost: { icon: EraserIcon, run: (s) => s.setGhost(true) },
  lock: { icon: LockIcon, run: (s) => (s.info?.guest ? endGuest(s) : s.lock()) },
};

export function ActionIcon({ id, size = 16 }: { id: ActionId; size?: number }) {
  const Icon = RUNNERS[id].icon;
  return <Icon width={size} height={size} aria-hidden="true" />;
}

export function runAction(id: ActionId): void {
  void RUNNERS[id].run(useUI.getState());
}

/** Asked for from the quick bar, which only knows the names. */
export function orderAction(id: string): void {
  if (!isAction(id) || ACTIONS[id].inside) return;
  const s = useUI.getState();
  if (isReady(id, s)) runAction(id);
  else s.showToast(tx('Önce bir web sayfası açın.'));
}

/** From a toolbar button: a panel that is open closes. */
export function pressAction(id: ActionId): void {
  const s = useUI.getState();
  const own = RUNNERS[id].panel;
  if (own && s.panel === own) s.setPanel(null);
  else runAction(id);
}

export const staysOn = (id: ActionId): boolean => !!RUNNERS[id].on;
export const isOn = (id: ActionId, s: UIState): boolean => RUNNERS[id].on?.(s) ?? false;
export const isPressed = (id: ActionId, s: UIState): boolean => isOn(id, s) || (!!RUNNERS[id].panel && s.panel === RUNNERS[id].panel) || (id === 'palette' && s.paletteOpen);
/** Whether there is anything to run it on. */
export const isReady = (id: ActionId, s: UIState): boolean => !(s.info?.guest && OWNERS.has(id)) && !ACTIONS[id].page || !!activeTab(s)?.url;
