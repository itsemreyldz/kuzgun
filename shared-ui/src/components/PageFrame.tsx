import type { ReactNode } from 'react';

/** The frame of one of KUZGUN's own pages that was a side panel before: a title over a column that scrolls inside. */
export function PageFrame({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} aria-label={title} className="flex h-full min-h-0 w-full justify-center overflow-hidden bg-obsidian">
      <div className="flex h-full min-h-0 w-full max-w-3xl flex-col border-x border-line bg-surface/40">
        <h1 className="shrink-0 px-4 pb-2 pt-5 text-lg font-semibold">{title}</h1>
        {children}
      </div>
    </section>
  );
}
