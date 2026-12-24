// A part of the interface that is loaded when it is first shown.
//
// Not `React.lazy`: once a Suspense fallback has been on screen, React holds the real content back
// until 300 ms have passed, however soon it arrives. Our parts lie on this computer and arrive in a
// few milliseconds, so every first menu, panel and page was a third of a second late for nothing.

import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

export function part<P extends object = object>(load: () => Promise<{ default: ComponentType<P> }>, waiting?: () => ReactNode): ComponentType<P> {
  let Ready: ComponentType<P> | null = null;
  return function Part(props: P) {
    const [, redraw] = useState(false);
    const [failed, setFailed] = useState<{ error: unknown } | null>(null);
    useEffect(() => {
      if (Ready) return;
      let here = true;
      load().then(
        (module) => {
          Ready = module.default;
          if (here) redraw(true);
        },
        (error: unknown) => here && setFailed({ error }),
      );
      return () => {
        here = false;
      };
    }, []);
    // The boundary around it shows the card that starts the module again.
    if (failed) throw failed.error;
    return Ready ? <Ready {...props} /> : (waiting?.() ?? null);
  };
}
