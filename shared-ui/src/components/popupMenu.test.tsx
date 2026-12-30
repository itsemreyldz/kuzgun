import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { bridge } from '../lib/bridge';
import { buildSpecs, panes } from '../lib/panes';
import { resetBridgeMock } from '../test/bridgeMock';
import type { MenuPayload, PopupAction } from '../lib/popupTypes';
import { StarIcon } from './icons';
import { Menu } from './Menu';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
vi.mock('../lib/nativeShell', () => ({ isNativeShell: () => true }));

const b = vi.mocked(bridge);

let choose: (a: PopupAction) => void = () => {};
let closed: (serial: number) => void = () => {};
const stops = { action: vi.fn(), closed: vi.fn() };

beforeEach(() => {
  resetBridgeMock();
  b.onPopupAction.mockImplementation(async (cb) => {
    choose = cb as (a: PopupAction) => void;
    return stops.action;
  });
  b.onPopupClosed.mockImplementation(async (cb) => {
    closed = cb;
    return stops.closed;
  });
  stops.action.mockClear();
  stops.closed.mockClear();
});

const opened = async (): Promise<MenuPayload> => {
  await waitFor(() => expect(b.popupOpen).toHaveBeenCalled());
  return b.popupOpen.mock.calls[0]![2] as MenuPayload;
};

