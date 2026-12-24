import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { randomAlias } from '../lib/alias';
import { panes } from '../lib/panes';
import { shortcutFor } from '../lib/shortcuts';
import { DUCK_SEARCH, GOOGLE_SEARCH } from '../lib/url';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Tab, VaultData } from '../lib/types';
import { StatusBar, TopBar } from './Chrome';
import { paletteItems } from './CommandPalette';
import SettingsPage from '../features/settings/SettingsPage';
import { ShieldPopover } from './ShieldPopover';
import ToolDialogs, { qrPath, regionBetween } from './ToolDialogs';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const s = () => useUI.getState();
const tab = (id: string, url = `https://${id}.example/`, over: Partial<Tab> = {}) => makeTab({ id, url, ...over });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
});

function unlocked(tabs: Tab[], data: Partial<VaultData> = {}, activeTabId = tabs[0]!.id) {
  useUI.setState({ vault: makeVault(data), phase: 'unlocked', tabs, activeTabId, stats: STATS });
}

/** The open tool window, as App renders it. */
function Tools() {
  const tool = useUI((st) => st.tool);
  return tool ? <ToolDialogs tool={tool} /> : null;
}

describe('page tool shortcuts', () => {
  const key = (k: string, mods: object = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, ...mods });

  it('are Alt on its own, never AltGr', () => {
    expect([shortcutFor(key('d')), shortcutFor(key('S')), shortcutFor(key('q'))]).toEqual(['force_dark', 'read_area', 'qr_code']);
    expect(shortcutFor(key('q', { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(key('d', { shiftKey: true }))).toBeNull();
    expect(shortcutFor(key('t'))).toBeNull();
  });
});

describe('search engine', () => {
  const url = () => s().tabs[0]!.url;

  it('searches Google for KUZGUN Search and DuckDuckGo when it is off', async () => {
    unlocked([tab('a', '')]);
    await s().navigate('a', 'kara kuzgun');
    expect(url()).toBe(`${GOOGLE_SEARCH}kara%20kuzgun`);

    const vault = makeVault();
    vault.data.settings.search_cockpit = false;
    useUI.setState({ vault });
    await s().navigate('a', 'kara kuzgun');
    expect(url()).toBe(`${DUCK_SEARCH}kara%20kuzgun`);
  });
});

describe('forced dark mode', () => {
  it('toggles per tab and says when a page is already dark', async () => {
    unlocked([tab('a'), tab('b')]);
    await s().toggleForceDark();
    expect(b.paneForceDark).toHaveBeenLastCalledWith('a', true);
    expect(s().tabs.map((t) => t.dark)).toEqual([true, false]);
    await s().toggleForceDark();
    expect(b.paneForceDark).toHaveBeenLastCalledWith('a', false);
    b.paneForceDark.mockResolvedValue('dark');
    await s().toggleForceDark();
    expect(s().toast).toContain('zaten koyu');
  });

  it('needs a page', async () => {
    unlocked([tab('a', '')]);
    await s().toggleForceDark();
    expect(b.paneForceDark).not.toHaveBeenCalled();
    expect(s().toast).toContain('açık bir sayfa');
  });
});

describe('game mode', () => {
  const on = { active: true, manual: true, detected: false };

  it('puts every background page to sleep except private, playing and downloading ones', async () => {
    unlocked([tab('seen'), tab('idle'), tab('pinned', undefined, { pinned: true }), tab('private', undefined, { isPrivate: true }), tab('music'), tab('file')]);
    useUI.setState({ downloads: [{ id: 1, pane: 'file', file_name: 'a', host: 'h', received: 1, total: 2, state: 'active' }] });
    b.panesAudible.mockResolvedValue(['music']);
    b.gameSetManual.mockResolvedValue(on);
    await s().toggleGameMode();
    await waitFor(() => expect(s().tabs.find((t) => t.id === 'idle')!.asleep).toBe(true));
    expect(s().tabs.filter((t) => t.asleep).map((t) => t.id).sort()).toEqual(['idle', 'pinned']);
    expect(b.gameSetManual).toHaveBeenCalledWith(true);
  });

  it('cannot be switched off by hand while a game is detected', async () => {
    unlocked([tab('a')]);
    useUI.setState({ pulse: { active: true, manual: false, detected: true } });
    await s().toggleGameMode();
    expect(b.gameSetManual).not.toHaveBeenCalled();
    expect(s().toast).toContain('Oyun algılandığı');
  });

  it('has a switch in the More menu and a status badge', async () => {
    unlocked([tab('a')]);
    b.gameSetManual.mockResolvedValue(on);
    render(
      <>
        <TopBar />
        <StatusBar />
      </>,
    );
    const user = userEvent.setup();
    const entry = async () => {
      await user.click(screen.getByRole('button', { name: 'Diğer araçlar' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Araçlar' }));
      return screen.findByRole('menuitemcheckbox', { name: 'Oyun Modu' });
    };
    const off = await entry();
    expect(off).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('Gamer Pulse aktif')).toBeNull();
    await user.click(off);
    expect(await screen.findByText('Gamer Pulse aktif')).toBeInTheDocument();
    expect(await entry()).toHaveAttribute('aria-checked', 'true');
  });
});

describe('QR bridge', () => {
  const matrix = { size: 2, rows: ['10', '01'] };

  it('draws dark modules inside a quiet zone', () => {
    expect(qrPath(matrix)).toBe('M4 4h1v1h-1zM5 5h1v1h-1z');
  });

  it('encodes the selection, or the address when nothing is selected', async () => {
    unlocked([tab('a')]);
    b.qrCode.mockResolvedValue(matrix);
    render(<Tools />);
    await s().showQr();
    expect(await screen.findByRole('img', { name: 'QR kodu' })).toBeInTheDocument();
    expect(b.qrCode).toHaveBeenCalledWith('https://a.example/');
    expect(screen.getByText('Sayfa adresi')).toBeInTheDocument();

    s().openTool(null);
    b.paneSelection.mockResolvedValue('  seçili cümle ');
    await s().showQr();
    expect(await screen.findByText('Seçili metin')).toBeInTheDocument();
    expect(b.qrCode).toHaveBeenLastCalledWith('seçili cümle');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Metni kopyala' }));
    expect(b.clipboardWrite).toHaveBeenCalledWith('seçili cümle');
  });
});

describe('reading text from the page', () => {
  it('orders the corners of a drag', () => {
    expect(regionBetween({ x: 0.8, y: 0.9 }, { x: 0.2, y: 0.4 })).toEqual({ x: 0.2, y: 0.4, w: expect.closeTo(0.6), h: expect.closeTo(0.5) });
  });

  it('captures, reads the dragged area and drops the picture', async () => {
    unlocked([tab('a')]);
    b.ocrCapture.mockResolvedValue('data:image/png;base64,AAAA');
    b.ocrRead.mockResolvedValue('merhaba');
    render(<Tools />);
    await s().readArea();
    const surface = await screen.findByTestId('ocr-surface');
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    fireEvent.pointerDown(surface, { clientX: 20, clientY: 10 });
    fireEvent.pointerMove(surface, { clientX: 120, clientY: 60 });
    fireEvent.pointerUp(surface, { clientX: 120, clientY: 60 });
    await waitFor(() => expect(s().tool).toBeNull());
    expect(b.ocrRead).toHaveBeenCalledWith({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
    expect(s().toast).toBe('Metin panoya kopyalandı (7 karakter).');
    expect(b.ocrDiscard).toHaveBeenCalled();
  });

  it('drops the picture when cancelled and explains a missing OCR language', async () => {
    unlocked([tab('a')]);
    b.ocrCapture.mockResolvedValue('data:image/png;base64,AAAA');
    render(<Tools />);
    await s().readArea();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Vazgeç' }));
    expect(b.ocrRead).not.toHaveBeenCalled();
    expect(b.ocrDiscard).toHaveBeenCalledTimes(1);

    b.ocrRead.mockRejectedValue({ code: 'no_ocr_language', message: 'x' });
    await s().finishRead({ x: 0, y: 0, w: 1, h: 1 });
    expect(s().toast).toContain('metin tanıma dili yüklü değil');
  });
});

describe('identity tools', () => {
  it('generates addresses that are clearly marked as unreadable', async () => {
    expect(randomAlias()).toMatch(/^kz-[a-km-np-z2-9]{10}@kuzgun.invalid$/);
    expect(randomAlias()).not.toBe(randomAlias());
    unlocked([tab('a')]);
    render(<Tools />);
    s().openTool({ kind: 'email' });
    expect(await screen.findByRole('note')).toHaveTextContent('gelen kutusu yoktur');
    // The domain is reserved (RFC 2606), so the dialog must not suggest anyone could receive the mail.
    expect(screen.getByRole('dialog')).toHaveTextContent('hiç kimseye teslim edilmez');
    const user = userEvent.setup();
    const shown = () => screen.getByRole('status').textContent!;
    const first = shown();
    await user.click(screen.getByRole('button', { name: 'Yenisini üret' }));
    expect(shown()).not.toBe(first);
    await user.click(screen.getByRole('button', { name: 'Panoya kopyala' }));
    expect(b.clipboardWrite).toHaveBeenCalledWith(shown());
  });

  it('asks before rotating the hardware profile', async () => {
    unlocked([tab('a')]);
    b.identityRotate.mockResolvedValue({ id: 'FFFF0000' } as never);
    render(<Tools />);
    s().openTool({ kind: 'rotate' });
    expect(await screen.findByTestId('current-profile')).toHaveTextContent('AB12CD34');
    expect(screen.getByRole('dialog')).toHaveTextContent('çıkış yapılır');
    expect(b.identityRotate).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Yeni profil üret' }));
    await waitFor(() => expect(s().toast).toContain('FFFF0000'));
    expect(s().tool).toBeNull();
  });

  it('is reachable from the shield card and the palette', async () => {
    unlocked([tab('a')]);
    render(<ShieldPopover />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Koruma ayrıntıları' }));
    expect(await screen.findByText('AB12CD34')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '@kuzgun.invalid Geçici E-Posta Üret' }));
    expect(s().tool).toEqual({ kind: 'email' });
    await user.click(screen.getByRole('button', { name: 'Yeni Donanım Profili Üret' }));
    expect(s().tool).toEqual({ kind: 'rotate' });

    const titles = paletteItems().map((i) => i.title);
    for (const title of ['Yeni Donanım Profili Üret', '@kuzgun.invalid Geçici E-Posta Üret', 'Gece modunu aç', 'Ekrandaki alandan metin oku', 'QR kod ile aktar', 'Oyun Modunu aç']) {
      expect(titles).toContain(title);
    }
  });
});

describe('bookmark import', () => {
  const sources = [
    { id: 'chrome' as const, name: 'Chrome' },
    { id: 'edge' as const, name: 'Edge' },
  ];
  const row = (n: number, over: object = {}) => ({ title: `Sayfa ${n}`, url: `https://s${n}.example/`, folder: 'Chrome', fate: 'new' as const, existing: null, ...over });
  const rows = [row(0), row(1, { folder: 'Chrome · İş' }), row(2, { folder: 'Chrome · İş' }), row(3, { fate: 'have', existing: 'Benim sayfam' }), row(4, { fate: 'unusable', url: 'javascript:1' })];
  const open = async () => {
    unlocked([tab('a')]);
    b.importSources.mockResolvedValue(sources);
    b.importPreview.mockResolvedValue({ turn: 7, rows, tabs: 1, room: 100 });
    render(<Tools />);
    s().openTool({ kind: 'import' });
    return userEvent.setup();
  };

  it('reads a browser only once it was chosen, and adds only what stays ticked', async () => {
    const user = await open();
    const chrome = await screen.findByRole('checkbox', { name: /Chrome/ });
    expect(screen.getByRole('button', { name: 'Oku' })).toBeDisabled();
    expect(b.importPreview).not.toHaveBeenCalled();
    await user.click(chrome);
    await user.click(screen.getByRole('button', { name: 'Oku' }));
    expect(b.importPreview).toHaveBeenCalledWith(['chrome']);
    expect(await screen.findByText('3 yeni yer imi, 1 yinelenen, 1 aktarılamayan. Henüz hiçbir şey eklenmedi.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Chrome · İş/ }));
    await user.click(screen.getByRole('checkbox', { name: /Sayfa 1/ }));
    expect((screen.getByRole('checkbox', { name: 'Chrome · İş klasörünün tamamı' }) as HTMLInputElement).indeterminate).toBe(true);
    await user.click(screen.getByRole('button', { name: /^Chrome 1/ }));
    expect(screen.getByRole('checkbox', { name: /Benim sayfam/ })).toBeDisabled();

    b.importApply.mockResolvedValue({ report: { added: 2, duplicates: 0, skipped: 0 }, view: makeVault(), tabs: [] });
    await user.click(screen.getByRole('button', { name: '2 yer imini ekle' }));
    await waitFor(() => expect(s().tool).toBeNull());
    expect(b.importApply).toHaveBeenCalledWith(7, [0, 2], false);
    expect(s().toast).toBe('2 yer imi eklendi.');
    b.importUndo.mockResolvedValue({ removed: 2, view: makeVault() });
    await s().unbringBookmarks();
    expect(s().toast).toBe('Aktarım geri alındı: 2 yer imi çıkarıldı.');
  });

  it('forgets what was read when the preview is left', async () => {
    const user = await open();
    await user.click(await screen.findByRole('checkbox', { name: /Edge/ }));
    await user.click(screen.getByRole('button', { name: 'Oku' }));
    await user.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    expect(b.importCancel).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Oku' })).toBeInTheDocument();
    expect(b.importApply).not.toHaveBeenCalled();
  });

  it('takes a bookmark file, and says when it holds none', async () => {
    const user = await open();
    b.importPreviewFile.mockRejectedValueOnce({ code: 'invalid_input', message: 'no bookmarks' }).mockResolvedValueOnce({ turn: 8, rows: [row(0, { folder: 'Yer imi dosyası' })], tabs: 0, room: 0 });
    await user.click(await screen.findByRole('button', { name: 'HTML dosyası seç' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Dosya okunamadı ya da içinde yer imi yok.');
    await user.click(screen.getByRole('button', { name: 'HTML dosyası seç' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kasada 0 yer imlik yer kaldı');
  });

  it('brings open tabs along without loading them, and logins from a picked file', async () => {
    const user = await open();
    b.importApply.mockResolvedValue({ report: { added: 0, duplicates: 0, skipped: 0 }, view: makeVault(), tabs: [{ url: 'https://acik.example/', title: 'Açık' }] });
    b.importPasswordsCsv.mockResolvedValue({ report: { added: 3, duplicates: 1, skipped: 0 }, view: makeVault() });
    await user.click(await screen.findByRole('button', { name: 'Parola dosyası seç' }));
    expect(await screen.findByText(/3 parola eklendi \(1 zaten vardı, 0 atlandı\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'CSV dosyasını sil' }));
    expect(b.importDeleteCsv).toHaveBeenCalled();
    await user.click(screen.getByRole('checkbox', { name: /Chrome/ }));
    await user.click(screen.getByRole('button', { name: 'Oku' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Açık 1 sekmeyi de uyuyan sekme olarak ekle' }));
    await user.click(screen.getByRole('button', { name: '3 yer imini ekle' }));
    await waitFor(() => expect(s().tool).toBeNull());
    expect(b.importApply).toHaveBeenCalledWith(7, [0, 1, 2], true);
    expect(s().tabs.map((t) => [t.url, t.asleep])).toContainEqual(['https://acik.example/', true]);
  });
});

describe('settings', () => {
  const DPI = 'Bağlantı kararlılığı iyileştirmesi';

  it('keeps network optimisation off, explains it and offers the restart it needs', async () => {
    unlocked([tab('a')]);
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Ağ' }));
    const toggle = screen.getByRole('switch', { name: DPI });
    expect(toggle).not.toBeChecked();
    const panel = screen.getByRole('region', { name: 'Ayarlar' });
    expect(panel).toHaveTextContent('yalnız tarayıcıyı etkiler, oyunları yavaşlatmaz');
    expect(within(panel).queryByRole('button', { name: 'Şimdi yeniden başlat' })).toBeNull();

    const user = userEvent.setup();
    await user.click(toggle);
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ dpi_optimize: true }));
    await user.click(await within(panel).findByRole('button', { name: 'Şimdi yeniden başlat' }));
    expect(b.appRelaunch).toHaveBeenCalled();
  });

  it.each([
    [null, 'Henüz bir site adresi sorulmadı'],
    [true, 'şifreli yanıtlandı'],
    [false, 'Şifreli ad sunucularına ulaşılamıyor'],
  ])('says what came of asking for names, never more (%s)', async (names, says) => {
    unlocked([tab('a')], { settings: { ...makeVault().data.settings, dpi_optimize: true } });
    b.dpiRunning.mockResolvedValue(true);
    b.dpiNames.mockResolvedValue(names);
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Ağ' }));
    expect(await screen.findByText(new RegExp(says))).toBeInTheDocument();
  });
});
