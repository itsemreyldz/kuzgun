import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ModuleBoundary } from '../components/ModuleBoundary';
import { part } from './part';

const Hello = ({ name }: { name: string }) => <p>Merhaba {name}</p>;

describe('a part loaded when it is first shown', () => {
  it('is on screen as soon as it has arrived, and at once the next time', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(async () => ({ default: Hello }));
      const Part = part(load, () => <p>bekliyor</p>);
      const first = render(<Part name="Ada" />);
      expect(screen.getByText('bekliyor')).toBeInTheDocument();
      // No clock moves here: nothing but the arrival may be waited for.
      await act(async () => {});
      expect(screen.getByText('Merhaba Ada')).toBeInTheDocument();
      first.unmount();
      render(<Part name="Can" />);
      expect(screen.getByText('Merhaba Can')).toBeInTheDocument();
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells the boundary when it cannot be loaded, and is asked for again after that', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn<() => Promise<{ default: typeof Hello }>>().mockRejectedValueOnce(new Error('kayıp dosya')).mockResolvedValue({ default: Hello });
    const Part = part(load);
    render(<ModuleBoundary><Part name="Ada" /></ModuleBoundary>);
    fireEvent.click(await screen.findByRole('button'));
    expect(await screen.findByText('Merhaba Ada')).toBeInTheDocument();
    quiet.mockRestore();
  });
});
