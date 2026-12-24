import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { bridge } from '../../lib/bridge';
import { resetBridgeMock } from '../../test/bridgeMock';
import { calculate, written } from './calc';
import Launcher from './Launcher';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

describe('the calculator', () => {
  it('knows the order of operations, decimals with a comma and percentages', () => {
    expect(calculate('2+3*4')).toBe(14);
    expect(calculate('(2+3)×4')).toBe(20);
    expect(calculate('1,5 * 4')).toBe(6);
    expect(calculate('200 * 18%')).toBe(36);
    expect(calculate('2^3^2')).toBe(512);
    expect(calculate('-2^2')).toBe(-4);
    expect(written(calculate('0.1+0.2')!)).toBe('0.3');
  });

  it('says nothing to what is not a sum', () => {
    for (const text of ['', '42', 'isbank', '1+', '(1+2', '2 2', '1/0', 'alert(1)', '2+x']) expect(calculate(text), text).toBeNull();
  });
});

describe('the quick bar', () => {
  beforeEach(() => resetBridgeMock());

  it('copies a login through the shell and opens a page', async () => {
    b.spotlightSearch.mockResolvedValue([
      { kind: 'login', id: 'p1', title: 'Banka', detail: 'deniz', url: 'https://b.example/' },
      { kind: 'bookmark', id: 'b1', title: 'Site', detail: 'https://s.example/', url: 'https://s.example/' },
    ]);
    b.spotlightCopy.mockResolvedValue(30);
    b.spotlightOpen.mockResolvedValue(undefined);
    render(<Launcher locked={false} />);
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'ban' } });
    await screen.findByText('Banka');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(b.spotlightCopy).toHaveBeenCalledWith('p1');
    expect((await screen.findByRole('status')).textContent).toContain('30');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(b.spotlightOpen).toHaveBeenCalledWith('https://s.example/');
  });

  it('is only as tall as what it shows', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 111.4 } as DOMRect);
    render(<Launcher locked={false} />);
    expect(b.spotlightFit).toHaveBeenCalledWith(112);
    expect(screen.getByRole('listbox', { hidden: true })).toHaveClass('hidden');
    tall.mockRestore();
  });

  it('only calculates while the vault is locked', () => {
    render(<Launcher locked />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '6*7' } });
    expect(screen.getByTestId('launcher-sum').textContent).toBe('= 42');
    expect(b.spotlightSearch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Çevir' })).toBeNull();
  });
});
