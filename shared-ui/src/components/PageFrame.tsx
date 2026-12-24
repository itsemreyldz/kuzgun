import type { ReactNode } from 'react';

/** The frame of one of KUZGUN's own pages that was a side panel before: a title over a column that scrolls inside. */
export function PageFrame({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} aria-label={title} className="flex h-full min-h-0 w-full justify-center overflow-hidden bg-obsidian">
      <div className="kz-page flex h-full min-h-0 w-full max-w-[820px] flex-col px-2 sm:px-6">
        <h1 className="shrink-0 px-2 text-[26px] font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </section>
  );
}
