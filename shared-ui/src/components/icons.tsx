import type { SVGProps } from 'react';

// Small stroke icon set (24×24, currentColor). Decorative by default; pair with
// an aria-label on the surrounding control.
type P = SVGProps<SVGSVGElement>;

function Svg(props: P) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    />
  );
}

export const ShieldIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3l7 3v5c0 4.5-2.9 8.2-7 10-4.1-1.8-7-5.5-7-10V6l7-3z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);
export const GhostIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 20V10a6 6 0 0112 0v10l-2.5-2-1.8 2-1.7-2-1.7 2-1.8-2L6 20z" />
    <circle cx="10" cy="11" r="0.8" fill="currentColor" />
    <circle cx="14" cy="11" r="0.8" fill="currentColor" />
  </Svg>
);
export const EyeIcon = (p: P) => (
  <Svg {...p}>
    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Svg>
);
export const PlusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const CloseIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const LockIcon = (p: P) => (
  <Svg {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </Svg>
);
export const PaletteIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3a9 9 0 100 18c1.4 0 2-1 1.6-2-.4-1 .2-2 1.4-2H17a4 4 0 004-4c0-5-4-10-9-10z" />
    <circle cx="8" cy="11" r="1" fill="currentColor" />
    <circle cx="12" cy="7.5" r="1" fill="currentColor" />
    <circle cx="16" cy="11" r="1" fill="currentColor" />
  </Svg>
);
export const SplitIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M12 4v16" />
  </Svg>
);
export const SparkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    <path d="M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z" />
  </Svg>
);
export const RingIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="2.5" />
    <path d="M12 4v2.5M20 12h-2.5M12 20v-2.5M4 12h2.5" />
  </Svg>
);
export const RefreshIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20 11a8 8 0 10-2.3 5.7" />
    <path d="M20 5v6h-6" />
  </Svg>
);
export const StarIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8L3.5 9.7l5.9-.9L12 3.5z" />
  </Svg>
);
export const ArrowIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);
export const FingerprintIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 10a6 6 0 0112 0v2M9 20c0-3 0-5 3-5s3 2 3 5M12 11v4M4 14c0-1 .2-2 .5-3M20 14c0 2-.4 3.5-1 5" />
  </Svg>
);
export const CookieIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3a9 9 0 109 9 4 4 0 01-4-4 4 4 0 01-5-5z" />
    <circle cx="9" cy="12" r="1" fill="currentColor" />
    <circle cx="14" cy="15" r="1" fill="currentColor" />
  </Svg>
);
export const BackIcon = (p: P) => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);
export const ForwardIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);
export const MinimizeIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 12h12" />
  </Svg>
);
export const MaximizeIcon = (p: P) => (
  <Svg {...p}>
    <rect x="6" y="6" width="12" height="12" rx="1.5" />
  </Svg>
);
export const RestoreIcon = (p: P) => (
  <Svg {...p}>
    <rect x="5" y="9" width="10" height="10" rx="1.5" />
    <path d="M9 9V6.5A1.5 1.5 0 0110.5 5H17.5A1.5 1.5 0 0119 6.5V13.5A1.5 1.5 0 0117.5 15H15" />
  </Svg>
);
