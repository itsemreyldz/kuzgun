import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memo } from '../store/memo';
import { motionNow } from './moves';
import { forgetPlaces, useKept, useReturn } from './places';

function List({ rows }: { rows: string[] }) {
  const [query, setQuery] = useKept('test', 'query', '');
  const box = useRef<HTMLDivElement>(null);
  useReturn('test', box);
  return (
    <>
      <input aria-label="ara" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div ref={box} data-testid="box">
        {rows.map((r) => (
          <div key={r} data-row={r}>
            <button type="button">{r} aç</button>
            <button type="button">{r} sil</button>
          </div>
        ))}
      </div>
    </>
  );
}
const settle = () => act(() => void vi.advanceTimersByTime(1));
beforeEach(() => {
  vi.useFakeTimers();
  forgetPlaces();
  motionNow.trace = true;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Search, scroll, use the second key of a row, and leave. */
function visit() {
  const { unmount } = render(<List rows={['a', 'b', 'c']} />);
  settle();
  fireEvent.change(screen.getByLabelText('ara'), { target: { value: 'kuş' } });
  const box = screen.getByTestId('box');
  box.scrollTop = 40;
  fireEvent.scroll(box);
  fireEvent.click(screen.getByText('b sil'));
  unmount();
}

describe('coming back to a list', () => {
  it('finds the search, the place and the key that was used, with one light on its row', () => {
    visit();
    render(<List rows={['a', 'b', 'c']} />);
    settle();
    expect(screen.getByLabelText('ara')).toHaveValue('kuş');
    expect(screen.getByTestId('box').scrollTop).toBe(40);
    expect(screen.getByText('b sil')).toHaveFocus();
    expect(document.querySelectorAll('.kz-trace')).toHaveLength(1);
  });

  it('goes to the neighbour of a row that is gone', () => {
    visit();
    render(<List rows={['a', 'c']} />);
    settle();
    expect(screen.getByText('c aç')).toHaveFocus();
  });

  it('shows no light where it is switched off, and still gives the focus back', () => {
    visit();
    motionNow.trace = false;
    render(<List rows={['a', 'b', 'c']} />);
    settle();
    expect(document.querySelector('.kz-trace')).toBeNull();
    expect(screen.getByText('b sil')).toHaveFocus();
  });

  it.each([
    ['another opening of the vault', () => void memo.vaultEpoch++],
    ['a lock', forgetPlaces],
    ['a long time', () => void vi.advanceTimersByTime(11 * 60_000)],
  ])('remembers nothing after %s', (_, pass) => {
    visit();
    pass();
    render(<List rows={['a', 'b', 'c']} />);
    settle();
    expect(screen.getByLabelText('ara')).toHaveValue('');
    expect(screen.getByTestId('box').scrollTop).toBe(0);
    expect(document.body).toHaveFocus();
  });
});
