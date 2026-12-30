import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AiDrawer from './AiDrawer';
import ToolDialogs from './ToolDialogs';
import { bridge } from '../lib/bridge';
import { useAi, defineWord, lens, question, runCommand, summarize } from '../lib/aiSession';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Settings, Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });

function unlocked(tabs: Tab[], settings: Partial<Settings> = {}) {
  const vault = makeVault();
  Object.assign(vault.data.settings, settings);
  useUI.setState({ vault, phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

/** The page answers `reader` and `paragraphs`; everything else is accepted. */
function page(paragraphs = ['First paragraph of the page.', 'Second paragraph of the page.']) {
  b.paneTool.mockImplementation((async (_id: string, name: string) => {
    if (name === 'reader') return { title: 'Makale', blocks: paragraphs.map((text) => ({ text })) };
    if (name === 'paragraphs') return paragraphs;
    return true;
  }) as typeof bridge.paneTool);
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useAi.setState({ busy: null, error: null, answer: null, chats: {}, captionsTab: null });
  b.aiModels.mockResolvedValue(['kucuk-model']);
  b.notesList.mockResolvedValue([]);
  page();
});

describe('local assistant panel', () => {
  it('shows which model answers and summarises the open page with it', async () => {
    unlocked([tab('a')]);
    b.aiChat.mockResolvedValue('- kısa özet');
    render(<AiDrawer />);
    await waitFor(() => expect(screen.getByTestId('ai-status').textContent).toBe('Hazır: kucuk-model'));
    await userEvent.click(screen.getByRole('button', { name: 'Özetle' }));
    await waitFor(() => expect(screen.getByTestId('ai-answer').textContent).toContain('- kısa özet'));
    expect(b.aiChat.mock.calls[0]![0][1]!.content).toContain('Second paragraph of the page.');
  });

  it('says in plain words that the model server is not running', async () => {
    unlocked([tab('a')]);
    b.aiModels.mockRejectedValue({ code: 'ai_offline', message: 'x' });
    b.aiChat.mockRejectedValue({ code: 'ai_offline', message: 'x' });
    render(<AiDrawer />);
    await waitFor(() => expect(screen.getByTestId('ai-status').textContent).toContain('Model sunucusuna ulaşılamadı'));
    await userEvent.click(screen.getByRole('button', { name: 'Özetle' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Model sunucusuna ulaşılamadı');
    // The terms check still helps: it searches the page itself.
    await userEvent.click(screen.getByRole('button', { name: 'Koşulları tara' }));
    await waitFor(() => expect(screen.getByTestId('ai-answer').textContent).toContain('anahtar sözcük taraması'));
  });

  it('keeps a conversation per page and writes translations under the paragraphs', async () => {
    unlocked([tab('a')]);
    b.aiChat.mockImplementation(async (m) => (m[1]!.content.startsWith('[[1]]') ? '[[1]] Birinci.\n[[2]] İkinci.' : 'Yanıt.'));
    render(<AiDrawer />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Sayfayla ilgili soru' }), 'Ne anlatıyor?{enter}');
    await screen.findByText('Yanıt.');
    expect(screen.getByText('Ne anlatıyor?')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'İki dilli oku' }));
    await waitFor(() => expect(b.paneTool).toHaveBeenCalledWith('a', 'insertTranslations', [0, ['Birinci.', 'İkinci.']]));
  });

  it('keeps speech features off until a speech server is given', async () => {
    unlocked([tab('a')]);
    render(<AiDrawer />);
    expect(screen.getByRole('switch', { name: 'Canlı altyazı' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Komut söyle' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/bir ses tanıma sunucusu ekleyin/)).toBeTruthy();
  });

  it('saves a note for the page it is open on', async () => {
    unlocked([tab('a')]);
    render(<AiDrawer />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Sayfa notu' }), 'sonra oku');
    await userEvent.click(screen.getByRole('button', { name: 'Notu kaydet' }));
    await waitFor(() => expect(b.notesAddPage).toHaveBeenCalledWith('https://a.example/', 'a', 'sonra oku'));
  });

  it('has no room for a note on a page in a private tab', () => {
    unlocked([{ ...tab('a'), isPrivate: true }]);
    render(<AiDrawer />);
    expect(screen.queryByRole('textbox', { name: 'Sayfa notu' })).toBeNull();
    expect(screen.getByText('Gizli sekmeden kalıcı kayıt yapılmaz.')).toBeTruthy();
  });

  it('forgets conversations and answers when the vault locks', async () => {
    unlocked([tab('a')]);
    useAi.setState({ answer: { tabId: 'a', title: 'Özet', text: 'x' }, chats: { a: { url: 'https://a.example/', turns: [] } } });
    useUI.setState({ phase: 'locked' });
    expect(useAi.getState().answer).toBeNull();
    expect(useAi.getState().chats).toEqual({});
  });
});

describe('a late answer', () => {
  const slow = () => {
    let answer!: (text: string) => void;
    b.aiChat.mockImplementationOnce(() => new Promise((done) => { answer = done; }));
    return (text: string) => answer(text);
  };

  it('is told to nobody after a lock, not even when a vault is open again', async () => {
    unlocked([tab('a')]);
    const answer = slow();
    const asked = question('Ne diyor?');
    await vi.waitFor(() => expect(b.aiChat).toHaveBeenCalled());
    useUI.setState({ phase: 'locked' });
    unlocked([tab('a')]);
    answer('Gizli cevap');
    await asked;
    expect(useAi.getState()).toMatchObject({ busy: null, answer: null, chats: {} });
  });

  it('is thrown away once the user gave up, and the next question can be asked', async () => {
    unlocked([tab('a')]);
    const answer = slow();
    render(<AiDrawer />);
    const asked = summarize();
    await userEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    expect(useAi.getState().busy).toBeNull();
    b.aiChat.mockResolvedValueOnce('İkinci cevap');
    await act(async () => summarize());
    await act(async () => (answer('İlk cevap'), asked));
    expect(useAi.getState().answer?.text).toBe('İkinci cevap');
  });

  it('is shown beside the page it is about, not the one opened since', async () => {
    unlocked([tab('a'), tab('b')]);
    const answer = slow();
    const asked = summarize();
    await vi.waitFor(() => expect(b.aiChat).toHaveBeenCalled());
    render(<AiDrawer />);
    act(() => useUI.setState({ activeTabId: 'b' }));
    await act(async () => (answer('A sayfasının özeti'), asked));
    expect(screen.queryByText('A sayfasının özeti')).toBeNull();
    act(() => useUI.setState({ activeTabId: 'a' }));
    expect(screen.getByText('A sayfasının özeti')).toBeInTheDocument();
  });
});

describe('on the page', () => {
  it('explains a double-clicked word only when the dictionary is switched on', async () => {
    unlocked([tab('a')], { dictionary: false });
    ui().applyPaneEvent({ kind: 'word', id: 'a', word: 'ephemeral', context: 'an ephemeral port', x: 4, y: 5 });
    await new Promise((done) => setTimeout(done, 10));
    expect(b.aiChat).not.toHaveBeenCalled();

    b.aiChat.mockResolvedValue('Kısa ömürlü.');
    await defineWord({ kind: 'word', id: 'a', word: 'ephemeral', context: 'an ephemeral port', x: 4, y: 5 });
    expect(b.paneTool).toHaveBeenLastCalledWith('a', 'bubble', [4, 5, 'ephemeral', ['Kısa ömürlü.']]);
  });

  it('translates the part marked with the lens without touching the clipboard', async () => {
    unlocked([tab('a')]);
    b.ocrRead.mockResolvedValue('Hello world');
    b.aiChat.mockResolvedValue('Merhaba dünya');
    await lens('a', { x: 0.1, y: 0.1, w: 0.5, h: 0.2 });
    expect(b.ocrRead).toHaveBeenCalledWith({ x: 0.1, y: 0.1, w: 0.5, h: 0.2 }, false);
    expect(b.paneTool).toHaveBeenLastCalledWith('a', 'bubble', [0, 0, 'Çeviri', ['Merhaba dünya']]);
    expect(b.clipboardWrite).not.toHaveBeenCalled();
  });

  it('runs spoken tab commands', () => {
    unlocked([tab('a'), tab('b')]);
    runCommand({ kind: 'close_tab' });
    expect(ui().tabs.map((t) => t.id)).toEqual(['b']);
    runCommand({ kind: 'new_tab' });
    expect(ui().tabs).toHaveLength(2);
  });
});

describe('clean sharing', () => {
  it('offers the cleaned link and says how to get a quote picture', async () => {
    unlocked([tab('a')]);
    b.cleanLink.mockResolvedValue(['https://a.example/', 'cleaned', []]);
    await ui().shareSelection();
    expect(ui().tool).toEqual({ kind: 'share', quote: '', title: 'a', url: 'https://a.example/' });
    render(<ToolDialogs tool={ui().tool!} />);
    expect(screen.getByTestId('share-link').textContent).toBe('https://a.example/');
    expect(screen.queryByRole('button', { name: 'Görseli kaydet' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'QR göster' }));
    expect(ui().tool).toEqual({ kind: 'qr', text: 'https://a.example/', selection: false });
  });
});
