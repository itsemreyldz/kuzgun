// "What is new", from the release notes the signed manifest brought. They are read as words: no page, no picture, no address.
import { Button, Modal } from '../../components/ui';
import { language, tx } from '../../lib/lang';
import { useUI } from '../../store';
import { fixesSecurity, grouped, spoken } from './notes';
import { day } from './say';

export function NoteList({ notes }: { notes: string | null }) {
  const groups = grouped(spoken(notes, language()));
  if (!groups.length) return <p className="text-[13px] text-ink-dim">{tx('Bu sürüm için not yazılmamış.')}</p>;
  return (
    <div className="space-y-4 text-[13px]">
      {groups.map((g, i) => (
        <section key={i}>
          {g.title && <h4 className="mb-1 font-semibold">{g.title}</h4>}
          <ul className="space-y-1.5 text-pretty text-ink-dim">
            {g.points.map((p, n) => (
              <li key={n} className="kz-note break-words">
                {p}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The news of a release: one that waits, or the one that was installed last. */
export function NewsDialog({ notes, date, onClose }: { notes: string | null; date: string | null; onClose: () => void }) {
  return (
    <Modal title={tx('KUZGUN Lykia’da yenilikler')} description={date ? day(date) : undefined} onClose={onClose}>
      <div className="mt-4 max-h-[50vh] overflow-y-auto pr-1">
        {fixesSecurity(notes) && <p className="mb-3 text-[13px] font-medium">{tx('Güvenlik düzeltmesi içerir.')}</p>}
        <NoteList notes={notes} />
      </div>
      <div className="mt-5 flex justify-end">
        <Button variant="primary" onClick={onClose}>
          {tx('Kapat')}
        </Button>
      </div>
    </Modal>
  );
}

/** One line on the new tab after a major or minor update; a correction says nothing. */
export function JustUpdated({ onShow }: { onShow: () => void }) {
  return (
    <section aria-label={tx('KUZGUN Lykia güncellendi.')} data-testid="just-updated" className="kz-resume mx-auto flex w-full max-w-[620px] items-center gap-2 rounded-xl py-2 pl-4 pr-2">
      <p className="min-w-0 flex-1 text-[13px] font-semibold">{tx('KUZGUN Lykia güncellendi.')}</p>
      <Button variant="quiet" onClick={() => void useUI.getState().seenUpdate()}>
        {tx('Kapat')}
      </Button>
      <Button variant="primary" onClick={onShow}>
        {tx('Yenilikleri göster')}
      </Button>
    </section>
  );
}
