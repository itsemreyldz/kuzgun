import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge } from '../lib/bridge';
import { panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { ShieldEvent, Tab } from '../lib/types';
import { isGhostHotkey } from '../lib/shortcuts';
import { HOLD_MS_MOUSE, openRing, RadialCommandRing } from './RadialCommandRing';
import { SplitViewManager } from './SplitViewManager';
import { SummaryPanel } from './SummaryPanel';
import { ThemeStudioModal } from './ThemeStudioModal';
import { XRayOverlay } from './XRayOverlay';
import { OnboardingWizard } from './OnboardingWizard';
import { UnlockScreen } from './UnlockScreen';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const sleep = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const ev = (seq: number, kind: ShieldEvent['kind'], target = `https://t${seq}.example/x.js`): ShieldEvent => ({
  seq,
  ts_ms: 1_700_000_000_000 + seq * 1000,
  kind,
  target,
  source: null,
  rule: `||t${seq}.example^`,
});
const tab = (id: string, url = '', isPrivate = false): Tab => makeTab({ id, url, isPrivate, title: url || 'Yeni Sekme' });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  document.documentElement.removeAttribute('style');
});

// ───────────────────────────── onboarding ─────────────────────────────

describe('OnboardingWizard', () => {
  const STRONG = 'mavi-kuzgun gece yarisi 2026!';

  async function toPasswordStep(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Başla' }));
    await user.click(await screen.findByRole('button', { name: 'Devam' }));
    await screen.findByRole('button', { name: 'Kasayı oluştur' });
  }

  it('walks the three steps and only allows creation with a strong, confirmed, acknowledged password', async () => {
    const view = makeVault();
    b.vaultCreate.mockResolvedValue(view);
    b.updateSettings.mockResolvedValue(view);
    const user = userEvent.setup();
    render(<OnboardingWizard />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('İz Bırakma. Görünmez Kal.');
    await user.click(screen.getByRole('button', { name: 'Başla' }));

    // step 2: pick the weather decoy and turn third-party-cookie blocking off
    await user.click(await screen.findByLabelText('Hava durumu'));
    await user.click(screen.getByRole('switch', { name: 'Üçüncü taraf çerezleri engelle' }));
    await user.click(screen.getByRole('button', { name: 'Devam' }));

    const create = await screen.findByRole('button', { name: 'Kasayı oluştur' });
    expect(create).toBeDisabled();

    await user.type(screen.getByLabelText('Ana parola'), 'kisa');
    expect(create).toBeDisabled();
    await user.clear(screen.getByLabelText('Ana parola'));
    await user.type(screen.getByLabelText('Ana parola'), STRONG);
    await user.type(screen.getByLabelText('Parolayı doğrulayın'), STRONG + 'x');
    expect(await screen.findByText('Parolalar eşleşmiyor.')).toBeInTheDocument();
    expect(create).toBeDisabled();

    await user.clear(screen.getByLabelText('Parolayı doğrulayın'));
    await user.type(screen.getByLabelText('Parolayı doğrulayın'), STRONG);
    expect(create).toBeDisabled(); // still needs the "no recovery" acknowledgement
    await user.click(screen.getByLabelText(/kurtarılamayacağını anlıyorum/));
    expect(create).toBeEnabled();

    await user.click(create);
    await waitFor(() => expect(b.vaultCreate).toHaveBeenCalledWith(STRONG));
    expect(b.updateSettings).toHaveBeenCalledWith({
      auto_update: true, // on by default, as the constitution requires
      shield_enabled: true,
      block_third_party_cookies: false,
      fingerprint_guard: true,
      ghost_decoy: 'weather',
      save_history: true,
      memory_saver: true,
      sleep_after_minutes: 15,
      preconnect: true,
      search_cockpit: true,
      cookie_banners: true,
      youtube_cleaner: true,
      game_mode_auto: true,
      dpi_optimize: false,
      extensions_enabled: false, // off until the user asks for it
      show_status_bar: true,
      strip_tracking: true,
      lookalike_warning: true,
      public_wifi_shield: true,
      capture_guard: true,
      vertical_tabs: false,
      group_tabs: false,
      auto_duck: true,
      link_hints: true,
      mouse_gestures: true,
      link_preview: true,
      link_preview_hover: false, // hovering alone fetches nothing
      form_recovery: true,
      video_memory: true,
      clipboard_guard: true,
      dictionary: false,
      warm_filter: 0,
      webrtc_guard: true,
      auto_dark: false,
      sunset_at: '',
      parcel_card: false,
      change_highlight: true,
    });
    expect(useUI.getState().phase).toBe('unlocked');
  });

  it('keeps auto-update on by default', async () => {
    const user = userEvent.setup();
    render(<OnboardingWizard />);
    await user.click(screen.getByRole('button', { name: 'Başla' }));
    expect(await screen.findByRole('switch', { name: 'Otomatik güncelleme' })).toBeChecked();
  });

  it('shows a backend failure and clears the confirmation field', async () => {
    b.vaultCreate.mockRejectedValue({ code: 'already_exists', message: 'x' });
    const user = userEvent.setup();
    render(<OnboardingWizard />);
    await toPasswordStep(user);
    await user.type(screen.getByLabelText('Ana parola'), STRONG);
    await user.type(screen.getByLabelText('Parolayı doğrulayın'), STRONG);
    await user.click(screen.getByLabelText(/kurtarılamayacağını anlıyorum/));
    await user.click(screen.getByRole('button', { name: 'Kasayı oluştur' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu konumda zaten bir kasa var.');
    expect(screen.getByLabelText('Parolayı doğrulayın')).toHaveValue('');
  });
});

describe('UnlockScreen', () => {
  it('submits the password and then forgets it', async () => {
    b.vaultUnlock.mockResolvedValue(makeVault());
    const user = userEvent.setup();
    render(<UnlockScreen />);
    const field = screen.getByLabelText('Ana parola');
    expect(screen.getByRole('button', { name: 'Kasayı aç' })).toBeDisabled();
    await user.type(field, 'sir-parola{Enter}');
    await waitFor(() => expect(b.vaultUnlock).toHaveBeenCalledWith('sir-parola'));
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('explains a wrong password in Turkish', async () => {
    b.vaultUnlock.mockRejectedValue({ code: 'wrong_password', message: 'raw' });
    const user = userEvent.setup();
    render(<UnlockScreen />);
    await user.type(screen.getByLabelText('Ana parola'), 'yanlis{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Parola yanlış');
  });
});

// ───────────────────────────── radial ring ─────────────────────────────

describe('RadialCommandRing', () => {
  const mouse = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, button = 2, target: Element | Window = window) =>
    fireEvent[type](target, { pointerType: 'mouse', button, clientX: x, clientY: y, pointerId: 1 });

  beforeEach(() => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    useUI.getState().newTab({ url: 'https://example.com/article' });
  });

  it('opens after holding the right button and runs the segment under the pointer on release', async () => {
    render(<RadialCommandRing />);
    mouse('pointerDown', 500, 400);
    expect(screen.queryByRole('menu')).toBeNull();
    await sleep(HOLD_MS_MOUSE + 60);

    const menu = await screen.findByRole('menu', { name: 'Komut halkası' });
    expect(within(menu).getAllByRole('menuitem').map((i) => i.getAttribute('aria-label'))).toEqual([
      'Yeni Gizli Sekme',
      'Sayfayı Özetle',
      'X-Ray Aç',
      'Hayalet Mod (bellekten sil)',
    ]);

    mouse('pointerMove', 500, 300); // straight up → "Yeni Gizli Sekme"
    expect(await screen.findByText('Yeni Gizli Sekme', { selector: 'p' })).toBeInTheDocument();
    mouse('pointerUp', 500, 300);

    const tabs = useUI.getState().tabs;
    expect(tabs).toHaveLength(2);
    expect(tabs[1]).toMatchObject({ isPrivate: true });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('releasing in the dead zone cancels', async () => {
    render(<RadialCommandRing />);
    mouse('pointerDown', 500, 400);
    await sleep(HOLD_MS_MOUSE + 60);
    await screen.findByRole('menu');
    mouse('pointerUp', 505, 402);
    expect(useUI.getState().tabs).toHaveLength(1);
    expect(useUI.getState().xray).toBe(false);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('selects X-Ray (bottom) and Ghost Mode (left)', async () => {
    render(<RadialCommandRing />);
    mouse('pointerDown', 500, 400);
    await sleep(HOLD_MS_MOUSE + 60);
    await screen.findByRole('menu');
    mouse('pointerMove', 500, 500);
    mouse('pointerUp', 500, 500);
    expect(useUI.getState().xray).toBe(true);

    mouse('pointerDown', 500, 400);
    await sleep(HOLD_MS_MOUSE + 60);
    await screen.findByRole('menu');
    mouse('pointerMove', 400, 400);
    mouse('pointerUp', 400, 400);
    expect(useUI.getState().ghost).toBe(true);
    await waitFor(() => expect(b.ghostBurn).toHaveBeenCalled());
  });

  it('a quick right click does not open the ring', async () => {
    render(<RadialCommandRing />);
    mouse('pointerDown', 500, 400);
    await sleep(80);
    mouse('pointerUp', 500, 400);
    await sleep(HOLD_MS_MOUSE);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moving more than a few pixels before the hold elapses cancels it (scrolling/dragging)', async () => {
    render(<RadialCommandRing />);
    mouse('pointerDown', 500, 400);
    mouse('pointerMove', 540, 400);
    await sleep(HOLD_MS_MOUSE + 60);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('ignores the left mouse button and leaves text fields alone', async () => {
    render(
      <>
        <RadialCommandRing />
        <input aria-label="alan" />
      </>,
    );
    mouse('pointerDown', 500, 400, 0);
    await sleep(HOLD_MS_MOUSE + 60);
    expect(screen.queryByRole('menu')).toBeNull();

    mouse('pointerDown', 500, 400, 2, screen.getByLabelText('alan'));
    await sleep(HOLD_MS_MOUSE + 60);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('replaces the native context menu except inside inputs', () => {
    render(
      <>
        <RadialCommandRing />
        <p>metin</p>
        <input aria-label="alan" />
      </>,
    );
    expect(fireEvent.contextMenu(screen.getByText('metin'))).toBe(false); // default prevented
    expect(fireEvent.contextMenu(screen.getByLabelText('alan'))).toBe(true);
  });

  it('long-press opens it on touch', async () => {
    render(<RadialCommandRing />);
    fireEvent.pointerDown(window, { pointerType: 'touch', clientX: 300, clientY: 300, pointerId: 2 });
    await sleep(560);
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    fireEvent.pointerUp(window, { pointerType: 'touch', clientX: 300, clientY: 300, pointerId: 2 });
  });

  it('keyboard/click mode: opens from the toolbar, moves focus with arrows, Escape closes', async () => {
    const user = userEvent.setup();
    render(<RadialCommandRing />);
    act(() => openRing());
    const items = await screen.findAllByRole('menuitem');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(items[3]).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('labels the X-Ray command by state', async () => {
    useUI.setState({ xray: true });
    render(<RadialCommandRing />);
    act(() => openRing());
    expect(await screen.findByRole('menuitem', { name: 'X-Ray Kapat' })).toBeInTheDocument();
  });

  it('"Sayfayı Özetle" asks the backend to summarise the active page', async () => {
    b.pageSummary.mockResolvedValue({ title: null, sentences: [], word_count: 0 });
    const user = userEvent.setup();
    render(<RadialCommandRing />);
    act(() => openRing());
    await user.click(await screen.findByRole('menuitem', { name: 'Sayfayı Özetle' }));
    await waitFor(() => expect(b.pageSummary).toHaveBeenCalledWith('https://example.com/article'));
  });
});

// ───────────────────────────── X-Ray ─────────────────────────────

describe('XRayOverlay', () => {
  it('renders nothing while closed', () => {
    useUI.setState({ xray: false, events: [ev(1, 'tracker')] });
    render(<XRayOverlay />);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('lists blocked items newest first and filters by category', async () => {
    const user = userEvent.setup();
    useUI.setState({
      xray: true,
      stats: { ...STATS, blocked_total: 3 },
      events: [ev(1, 'tracker', 'https://old.example/a.js'), ev(2, 'fingerprint', 'canvas.toDataURL'), ev(3, 'ad', 'https://new.example/b.js')],
    });
    render(<XRayOverlay />);
    const panel = await screen.findByRole('complementary', { name: /X-Ray/ });
    const items = within(panel).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('new.example/b.js');
    expect(items[2]).toHaveTextContent('old.example/a.js');
    expect(within(panel).getByText('canvas.toDataURL')).toBeInTheDocument(); // fingerprint targets are API names, not URLs

    await user.click(within(panel).getByRole('button', { name: /PARMAK İZİ 1/ }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    await user.click(within(panel).getByRole('button', { name: /TÜMÜ 3/ }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows an honest empty state, including when the shield is off', async () => {
    useUI.setState({ xray: true, stats: { ...STATS, enabled: false }, events: [] });
    render(<XRayOverlay />);
    expect(await screen.findByText(/Bu oturumda engellenen öğe yok/)).toBeInTheDocument();
    expect(screen.getByText(/Kalkan kapalı/)).toBeInTheDocument();
  });

  it('closes from its own button', async () => {
    const user = userEvent.setup();
    useUI.setState({ xray: true });
    render(<XRayOverlay />);
    await user.click(await screen.findByRole('button', { name: /X-Ray.*kapat/ }));
    expect(useUI.getState().xray).toBe(false);
  });
});

// ───────────────────────────── split view ─────────────────────────────

describe('SplitViewManager', () => {
  beforeEach(() => {
    useUI.setState({
      vault: makeVault(),
      tabs: [tab('a', 'https://a.example/'), tab('b', 'https://b.example/', true)],
      activeTabId: 'a',
    });
  });

  it('single pane: a native-page placeholder, never an iframe', () => {
    const { container } = render(<SplitViewManager />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByTestId('native-pane')).toHaveAttribute('data-pane-id', 'a');
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('an empty tab shows the start page instead of a page placeholder', () => {
    useUI.setState({ tabs: [tab('a')], activeTabId: 'a', stats: STATS });
    render(<SplitViewManager />);
    expect(screen.queryByTestId('native-pane')).toBeNull();
    expect(screen.getByTestId('start-page')).toBeInTheDocument();
  });

  it('searching from the new-tab page goes to KUZGUN Search in that tab', async () => {
    const user = userEvent.setup();
    useUI.setState({ tabs: [tab('a')], activeTabId: 'a', stats: STATS, vault: makeVault() });
    render(<SplitViewManager />);
    await user.type(screen.getByRole('searchbox', { name: 'KUZGUN Arama' }), 'kara kuzgun{Enter}');
    await waitFor(() => expect(useUI.getState().tabs[0]?.url).toBe('https://www.google.com/search?udm=14&q=kara%20kuzgun'));
  });

  it('reports its box to the shell and withdraws it when the placeholder goes away', () => {
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 96.4, width: 1280, height: 600, right: 1280, bottom: 696.4, x: 0, y: 96.4, toJSON: () => ({}) });
    const { unmount } = render(<SplitViewManager />);
    expect(panes.rectOf('a')).toEqual({ x: 0, y: 96, w: 1280, h: 600 });
    unmount();
    expect(panes.rectOf('a')).toBeUndefined();
    spy.mockRestore();
  });

  it('a zero-sized placeholder is "not on screen"', () => {
    render(<SplitViewManager />); // jsdom lays everything out as 0×0
    expect(panes.rectOf('a')).toBeUndefined();
  });

  it('two panes with a keyboard-operable divider', async () => {
    const user = userEvent.setup();
    useUI.getState().toggleSplit();
    const { container } = render(<SplitViewManager />);
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    expect(screen.getAllByTestId('native-pane')).toHaveLength(2);

    const sep = screen.getByRole('separator', { name: 'Bölme genişliği' });
    expect(sep).toHaveAttribute('aria-orientation', 'vertical');
    expect(sep).toHaveAttribute('aria-valuenow', '50');
    sep.focus();
    await user.keyboard('{ArrowRight}');
    expect(useUI.getState().split.ratio).toBeCloseTo(0.52);
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(useUI.getState().split.ratio).toBeCloseTo(0.48);
    await user.keyboard('{Home}');
    expect(useUI.getState().split.ratio).toBe(0.3);
    await user.keyboard('{End}');
    expect(useUI.getState().split.ratio).toBe(0.7);
    await user.keyboard('{Enter}');
    expect(useUI.getState().split.ratio).toBe(0.5);
  });

  it('the second pane can be closed', async () => {
    const user = userEvent.setup();
    useUI.getState().toggleSplit();
    render(<SplitViewManager />);
    await user.click(screen.getByRole('button', { name: 'Bölmeyi kapat' }));
    expect(useUI.getState().split.enabled).toBe(false);
  });

  it('marks private tabs in their pane header', () => {
    useUI.getState().toggleSplit();
    render(<SplitViewManager />);
    const second = screen.getByRole('region', { name: 'İkinci bölme' });
    expect(second.querySelector('.bg-ghost')).not.toBeNull();
  });
});

// ───────────────────────────── theme studio ─────────────────────────────

describe('ThemeStudioModal', () => {
  beforeEach(() => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked', themeOpen: true });
  });

  it('is a labelled modal dialog with Save disabled until something changes', async () => {
    render(<ThemeStudioModal />);
    const dialog = await screen.findByRole('dialog', { name: 'Tema Stüdyosu' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  });

  it('previews live, validates hex input, and saves through the bridge', async () => {
    const saved = makeVault({ theme: { preset: 'onyx', accent: '#FFB400', ghost_accent: '#E11D48', glass_opacity: 0.92 } });
    b.updateTheme.mockResolvedValue(saved);
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const hex = await screen.findByLabelText('Vurgu (Kalkan, hız) onaltılık değer');

    await user.clear(hex);
    await user.type(hex, '#12');
    expect(screen.getByText('GEÇERSİZ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();

    await user.clear(hex);
    await user.type(hex, '#ffb400');
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#FFB400');
    const save = screen.getByRole('button', { name: 'Kaydet' });
    expect(save).toBeEnabled();
    await user.click(save);

    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith({ preset: 'onyx', accent: '#FFB400', ghost_accent: '#E11D48', glass_opacity: 0.92 }));
    await waitFor(() => expect(useUI.getState().themeOpen).toBe(false));
    expect(useUI.getState().vault?.data.theme.accent).toBe('#FFB400');
  });

  it('flags low contrast against the obsidian background', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const hex = await screen.findByLabelText('Vurgu (Kalkan, hız) onaltılık değer');
    await user.clear(hex);
    await user.type(hex, '#111111');
    expect(screen.getAllByText(/düşük kontrast/).length).toBeGreaterThan(0);
  });

  it('Escape discards the preview and restores the saved theme', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    await user.click(await screen.findByRole('button', { name: 'Çelik Mavisi' }));
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#38BDF8'); // live preview
    await user.keyboard('{Escape}');
    expect(useUI.getState().themeOpen).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#10B981');
    expect(b.updateTheme).not.toHaveBeenCalled();
  });

  it('traps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const dialog = await screen.findByRole('dialog');
    const cancel = screen.getByRole('button', { name: 'Vazgeç' });
    cancel.focus();
    await user.tab(); // Kaydet is disabled → wraps to the first control
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

// ───────────────────────────── summary panel ─────────────────────────────

describe('SummaryPanel', () => {
  it('renders nothing when idle', () => {
    render(<SummaryPanel />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shows progress, then the sentences and the word count', async () => {
    useUI.setState({ summary: { status: 'loading', url: 'https://example.com/a', result: null, error: null } });
    render(<SummaryPanel />);
    expect(await screen.findByText(/okunuyor ve özetleniyor/)).toBeInTheDocument();
    act(() =>
      useUI.setState({
        summary: { status: 'done', url: 'https://example.com/a', error: null, result: { title: 'Başlık', sentences: ['Birinci cümle burada.', 'İkinci cümle burada.'], word_count: 321 } },
      }),
    );
    expect(await screen.findByText('Birinci cümle burada.')).toBeInTheDocument();
    expect(screen.getByText(/321 KELİME/)).toBeInTheDocument();
    expect(screen.getByText('Başlık')).toBeInTheDocument();
  });

  it('reports errors as alerts and an empty result honestly; closes on request', async () => {
    const user = userEvent.setup();
    useUI.setState({ summary: { status: 'error', url: '', result: null, error: 'bağlantı kurulamadı' } });
    render(<SummaryPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('bağlantı kurulamadı');
    act(() => useUI.setState({ summary: { status: 'done', url: 'https://e.com/', error: null, result: { title: null, sentences: [], word_count: 3 } } }));
    expect(await screen.findByText(/düz metin bulunamadı/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Paneli kapat' }));
    expect(useUI.getState().summary.status).toBe('idle');
  });
});

// ───────────────────────────── ghost mode (whole app) ─────────────────────────────

describe('Ghost Mode hotkey', () => {
  it('matches Ctrl/⌘+Shift+X and nothing else', () => {
    const k = (o: Partial<KeyboardEvent>) => ({ key: 'x', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, key: 'X' }))).toBe(true);
    expect(isGhostHotkey(k({ metaKey: true, shiftKey: true }))).toBe(true);
    expect(isGhostHotkey(k({ ctrlKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ shiftKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, key: 'z' }))).toBe(false);
  });

  async function bootApp() {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByTestId('browser');
  }

  it('morphs the whole browser into the news decoy and back', async () => {
    await bootApp();
    act(() => void useUI.getState().newTab({ isPrivate: true, url: 'https://secret.example/' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    const decoy = await screen.findByTestId('ghost-decoy', {}, { timeout: 1500 });
    expect(within(decoy).getByText('Günün Haberleri')).toBeInTheDocument();
    expect(screen.queryByTestId('browser')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(useUI.getState().tabs.every((t) => !t.isPrivate)).toBe(true);
    expect(b.ghostBurn).toHaveBeenCalledWith(false);

    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    await screen.findByTestId('browser', {}, { timeout: 1500 });
    expect(screen.queryByTestId('ghost-decoy')).toBeNull();
  });

  it('uses the weather decoy when the vault says so', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    const v = makeVault();
    v.data.settings.ghost_decoy = 'weather';
    b.vaultSnapshot.mockResolvedValue(v);
    render(<App />);
    await screen.findByTestId('browser');
    fireEvent.keyDown(window, { key: 'x', metaKey: true, shiftKey: true });
    const decoy = await screen.findByTestId('ghost-decoy', {}, { timeout: 1500 });
    expect(within(decoy).getByText('Hava Durumu')).toBeInTheDocument();
  });

  it('does nothing before the vault is unlocked (no decoy over the unlock screen)', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: false, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(null);
    render(<App />);
    await screen.findByLabelText('Ana parola');
    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    await sleep(300);
    expect(screen.queryByTestId('ghost-decoy')).toBeNull();
    expect(screen.getByLabelText('Ana parola')).toBeInTheDocument();
  });
});

describe('App phases', () => {
  it('first run shows onboarding', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: false, unlocked: false, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Başla' })).toBeInTheDocument();
  });

  it('a portable copy offers the download page, never the installer', async () => {
    const user = userEvent.setup();
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByLabelText('Durum özeti');
    act(() => useUI.setState({ update: { version: '0.2.0', current_version: '0.1.0', notes: null, date: null, downloaded: false } }));
    await user.click(screen.getByRole('button', { name: /v0.2.0 YAYINDA/ }));
    expect(b.appUpdateInstall).not.toHaveBeenCalled();
    expect(useUI.getState().tabs.map((t) => t.url)).toContain('https://github.com/itsemreyldz/kuzgun/releases/latest');
  });

  it('the status bar shows live telemetry', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    b.shieldStats.mockResolvedValue({ ...STATS, blocked_total: 17 });
    render(<App />);
    const telemetry = await screen.findByLabelText('Durum özeti');
    await waitFor(() => expect(telemetry).toHaveTextContent('17 İSTEK ENGELLENDİ'));
    expect(telemetry).toHaveTextContent('KASA ŞİFRELİ');
  });

  it('locking returns to the unlock screen', async () => {
    const user = userEvent.setup();
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Kasayı kilitle' }));
    expect(await screen.findByRole('button', { name: 'Kasayı aç' })).toBeInTheDocument();
    expect(b.vaultLock).toHaveBeenCalled();
  });
});
