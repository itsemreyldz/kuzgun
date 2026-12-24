import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NO_WALLPAPER, WALLPAPERS } from '../../lib/wallpapers';
import { pictureOf } from '../../lib/wallpaperFiles';
import { Backdrop } from './Backdrop';

describe('the picture behind a page', () => {
  it('has a small copy for every choice, and the choices show nothing larger', () => {
    for (const w of WALLPAPERS) for (const side of ['light', 'dark'] as const) expect(pictureOf(w.id, side, true), w.id).toMatch(/small\/[\w-]+\.webp/);
    render(<Backdrop choice={{ ...NO_WALLPAPER, id: 'aurora' }} side="dark" thumb />);
    expect((screen.getByTestId('backdrop').firstChild as HTMLImageElement).src).toMatch(/small\/aurora\.webp/);
  });

  it('stays as wide as the window beside a panel, so it is not worked out again', () => {
    render(<Backdrop choice={{ ...NO_WALLPAPER, id: 'aurora' }} side="dark" still />);
    expect(screen.getByTestId('backdrop').firstChild).toHaveClass('w-screen', 'will-change-transform');
  });
});
