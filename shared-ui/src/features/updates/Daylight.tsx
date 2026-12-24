/** A coast at first light. The sun stands as high as the update has come; it moves only when that changes. */
export function Daylight({ height }: { height: number }) {
  return (
    <svg viewBox="0 0 420 138" preserveAspectRatio="xMaxYMin slice" aria-hidden="true" focusable="false" className="kz-daylight pointer-events-none absolute inset-x-0 top-0 h-[calc(100%-66px)] w-full">
      <defs>
        <clipPath id="kz-above-sea">
          <rect width="420" height="104" />
        </clipPath>
      </defs>
      <g clipPath="url(#kz-above-sea)">
        <g className="kz-daylight-sun" style={{ transform: `translateY(${(1 - height) * 46}px)` }}>
          <circle cx="312" cy="66" r="22" className="fill-accent/12 stroke-accent" strokeWidth="1.25" />
          <circle cx="312" cy="66" r="36" fill="none" className="stroke-accent/35" strokeWidth="1" />
          <circle cx="312" cy="66" r="52" fill="none" className="stroke-accent/18" strokeWidth="1" />
        </g>
      </g>
      {/* The land stands before the sun. */}
      <path className="kz-daylight-ground" d="M420 60c-14 2-20 12-32 15-10 3-15 1-24 9-7 6-12 9-20 13-5 3-10 6-16 7h92z" />
      <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
        <path opacity=".55" d="M420 60c-14 2-20 12-32 15-10 3-15 1-24 9-7 6-12 9-20 13-5 3-10 6-16 7H150" />
        <path opacity=".32" d="M420 80c-12 1-17 8-28 11-9 2-14 7-26 13" />
        <path opacity=".3" d="M282 113h60M296 121h34M306 129h15" />
      </g>
    </svg>
  );
}
