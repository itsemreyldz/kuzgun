import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { panes } from '../lib/panes';
import { resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { ShieldEvent } from '../lib/types';
import { HOLD_MS_MOUSE, openRing, RadialCommandRing } from './RadialCommandRing';
import { XRayOverlay } from './XRayOverlay';
import { OnboardingWizard } from '../features/onboarding/OnboardingWizard';
import { TitleStrip } from './Chrome';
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
    await user.click(await screen.findByRole('radio', { name: 'Korumalı' }));
    await user.click(screen.getByRole('button', { name: 'Devam' }));
    await screen.findByRole('button', { name: 'Kasayı oluştur' });
  }

  it('walks to the password step and only allows creation with a strong, confirmed, acknowledged password', async () => {
    const view = makeVault();
    b.vaultCreate.mockResolvedValue(view);
    b.updateSettings.mockResolvedValue(view);
    b.updateTheme.mockResolvedValue(view);
    const user = userEvent.setup();
    render(<OnboardingWizard />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Lykia’ya hoş geldiniz');
    await user.click(screen.getByRole('button', { name: 'Başla' }));

    // step 2: nothing is chosen for the user
    const next = await screen.findByRole('button', { name: 'Devam' });
    expect(next).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Korumalı' }));
    await user.click(next);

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
      update_download: true,
      update_metered: false,
      shield_enabled: true,
      block_third_party_cookies: true,
      fingerprint_guard: true,
      ghost_decoy: 'news',
      save_history: true,
      memory_saver: true,
      sleep_after_minutes: 15,
      preconnect: true,
      search_cockpit: true,
      cookie_banners: true,
      youtube_cleaner: true,
      game_mode_auto: true,
      launcher: false, // no key is taken from other programs until the user says so
      beta_channel: false,
      keyboard_mode: false,
      single_keys: {},
      shortcuts: {},
      high_contrast: false,
      dpi_optimize: false,
      extensions_enabled: false, // off until the user asks for it
      show_status_bar: false, // nothing stays at the bottom of a new window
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
      zoom_memory: true,
      clipboard_guard: true,
      dictionary: false,
      warm_filter: 0,
      webrtc_guard: true,
      auto_dark: false,
      sunset_at: '',
      parcel_card: false,
      change_highlight: true,
      restore_session: false,
      home_hidden: ['actions', 'clock', 'recent', 'reading', 'spaces', 'today', 'note', 'news', 'vault'],
      home_order: [],
      home_wide: [],
      snow_yard: null,
      saved_looks: [],
      saved_layouts: [],
      download_limit_kbps: 0,
      clipboard_links: false,
      recall: false,
      compact_bar: true,
      bookmarks_bar: false,
      auto_lock: 'on_close',
      clipboard_clear_secs: 30,
      workspaces: {},
      ring: ['private', 'summarize', 'xray', 'ghost'],
      toolbar: ['lock'],
      tab_width: 208,
      rail_width: 224,
      panel_width: 400,
      peek_alt_click: true,
      mini_links: false,
      site_rules: [],
      duplicate_hint: true,
      ask_many_tabs: false,
      daily_rates: false,
      auto_pip: false,
      tab_islands: false,
      never_sleep: [],
      battery_saver: true,
      heavy_alert: false,
    });
    expect(useUI.getState().phase).toBe('unlocked');
    expect(b.helloEnable).not.toHaveBeenCalled();
  });

  /** The last step, with the vault open and the shell saying yes to every choice. */
  function ready() {
    useUI.setState({ vault: makeVault(), phase: 'unlocked', welcome: true });
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<OnboardingWizard />);
  }

  it('shows what each privacy level will do, and saves the one that is chosen', async () => {
    const user = userEvent.setup();
    ready();
    await user.click(screen.getByRole('button', { name: /Gizlilik düzeyi/ }));
    expect(screen.getByRole('switch', { name: 'Otomatik güncelleme' })).toBeChecked();
    const preview = await screen.findByLabelText('Bu seçimle olacaklar');
    expect(preview).toHaveTextContent('Gezinme geçmişiŞifreli kasada tutulur');
    expect(preview).toHaveTextContent('AramalarKUZGUN Arama (Google)');
    await user.click(screen.getByRole('radio', { name: /^Hayalet/ }));
    expect(preview).toHaveTextContent('Gezinme geçmişiHiç kaydedilmez');
    expect(preview).toHaveTextContent('AramalarDuckDuckGo');
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ save_history: false }));
    await user.click(screen.getByRole('button', { name: 'Tamam' }));
    await user.click(screen.getByRole('button', { name: /Gizlilik düzeyi/ }));
    expect(await screen.findByRole('radio', { name: /^Hayalet/ })).toBeChecked();
  });

  it('starts without a password when that is chosen, and says who can open it', async () => {
    b.usageCreate.mockResolvedValue(makeVault());
    b.updateSettings.mockResolvedValue(makeVault());
    b.updateTheme.mockResolvedValue(makeVault());
    const user = userEvent.setup();
    render(<OnboardingWizard />);
    await user.click(screen.getByRole('button', { name: 'Başla' }));
    const way = await screen.findByRole('radio', { name: 'Standart' });
    expect(way).toHaveAccessibleDescription(/bu Windows hesabını kullanabilen herkes/);
    await user.click(way);
    await user.click(screen.getByRole('button', { name: 'Devam' }));
    expect(await screen.findByRole('heading', { name: 'KUZGUN hazır' })).toBeInTheDocument();
    expect(b.usageCreate).toHaveBeenCalled();
    expect(b.vaultCreate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'KUZGUN’u başlat' }));
    expect(useUI.getState().welcome).toBe(false);
  });

  it('a portable copy cannot start without a password, and says why', async () => {
    b.usageStatus.mockResolvedValue({ mode: 'protected', offered: false, has_password: true, has_code: false });
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Başla' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Standart' })).toBeDisabled());
    expect(screen.getByRole('radio', { name: 'Standart' })).toHaveAccessibleDescription(/Taşınabilir kopyada yoktur/);
  });

  it('opens a guest window without setting anything up', async () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Misafir olarak gez' }));
    await waitFor(() => expect(b.guestStart).toHaveBeenCalled());
    expect(b.usageCreate).not.toHaveBeenCalled();
  });

  it('sets up Windows Hello when this computer has it, then ends on the import step', async () => {
    const view = makeVault();
    b.vaultCreate.mockResolvedValue(view);
    b.updateSettings.mockResolvedValue(view);
    b.updateTheme.mockResolvedValue(view);
    b.helloStatus.mockResolvedValue({ supported: true, enabled: false });
    b.helloEnable.mockRejectedValue({ code: 'internal', message: 'iptal' });
    b.importSources.mockResolvedValue([{ id: 'chrome', name: 'Chrome' }]);
    const user = userEvent.setup();
    render(<OnboardingWizard />);
    await toPasswordStep(user);
    await user.type(screen.getByLabelText('Ana parola'), STRONG);
    await user.type(screen.getByLabelText('Parolayı doğrulayın'), STRONG);
    await user.click(await screen.findByRole('checkbox', { name: /parmak izimle/ }));
    await user.click(screen.getByLabelText(/kurtarılamayacağını anlıyorum/));
    await user.click(screen.getByRole('button', { name: 'Kasayı oluştur' }));

    // Another browser is not read before it was chosen.
    expect(await screen.findByRole('alert')).toHaveTextContent('Parmak iziyle açma kurulamadı');
    await user.click(screen.getByRole('button', { name: /Verilerinizi getirin/ }));
    expect(await screen.findByRole('checkbox', { name: /Chrome/ })).not.toBeChecked();
    expect(b.importPreview).not.toHaveBeenCalled();
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ clipboard_clear_secs: 30 }));
    expect(b.helloEnable).toHaveBeenCalledWith(STRONG);
    await user.click(screen.getByRole('button', { name: 'Tamam' }));
    // The vault exists even though Hello did not work, and the step says so.
    expect(screen.getByRole('alert')).toHaveTextContent('Parmak iziyle açma kurulamadı');
    expect(useUI.getState().welcome).toBe(true);
    expect(useUI.getState().tool).toBeNull();
    expect(screen.queryByRole('button', { name: 'Geri' })).toBeNull();
    // There is no browser to shrink yet.
    const frame = render(<TitleStrip />);
    expect(frame.queryByRole('button', { name: 'Mini mod' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'KUZGUN’u başlat' }));
    expect(useUI.getState().welcome).toBe(false);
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
      'Yeni gizli sekme',
      'Sayfayı özetle',
      'X-Ray aç/kapat',
      'Hayalet Mod (bellekten sil)',
    ]);

    mouse('pointerMove', 500, 300); // straight up → "Yeni Gizli Sekme"
    expect(await screen.findByText('Yeni gizli sekme', { selector: 'p' })).toBeInTheDocument();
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
    await user.click(await screen.findByRole('menuitem', { name: 'Sayfayı özetle' }));
    await waitFor(() => expect(b.pageSummary).toHaveBeenCalledWith('https://example.com/article', expect.any(String)));
  });
});

