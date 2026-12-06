import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => cleanup());

// jsdom lacks these; components rely on them.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= RO;

// jsdom has no Web Animations API (el.animate), which auto-animate needs for the tab strip.
// The real behaviour is covered in the desktop e2e suite; here the hook is a no-op ref.
vi.mock('@formkit/auto-animate/react', async () => {
  const { useRef } = await import('react');
  return { useAutoAnimate: () => [useRef(null), () => {}] as const };
});
