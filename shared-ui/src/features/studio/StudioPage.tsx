// `kuzgun://studio`: tools for documents and developers. Each part is loaded when opened.

import { lazy, Suspense, useState } from 'react';
import { mark, tx } from '../../lib/lang';

const SECTIONS = [
  { id: 'pdf', name: mark('PDF'), Body: lazy(() => import('./PdfStudio')) },
  { id: 'data', name: mark('Veri'), Body: lazy(() => import('./DataReader')) },
  { id: 'api', name: mark('API'), Body: lazy(() => import('./ApiStation')) },
  { id: 'record', name: mark('Kayıt'), Body: lazy(() => import('./Recorder')) },
  { id: 'proof', name: mark('Kanıt'), Body: lazy(() => import('./Proof')) },
] as const;

export default function StudioPage() {
  const [section, setSection] = useState<(typeof SECTIONS)[number]['id']>('pdf');
  const { Body } = SECTIONS.find((s) => s.id === section)!;
  return (
    <section data-testid="studio" aria-label={tx('Stüdyo')} className="h-full w-full overflow-y-auto bg-obsidian">
      <div className="mx-auto max-w-4xl px-6 py-5">
        <h1 className="text-lg font-semibold">{tx('Stüdyo')}</h1>
        <div role="tablist" aria-label={tx('Stüdyo')} className="my-3 flex flex-wrap gap-1 border-b border-line pb-2">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={section === s.id}
              onClick={() => setSection(s.id)}
              className={`min-h-8 cursor-pointer rounded-md px-3 text-[13px] ${section === s.id ? 'bg-accent/15 text-accent' : 'text-ink-dim hover:text-ink'}`}
            >
              {tx(s.name)}
            </button>
          ))}
        </div>
        <Suspense fallback={null}>
          <Body />
        </Suspense>
      </div>
    </section>
  );
}