// ───────────────────────────── X-Ray ─────────────────────────────

describe('XRayOverlay', () => {
  it('renders nothing while closed', () => {
    useUI.setState({ xray: false, events: [ev(1, 'tracker')] });
    render(<XRayOverlay />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists blocked items newest first and filters by category', async () => {
    const user = userEvent.setup();
    useUI.setState({
      xray: true,
      stats: { ...STATS, blocked_total: 3 },
      events: [ev(1, 'tracker', 'https://old.example/a.js'), ev(2, 'fingerprint', 'canvas.toDataURL'), ev(3, 'ad', 'https://new.example/b.js')],
    });
    render(<XRayOverlay />);
    const panel = await screen.findByRole('dialog', { name: /X-Ray/ });
    const items = within(panel).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('new.example/b.js');
    expect(items[2]).toHaveTextContent('old.example/a.js');
    expect(within(panel).getByText('canvas.toDataURL')).toBeInTheDocument(); // fingerprint targets are API names, not URLs

    // Only the kinds there are can be chosen.
    expect(within(panel).queryByRole('button', { name: /Çerez/ })).toBeNull();
    await user.click(within(panel).getByRole('button', { name: /Parmak izi 1/ }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    await user.click(within(panel).getByRole('button', { name: /Tümü 3/ }));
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
    await user.click(await screen.findByRole('button', { name: 'Paneli kapat' }));
    expect(useUI.getState().xray).toBe(false);
  });
});

// ───────────────────────────── split view ─────────────────────────────
