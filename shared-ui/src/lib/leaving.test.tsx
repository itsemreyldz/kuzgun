import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '../components/ui';
import { resetUIForTests, useUI } from '../store';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const animate = vi.fn(() => ({}) as Animation);
const copies = () => document.querySelectorAll('body > [aria-hidden="true"][inert]').length;

beforeEach(() => {
  resetUIForTests();
  useUI.setState({ phase: 'unlocked' });
  animate.mockClear();
  HTMLElement.prototype.animate = animate;
});
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  delete document.documentElement.dataset.motion;
  document.querySelectorAll('body > [aria-hidden="true"]').forEach((el) => el.remove());
});

const dialog = () => render(<Modal title="Ayrıntı" onClose={() => {}}><input name="x" aria-label="Alan" /></Modal>);

describe('leaving', () => {
  it('shows a copy that nobody can find or reach, and takes it away again', () => {
    dialog().unmount();
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    expect(copies()).toBe(1);
    act(() => (animate.mock.results[0]!.value as Animation).onfinish!({} as AnimationPlaybackEvent));
    expect(copies()).toBe(0);
  });

  it('leaves nothing behind when the vault is locked, in panic, or with motion off', () => {
    let view = dialog();
    act(() => useUI.setState({ phase: 'locked' }));
    view.unmount();
    view = dialog();
    act(() => useUI.setState({ phase: 'unlocked', ghost: true }));
    view.unmount();
    act(() => useUI.setState({ ghost: false }));
    document.documentElement.dataset.motion = 'off';
    dialog().unmount();
    expect(copies()).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });
});
