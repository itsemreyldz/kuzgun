// What can be brought over from another browser: bookmarks, open tabs and a password
// file. Shared by the "move over" dialog and the last step of the first run.

import { useEffect, useState } from 'react';
import { bridge } from '../lib/bridge';
import { tx } from '../lib/lang';
import type { ImportPreview as Preview, ImportSource } from '../lib/types';
import { useUI, vaultTurn } from '../store';
import { ImportPreviewList } from './ImportPreviewList';
import { Button } from './ui';

const check = 'h-4 w-4 accent-[var(--kz-accent)]';

function CsvLogins() {
  const [done, setDone] = useState('');
  const [deletable, setDeletable] = useState(false);
  const run = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      setDone(tx('Olmadı: {0}', (e as { message?: string }).message ?? tx('dosya okunamadı')));
    }
  };
  return (
    <section aria-label={tx('Parolalar')} className="mt-4 border-t border-line pt-3">
      <h3 className="text-[13px] font-semibold">{tx('Parolalar')}</h3>
      <p className="mt-1 text-xs text-ink-dim">
        {tx('Diğer tarayıcıda parola yöneticisini açıp “Dışa aktar” ile bir CSV dosyası kaydedin, sonra burada seçin.')}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          onClick={() =>
            void run(async () => {
              const keep = vaultTurn();
              const result = await bridge.importPasswordsCsv();
              if (!result || !keep(result.view)) return;
              setDone(tx('{0} parola eklendi ({1} zaten vardı, {2} atlandı).', result.report.added, result.report.duplicates, result.report.skipped));
              setDeletable(true);
            })
          }
        >
          {tx('Parola dosyası seç')}
        </Button>
        {deletable && (
          <Button
            variant="danger"
            onClick={() =>
              void run(async () => {
                await bridge.importDeleteCsv();
                setDeletable(false);
                setDone(tx('CSV dosyası silindi.'));
              })
            }
          >
            {tx('CSV dosyasını sil')}
          </Button>
        )}
      </div>
      {done && (
        <p role="status" className="mt-2 text-xs">
          {done}
          {deletable && tx(' Dosyada parolalarınız açık yazılı; silmenizi öneririz.')}
        </p>
      )}
    </section>
  );
}

/**
 * `onDone` is told when something was brought over; `onDismiss`, if given, adds a button to
 * leave without importing.
 */
export function ImportPicker({ onDone, onDismiss }: { onDone?: () => void; onDismiss?: () => void }) {
  const [found, setFound] = useState<ImportSource[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void bridge.importSources().then(setFound, () => setFound([]));
    // However the dialog goes away, what was read for it goes too.
    return () => void bridge.importCancel().catch(() => {});
  }, []);

  const work = async (run: () => Promise<void>, failed = tx('Tarayıcının dosyaları okunamadı.')) => {
    setBusy(true);
    setError('');
    try {
      await run();
    } catch {
      setError(failed);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string) =>
    setChosen((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  if (preview) {
    return (
      <ImportPreviewList
        preview={preview}
        busy={busy}
        onCancel={() => {
          setPreview(null);
          void bridge.importCancel().catch(() => {});
        }}
        onBring={(rows, tabs) =>
          void work(async () => {
            const done = await useUI.getState().bringBookmarks(preview.turn, rows, tabs);
            // A preview is used up by its import, whatever came of it.
            setPreview(null);
            if (done) onDone?.();
          })
        }
      />
    );
  }
  return (
    <>
      {found === null ? (
        <p className="mt-4 text-[13px] text-ink-dim" role="status">
          {tx('Tarayıcılar aranıyor…')}
        </p>
      ) : found.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-dim">{tx('Bu bilgisayarda Chrome, Edge, Brave veya Firefox verisi bulunamadı.')}</p>
      ) : (
        <section aria-label={tx('Tarayıcılar')} className="mt-4">
          <p className="text-xs text-ink-dim">{tx('Bir tarayıcının yer imleri ve açık sekmeleri, ancak onu seçip “Oku” deyince okunur.')}</p>
          <fieldset className="mt-2">
            <legend className="sr-only">{tx('Aktarılacak tarayıcılar')}</legend>
            {found.map((s) => (
              <label key={s.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={chosen.has(s.id)} onChange={() => toggle(s.id)} className={check} />
                {s.name}
              </label>
            ))}
          </fieldset>
          <Button className="mt-2" disabled={busy || chosen.size === 0} onClick={() => void work(async () => setPreview(await bridge.importPreview([...chosen])))}>
            {busy ? tx('Okunuyor…') : tx('Oku')}
          </Button>
        </section>
      )}
      <section aria-label={tx('Yer imi dosyası')} className="mt-4 border-t border-line pt-3">
        <h3 className="text-[13px] font-semibold">{tx('Yer imi dosyası')}</h3>
        <p className="mt-1 text-xs text-ink-dim">{tx('Her tarayıcı yer imlerini bir HTML dosyasına aktarabilir. Dosyayı burada seçin.')}</p>
        <Button
          className="mt-2"
          disabled={busy}
          onClick={() =>
            void work(async () => {
              const read = await bridge.importPreviewFile();
              if (read) setPreview(read);
            }, tx('Dosya okunamadı ya da içinde yer imi yok.'))
          }
        >
          {tx('HTML dosyası seç')}
        </Button>
      </section>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger-ink">
          {error}
        </p>
      )}
      <CsvLogins />
      {onDismiss && (
        <div className="mt-5 flex justify-end">
          <Button variant="quiet" onClick={onDismiss} data-autofocus>
            {found?.length === 0 ? tx('Kapat') : tx('Şimdi değil')}
          </Button>
        </div>
      )}
    </>
  );
}
