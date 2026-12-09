// How tall the top bar is right now, for whatever starts right below it (side drawers).

import { useCallback, useEffect, useRef } from 'react';

/** Where the `--kz-top` variable is read: drawers sit at `top-[var(--kz-top,81px)]`. */
export function useTopHeight() {
  const element = useRef<HTMLElement | null>(null);

  const publish = useCallback(() => {
    const height = element.current?.getBoundingClientRect().height ?? 0;
    // jsdom and a hidden window measure 0: leave the last known value.
    if (height > 0) document.documentElement.style.setProperty('--kz-top', `${Math.round(height)}px`);
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(publish);
    if (element.current) observer.observe(element.current);
    publish();
    return () => observer.disconnect();
  }, [publish]);

  return useCallback(
    (node: HTMLElement | null) => {
      element.current = node;
      publish();
    },
    [publish],
  );
}
