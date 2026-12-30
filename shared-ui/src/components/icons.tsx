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
      strokeWidth="1.75"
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
export const CameraIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="7" width="12" height="10" rx="2" />
    <path d="M15 11l6-3v8l-6-3" />
  </Svg>
);
export const MicIcon = (p: P) => (
  <Svg {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3" />
  </Svg>
);
export const PlaceIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11z" />
    <circle cx="12" cy="10" r="2.4" />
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
export const GridIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="3" width="8" height="8" rx="1.5" />
    <rect x="13" y="3" width="8" height="8" rx="1.5" />
    <rect x="3" y="13" width="8" height="8" rx="1.5" />
    <rect x="13" y="13" width="8" height="8" rx="1.5" />
  </Svg>
);
/** Work spaces: sheets lying on each other. */
export const LayersIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 4l8.500 4.200L12 12.500 3.500 8.200 12 4z" />
    <path d="M3.500 12.200l8.500 4.300 8.500-4.300M3.500 16.200l8.500 4.300 8.500-4.300" />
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
export const SidebarIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="3" />
    <path d="M9.5 5v14" />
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
export const ChevronUpIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6.500 14.500 12 9l5.500 5.500" />
  </Svg>
);
export const ChevronDownIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6.500 9.500 12 15l5.500-5.500" />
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
    <path d="M14.5 5.5L8 12l6.5 6.5" />
  </Svg>
);
export const ForwardIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9.5 5.5L16 12l-6.5 6.5" />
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
export const EyeOffIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 4l16 16M9.9 6.3A10 10 0 0112 6c6.400 0 10 6 10 6a17 17 0 01-3 3.500M6.3 7.800C3.600 9.500 2 12 2 12s3.600 6 10 6a10 10 0 004-.800M9.900 9.900a3 3 0 004.200 4.200" />
  </Svg>
);
export const DownloadIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M5 20h14" />
  </Svg>
);
export const SearchIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6.500" />
    <path d="M20 20l-4.200-4.200" />
  </Svg>
);
export const PipIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <rect x="11" y="11" width="8" height="5" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);
/** The whole window drawn into a strip in the corner; the small player of a video is PipIcon. */
export const MiniIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20 4l-6 6M14 5v5h5" />
    <rect x="3" y="15" width="12" height="5" rx="1.5" />
  </Svg>
);
export const PinIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7" />
  </Svg>
);
export const MoonIcon = (p: P) => (
  <Svg {...p}>
    <path d="M19 14.500A8 8 0 019.500 5a8 8 0 109.500 9.500z" />
  </Svg>
);
export const GamepadIcon = (p: P) => (
  <Svg {...p}>
    <path d="M7 8h10a5 5 0 014.8 6.4l-.5 1.8a2.4 2.4 0 01-4.1 1L15 15H9l-2.2 2.2a2.4 2.4 0 01-4.1-1l-.5-1.8A5 5 0 017 8z" />
    <path d="M8 10.5v3M6.5 12h3M15.5 11h.01M17.5 13h.01" />
  </Svg>
);
export const ScanIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M8 10h8M8 14h5" />
  </Svg>
);
export const QrIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2" />
  </Svg>
);
export const EraserIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20 20H9.200a2 2 0 01-1.400-.6l-3.200-3.200a2 2 0 010-2.800l8.800-8.800a2 2 0 012.800 0l3.700 3.700a2 2 0 010 2.800L11.500 19.500" />
    <path d="M9 9l6.500 6.500" />
  </Svg>
);
export const ClockIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 8v4.500l3 1.800" />
  </Svg>
);
export const FolderIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
  </Svg>
);
export const EditIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4zM13.500 6.500l4 4" />
  </Svg>
);
export const MoreIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="5" cy="12" r="1.200" fill="currentColor" />
    <circle cx="12" cy="12" r="1.200" fill="currentColor" />
    <circle cx="19" cy="12" r="1.200" fill="currentColor" />
  </Svg>
);
export const GearIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
    <circle cx="15" cy="8" r="2.800" />
    <circle cx="9" cy="16" r="2.800" />
  </Svg>
);
export const KeyIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="8" cy="15" r="4" />
    <path d="M11 12l8-8M16 7l3 3M13.5 9.5l2 2" />
  </Svg>
);
export const UserIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c0-3.5 3-6 7-6s7 2.5 7 6" />
  </Svg>
);
export const SyncIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h13M14 4l4 4-4 4M20 16H7M10 12l-4 4 4 4" />
  </Svg>
);
export const PuzzleIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 5a2 2 0 014 0h4v4a2 2 0 010 4v6H5v-6a2 2 0 000-4V5h4z" />
  </Svg>
);
export const TrashIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />
  </Svg>
);
export const AlertIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 4l9 16H3l9-16zM12 10v4M12 17v.01" />
  </Svg>
);
export const GlobeIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M4 12h16M12 4c2.500 2.500 2.500 13.500 0 16M12 4c-2.500 2.500-2.500 13.500 0 16" />
  </Svg>
);
export const VolumeIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 9v6h4l5 4V5L8 9H4z" />
    <path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11" />
  </Svg>
);
/** A note: what can be played, whether or not it is heard. */
export const MediaIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 17.5V6l10-2v11.5" />
    <circle cx="6.500" cy="17.500" r="2.500" />
    <circle cx="16.500" cy="15.500" r="2.500" />
  </Svg>
);
export const MuteIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 9v6h4l5 4V5L8 9H4z" />
    <path d="M17 9.5l5 5M22 9.5l-5 5" />
  </Svg>
);
export const CopyIcon = (p: P) => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 012-2h9" />
  </Svg>
);
export const CheckIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const NoteIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 3h9l4 4v14H6a1 1 0 01-1-1V4a1 1 0 011-1z" />
    <path d="M14 3v5h5M8.5 13h7M8.5 17h5" />
  </Svg>
);
export const ActivityIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 12h4l3 7 4-14 3 7h4" />
  </Svg>
);
