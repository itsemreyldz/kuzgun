import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SplitViewManager } from '../../components/SplitViewManager';
import { bridge } from '../../lib/bridge';
import * as aloud from '../../lib/readAloud';
import { shortcutFor } from '../../lib/shortcuts';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const DOC = {
  url: 'https://gazete.example/yazi',
  title: 'Kargaların Hafızası',
  blocks: [
    { tag: 'h2', text: 'Yüzleri unutmazlar' },
    { tag: 'p', text: 'Kargalar kendilerine zarar veren insanları yıllarca tanır.' },
    { tag: 'p', text: 'kelime '.repeat(450).trim() },
  ],
};

const ui = () => useUI.getState();

class Utterance {
  voice?: unknown;
  rate = 1;
  onend?: () => void;
  constructor(public text: string) {}
}

function speech(voices: { name: string; lang: string; localService: boolean }[]) {
  const synth = { getVoices: () => voices, speak: vi.fn(), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  return synth;
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  localStorage.clear();
  useUI.setState({ phase: 'unlocked', tabs: [makeTab({ id: 'a', url: DOC.url, title: DOC.title })], activeTabId: 'a' });
  vi.mocked(bridge).paneTool.mockResolvedValue(DOC);
});

afterEach(() => {
  aloud.stop();
  vi.unstubAllGlobals();
});

async function open() {
  const view = render(<SplitViewManager />);
  act(() => ui().toggleReading());
  await screen.findByRole('heading', { name: DOC.title });
  return view;
}

describe('reading view', () => {
  it('takes the place of the page, with the reading time, and gives it back', async () => {
    const user = userEvent.setup();
    await open();
    expect(screen.queryByTestId('native-pane')).toBeNull();
    const article = screen.getByRole('article');
    expect(within(article).getByRole('heading', { name: 'Yüzleri unutmazlar' })).toBeInTheDocument();
    expect(screen.getByText(/Yaklaşık 3 dk okuma/)).toHaveTextContent('459 sözcük');
    // The time follows how fast the reader says they read.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Okuma hızınız' }), '400');
    expect(screen.getByText(/Yaklaşık 2 dk okuma/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Okuma görünümünü kapat' }));
    expect(screen.getByTestId('native-pane')).toBeInTheDocument();
  });

  it('gives the page back on Escape, but not while something lies on top or a box is typed in', async () => {
    const user = userEvent.setup();
    await open();
    const box = document.body.appendChild(document.createElement('input'));
    box.focus();
    await user.keyboard('{Escape}');
    box.remove();
    const above = document.body.appendChild(document.createElement('div'));
    above.setAttribute('role', 'dialog');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('article')).toBeInTheDocument();
    above.remove();
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('native-pane')).toBeInTheDocument();
  });

  it('remembers the chosen paper, typeface and size', async () => {
    const user = userEvent.setup();
    const first = await open();
    await user.click(screen.getByRole('button', { name: 'Sepya' }));
    await user.click(screen.getByRole('button', { name: 'Serif' }));
    await user.click(screen.getByRole('button', { name: 'Yazıyı büyüt' }));
    expect(screen.getByRole('article')).toHaveStyle({ fontSize: '19px' });
    first.unmount();
    render(<SplitViewManager />);
    expect(await screen.findByRole('article')).toHaveStyle({ fontSize: '19px' });
    expect(screen.getByRole('button', { name: 'Sepya' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Serif' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('starts on light paper in the light look, on dark paper otherwise', async () => {
    document.documentElement.dataset.mode = 'light';
    const first = await open();
    expect(screen.getByRole('button', { name: 'Aydınlık' })).toHaveAttribute('aria-pressed', 'true');
    first.unmount();
    delete document.documentElement.dataset.mode;
    render(<SplitViewManager />);
    expect(await screen.findByRole('button', { name: 'Koyu' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads aloud with a voice installed on this computer', async () => {
    const synth = speech([{ name: 'Online', lang: 'tr-TR', localService: false }, { name: 'Tolga', lang: 'tr-TR', localService: true }]);
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'Sesli dinle' }));
    expect(synth.speak).toHaveBeenCalled();
    expect((synth.speak.mock.calls[0]![0] as Utterance).voice).toMatchObject({ name: 'Tolga' });
    await user.click(screen.getByRole('button', { name: 'Okumayı bitir' }));
    expect(synth.cancel).toHaveBeenCalled();
  });

  it('never hands the text to a voice that needs the internet', async () => {
    const synth = speech([{ name: 'Online', lang: 'tr-TR', localService: false }]);
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'Sesli dinle' }));
    expect(synth.speak).not.toHaveBeenCalled();
    expect(ui().toast).toBe('Okunacak metin veya yüklü bir ses bulunamadı.');
  });

  it('puts the local model’s translation under each paragraph', async () => {
    vi.mocked(bridge).aiChat.mockResolvedValue('[[1]] First\n[[2]] Second\n[[3]] Third');
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'İki dilli oku' }));
    expect(await screen.findByText('Second')).toBeInTheDocument();
  });

  it('says why when there is no model to translate with', async () => {
    vi.mocked(bridge).aiChat.mockRejectedValue({ code: 'ai_offline', message: 'offline' });
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'İki dilli oku' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('closes when the page goes somewhere else', async () => {
    await open();
    act(() => ui().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://gazete.example/baska' }));
    expect(ui().tabs[0]!.reading).toBeFalsy();
  });

  it('is not offered without a web page, and has its own key', () => {
    useUI.setState({ tabs: [makeTab({ id: 'b' })], activeTabId: 'b' });
    act(() => ui().toggleReading());
    expect(ui().tabs[0]!.reading).toBeFalsy();
    expect(ui().toast).toBe('Açık bir web sayfası yok.');
    expect(shortcutFor({ key: 'r', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('reading');
  });
});