describe('a menu in the native shell', () => {
  it('reconciles a close before the open reply, ignoring older serials and late clicks', async () => {
    let resolve!: (serial: number) => void;
    b.popupOpen.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const onClose = vi.fn();
    const run = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run }]} />);
    await opened();
    closed(6);
    closed(7);
    expect(onClose).not.toHaveBeenCalled();
    resolve(7);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    closed(7);
    choose({ do: 'menu', id: '0' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it('Escape before it has the keyboard gives it up, and nothing else hears the key', async () => {
    let resolve!: (serial: number) => void;
    b.popupOpen.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const [onClose, below] = [vi.fn(), vi.fn()];
    window.addEventListener('keydown', below);
    const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const view = render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[]} />);
    await opened();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(below).not.toHaveBeenCalled();
    resolve(9);
    await waitFor(() => expect(b.popupClose).toHaveBeenCalledWith(9));
    escape();
    expect(below).toHaveBeenCalledTimes(1);
    view.unmount();
    // Up, but the keyboard is still here.
    b.popupOpen.mockResolvedValueOnce(10);
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[]} />);
    await waitFor(() => expect(b.popupOpen).toHaveBeenCalledTimes(2));
    await act(async () => {});
    escape();
    expect(b.popupClose).toHaveBeenLastCalledWith(10);
    expect(onClose).toHaveBeenCalledTimes(2);
    window.removeEventListener('keydown', below);
  });

  it('closes only its own serial when the opener unmounts before the open reply', async () => {
    let resolve!: (serial: number) => void;
    b.popupOpen.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const onClose = vi.fn();
    const view = render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[]} />);
    await opened();
    view.unmount();
    resolve(42);
    await waitFor(() => expect(b.popupClose).toHaveBeenCalledWith(42));
    expect(stops.action).toHaveBeenCalledTimes(1);
    expect(stops.closed).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not end twice when the window closes just after a choice', async () => {
    const onClose = vi.fn();
    const run = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run }]} />);
    await opened();
    choose({ do: 'menu', id: '0' });
    closed(7);
    expect(run).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('releases partial subscriptions and ends the session if a listener fails', async () => {
    b.onPopupClosed.mockRejectedValueOnce(new Error('listener unavailable'));
    const onClose = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[]} />);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(stops.action).toHaveBeenCalledTimes(1);
    expect(b.popupOpen).not.toHaveBeenCalled();
  });

  it('floats in the popup window with plain data and never hides the pages', async () => {
    const run = vi.fn();
    panes.setTabs([{ id: 't1', url: 'https://a.test/', isPrivate: false }]);
    panes.setRect('t1', { x: 0, y: 80, w: 800, h: 500 });
    render(
      <Menu
        label="Araçlar"
        at={{ x: 40, y: 90 }}
        onClose={() => {}}
        items={[
          { label: 'Yer imleri', icon: <StarIcon width={14} height={14} />, hint: 'Ctrl+B', run },
          { label: 'Gece modu', checked: true, separated: true, run },
          { label: 'Alt', items: [{ label: 'İç', run }] },
        ]}
      />,
    );
    const payload = await opened();
    expect(b.popupOpen.mock.calls[0]![0]).toBe('menu');
    expect(b.popupOpen.mock.calls[0]![1]).toEqual({ x: 40, y: 86, w: 1, h: 4 });
    expect(payload.label).toBe('Araçlar');
    expect(payload.items.map((i) => [i.id, i.label, i.hint, i.checked, i.separated])).toEqual([
      ['0', 'Yer imleri', 'Ctrl+B', undefined, undefined],
      ['1', 'Gece modu', undefined, true, true],
      ['2', 'Alt', undefined, undefined, undefined],
    ]);
    expect(payload.items[0]!.icon).toMatch(/^<svg/);
    expect(payload.items[2]!.items).toEqual([expect.objectContaining({ id: '2.0', label: 'İç' })]);
    expect(JSON.stringify(payload)).not.toContain('function');
    expect(buildSpecs()[0]!.rect).not.toBeNull();
    panes.setTabs([]);
  });

  it('runs the line that was chosen, then closes', async () => {
    const first = vi.fn();
    const inner = vi.fn();
    const onClose = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run: first }, { label: 'B', items: [{ label: 'C', run: inner }] }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'menu', id: '1.0' });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('still knows its lines after the page that holds it draws again', async () => {
    const run = vi.fn();
    const items = [{ label: 'A', run }];
    const view = render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={items} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    view.rerender(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={items} />);
    choose({ do: 'menu', id: '0' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('only closes when the popup went away without a choice', async () => {
    const run = vi.fn();
    const onClose = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupClosed).toHaveBeenCalled());
    closed(7);
    expect(onClose).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('does not take the closing of the menu it replaced for its own', async () => {
    const onClose = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run: () => {} }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupClosed).toHaveBeenCalled());
    closed(6);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives up quietly when the popup was not opened', async () => {
    b.popupOpen.mockResolvedValueOnce(null);
    const onClose = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={onClose} items={[{ label: 'A', run: () => {} }]} />);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('does not close a newer popup when a choice has already closed it', async () => {
    const view = render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={[{ label: 'A', run: () => {} }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'menu', id: '0' });
    view.unmount();
    expect(b.popupClose).not.toHaveBeenCalled();
  });

  it('ignores a choice it has no line for', async () => {
    const run = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={[{ label: 'A', run }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'menu', id: '9' });
    choose({ do: 'menu', id: '0.3' });
    expect(run).not.toHaveBeenCalled();
  });

  it('does not run a disabled line', async () => {
    const run = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={[{ label: 'A', disabled: true, run }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'menu', id: '0' });
    expect(run).not.toHaveBeenCalled();
  });

  it('takes the popup away when it is removed while open', async () => {
    const view = render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={[{ label: 'A', run: () => {} }]} />);
    await opened();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    view.unmount();
    await waitFor(() => expect(b.popupClose).toHaveBeenCalled());
    expect(stops.action).toHaveBeenCalled();
  });

  it('passes a slider changed in the popup to its owner', async () => {
    const onChange = vi.fn();
    render(<Menu label="x" at={{ x: 0, y: 0 }} onClose={() => {}} items={[]} slider={{ label: 'Ses', value: 40, max: 100, step: 5, onChange }} />);
    const payload = await opened();
    expect(payload.slider).toEqual({ label: 'Ses', value: 40, max: 100, step: 5 });
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'slider', value: 65 });
    expect(onChange).toHaveBeenCalledWith(65);
  });
});
