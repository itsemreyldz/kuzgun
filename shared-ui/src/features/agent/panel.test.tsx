// The panel itself: dragging steps into order, the approval card and the reports.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FlowTab from './FlowTab';
import AgentTab from './AgentTab';
import AgentDrawer from './AgentDrawer';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.workflowSave.mockResolvedValue(undefined);
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs: [makeTab({ id: 't', url: 'https://a.example/', title: 'A' })], activeTabId: 't' });
});

describe('workflow builder', () => {
  it('drags a step above another and saves that order', async () => {
    const user = userEvent.setup();
    render(<FlowTab />);
    await user.type(screen.getByLabelText('Akışın adı'), 'Akış');
    await user.click(screen.getByText('Adım ekle'));
    await user.click(screen.getByText('Adım ekle'));
    await user.selectOptions(screen.getByLabelText('2. adımın türü'), 'note');

    const data: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? '' };
    const [first, second] = screen.getAllByRole('listitem');
    fireEvent.dragStart(second!, { dataTransfer });
    fireEvent.drop(first!, { dataTransfer });
    await user.click(screen.getByText('Kaydet'));
    expect(b.workflowSave.mock.calls[0]![0].steps.map((s) => s.kind)).toEqual(['note', 'read']);
  });
});

describe('agent', () => {
  it('shows exactly what would be typed where, and stopping answers no', async () => {
    const user = userEvent.setup();
    b.aiChat.mockResolvedValueOnce('{"do":"controls","tab":1}').mockResolvedValue('{"do":"fill","tab":1,"ref":1,"value":"gizli not"}');
    b.agentPage.mockResolvedValue([{ path: '#n', kind: 'field', label: 'Not', site: 'a.example' }]);
    render(<AgentTab />);
    await user.type(screen.getByRole('textbox'), 'not yaz');
    await user.click(screen.getByText('Başlat'));

    const card = await screen.findByRole('alertdialog');
    expect(card.textContent).toContain('a.example sayfasındaki “Not” kutusuna yazılsın mı?');
    expect(card.textContent).toContain('gizli not');
    await user.click(screen.getByText('Durdur'));
    await waitFor(() => expect(screen.getByTestId('agent-answer').textContent).toBe('Durduruldu.'));
    expect(b.agentPage.mock.calls.map((c) => c[1])).toEqual(['controls']);
  });
});

describe('research reports', () => {
  it('opens on an unread report and marks it seen', async () => {
    b.researchList.mockResolvedValue({
      topics: [],
      reports: [{ id: 'r', topic_id: 't', name: 'Çay', made_ms: 0, text: 'Çay 90 lira [1].', sources: [{ title: 'Haber', url: 'https://h.example/' }], unread: true }],
    });
    render(<AgentDrawer />);
    expect(await screen.findByText('Çay 90 lira [1].')).toBeTruthy();
    expect(screen.getByText('Haber')).toBeTruthy();
    expect(b.researchSeen).toHaveBeenCalled();
  });
});
