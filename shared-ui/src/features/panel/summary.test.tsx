import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SummaryPanel } from '../../components/SummaryPanel';
import { bridge } from '../../lib/bridge';
import { searchPage } from '../../lib/pageSearch';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const PAGE = [
  { text: 'Burs başvuruları 12 Mart tarihinde sona eriyor.' },
  { text: 'Kampüs bahçesi baharda güzel görünür. Başvuru belgeleri öğrenci işlerine teslim edilir.' },
];

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({
    tabs: [makeTab({ id: 'a', url: 'https://okul.example/burs', title: 'Burs' })],
    activeTabId: 'a',
    panel: 'summary',
    summary: {
      status: 'done',
      url: 'https://okul.example/burs',
      error: null,
      result: { title: 'Burs', sentences: ['Öz cümlesi.'], figures: ['12 Mart son gün.'], critical: [], word_count: 80 },
    },
  });
  vi.mocked(bridge).paneTool.mockResolvedValue({ title: 'Burs', blocks: PAGE });
});

describe('searching a page without a model', () => {
  it('finds the sentences that share the most words with the question, whatever their endings', () => {
    expect(searchPage('Başvuru ne zaman sona eriyor?', PAGE.map((b) => b.text))[0]).toBe(PAGE[0]!.text);
    expect(searchPage('belge nereye teslim', PAGE.map((b) => b.text))[0]).toContain('öğrenci işlerine');
  });

  it('finds nothing rather than guessing', () => {
    expect(searchPage('uzay istasyonu', PAGE.map((b) => b.text))).toEqual([]);
    expect(searchPage('?', PAGE.map((b) => b.text))).toEqual([]);
  });
});

describe('summary panel', () => {
  it('shows the gist, the figures and the critical points on their own tabs', async () => {
    const user = userEvent.setup();
    render(<SummaryPanel />);
    expect(screen.getByRole('button', { name: '3 Maddede Öz' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Öz cümlesi.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Rakamlar & Tarihler' }));
    expect(screen.getByText('12 Mart son gün.')).toBeInTheDocument();
    expect(screen.queryByText('Öz cümlesi.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Kritik Noktalar' }));
    expect(screen.getByText(/uyarı, koşul veya süre bildiren cümle bulunamadı/)).toBeInTheDocument();
  });

  it('answers a question with the local model', async () => {
    const user = userEvent.setup();
    vi.mocked(bridge).aiChat.mockResolvedValue('Başvurular 12 Mart’ta bitiyor.');
    render(<SummaryPanel />);
    await user.type(screen.getByRole('textbox', { name: 'Bu sayfaya soru sor…' }), 'Ne zaman bitiyor?{Enter}');
    expect(await screen.findByText('Başvurular 12 Mart’ta bitiyor.')).toBeInTheDocument();
    expect(screen.getByText('Yerel model yanıtı')).toBeInTheDocument();
    const sent = vi.mocked(bridge).aiChat.mock.calls[0]![0] as { content: string }[];
    expect(sent[0]!.content).toContain('Burs başvuruları');
  });

  it('falls back to searching the page when there is no model, and says so', async () => {
    const user = userEvent.setup();
    vi.mocked(bridge).aiChat.mockRejectedValue({ code: 'ai_offline', message: 'offline' });
    render(<SummaryPanel />);
    await user.type(screen.getByRole('textbox', { name: 'Bu sayfaya soru sor…' }), 'başvuru ne zaman sona eriyor{Enter}');
    const answer = await screen.findByRole('log');
    expect(await within(answer).findByText(PAGE[0]!.text)).toBeInTheDocument();
    expect(within(answer).getByText(/Yerel model yok: sayfadaki en ilgili cümleler/)).toBeInTheDocument();
  });

  it('cannot be asked about a page that is no longer open', () => {
    useUI.setState({ tabs: [makeTab({ id: 'b', url: 'https://other.example/' })], activeTabId: 'b' });
    render(<SummaryPanel />);
    expect(screen.queryByRole('textbox', { name: 'Bu sayfaya soru sor…' })).toBeNull();
  });
});
