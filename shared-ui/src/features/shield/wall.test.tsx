import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { RequestWall } from './RequestWall';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const page = 'https://www.news.example/story';
const row = (host: string, count: number, blocked = false) => ({ host, count, stopped: blocked ? count : 0, blocked });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault({ blocked_hosts: [{ site: 'news.example', host: 'gone.test' }, { site: 'other.example', host: 'else.test' }] }),
    tabs: [makeTab({ id: 'a', url: page })],
    activeTabId: 'a',
  });
  vi.mocked(bridge.wallRequests).mockResolvedValue([row('www.news.example', 9), row('cdn.metrics.test', 4), row('img.news.example', 2)]);
});

describe('the request wall', () => {
  it('lists what the page calls and blocks a host with one click, but never the page itself', async () => {
    render(<RequestWall tabId="a" url={page} />);
    fireEvent.click(await screen.findByRole('button', { name: 'cdn.metrics.test sunucusunu engelle' }));
    expect(bridge.wallBlock).toHaveBeenCalledWith(page, 'cdn.metrics.test', true);
    expect(screen.getByRole('button', { name: 'img.news.example sunucusunu engelle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'www.news.example sunucusunu engelle' })).toBeNull();
    expect(bridge.wallRequests).toHaveBeenCalledWith('a');
  });

  it('keeps a blocked host in the list when the page no longer calls it, so it can be let back', async () => {
    render(<RequestWall tabId="a" url={page} />);
    fireEvent.click(await screen.findByRole('button', { name: 'gone.test sunucusunun engelini kaldır' }));
    expect(bridge.wallBlock).toHaveBeenCalledWith(page, 'gone.test', false);
    expect(screen.queryByText('else.test')).toBeNull();
  });
});
