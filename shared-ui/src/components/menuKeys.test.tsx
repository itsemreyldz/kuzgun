import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MenuInPage } from './MenuInPage';
import MenuKind from '../popup/kinds/MenuKind';
import PaletteKind from '../popup/kinds/PaletteKind';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const payload = {
  label: 'Menu',
  slider: { label: 'Volume', max: 300, step: 5, value: 100 },
  items: [
    { id: '0', label: 'First' },
    { id: '1', label: 'Other', items: [{ id: '1.0', label: 'Child' }] },
  ],
};
function show(popup: boolean) {
  const close = vi.fn();
  render(popup ? <MenuKind payload={payload} onChoose={close} /> :
    <MenuInPage {...payload} slider={{ ...payload.slider, onChange: vi.fn() }} at={{ x: 0, y: 0 }} onClose={close} />);
  return close;
}
for (const popup of [false, true]) {
  it('leaves range navigation to the slider, popup=' + popup, () => {
    show(popup);
    const slider = screen.getByRole('slider');
    slider.focus();
    for (const key of ['Home', 'End', 'ArrowUp', 'ArrowDown']) {
      expect(fireEvent.keyDown(slider, { key })).toBe(true);
      expect(slider).toHaveFocus();
    }
  });
  it('restores submenu focus, popup=' + popup, () => {
    const close = show(popup);
    for (const key of ['Escape', 'ArrowLeft']) {
      const parent = screen.getByRole('menuitem', { name: 'Other' });
      parent.focus();
      fireEvent.keyDown(parent, { key: 'ArrowRight' });
      const child = screen.getByRole('menuitem', { name: 'Child' });
      expect(child).toHaveFocus();
      fireEvent.keyDown(child, { key });
      expect(screen.getByRole('menuitem', { name: 'Other' })).toHaveFocus();
      expect(close).not.toHaveBeenCalled();
    }
  });
}
it('does not launch the first command while composing text', () => {
  const choose = vi.fn();
  render(<PaletteKind rows={[{ id: '1', title: 'Example', group: 'Komutlar' }]} onChoose={choose} />);
  const input = screen.getByRole('combobox');
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(choose).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(choose).toHaveBeenCalledWith('1');
});
