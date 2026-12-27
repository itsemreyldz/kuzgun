// `kuzgun://studio`: tools for documents and developers. Each part is loaded when opened.

import { useState, type ComponentType } from 'react';
import { part } from '../../lib/part';
import { mark, tx } from '../../lib/lang';
import { keptDrawing } from '../draw/kept';

/** Only the PDF part has something to hand to the drawing part. */
type Part = ComponentType<{ toDrawing?: () => void }>;

const SECTIONS = [
  { id: 'pdf', name: mark('PDF'), Body: part(() => import('./PdfStudio')) },
  { id: 'draw', name: mark('Çizim'), Body: part(() => import('../draw/DrawStudio')) },
  { id: 'data', name: mark('Veritabanı'), Body: part(() => import('./DataReader')) },
  { id: 'api', name: mark('İstek dene'), Body: part(() => import('./ApiStation')) },
  { id: 'record', name: mark('Ekran kaydı'), Body: part(() => import('./Recorder')) },
  { id: 'proof', name: mark('Sayfa kanıtı'), Body: part(() => import('./Proof')) },
] as const;

export default function StudioPage() {
  const [section, setSection] = useState<(typeof SECTIONS)[number]['id']>(() => (keptDrawing() ? 'draw' : 'pdf'));
  const Body = SECTIONS.find((s) => s.id === section)!.Body as Part;
  return (
    <section data-testid="studio" aria-label={tx('Stüdyo')} className="h-full w-full overflow-y-auto bg-obsidian">
      <div className={`mx-auto px-6 py-5 ${section === 'draw' ? 'max-w-[1600px]' : 'max-w-4xl'}`}>
        <h1 className="text-[1.75rem] font-semibold tracking-tight">{tx('Stüdyo')}</h1>
        <div role="tablist" aria-label={tx('Stüdyo')} className="kz-segments my-4">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={section === s.id}
              onClick={() => setSection(s.id)}
              className="kz-segment"
            >
              {tx(s.name)}
            </button>
          ))}
        </div>
          <Body toDrawing={() => setSection('draw')} />
      </div>
    </section>
  );
}
