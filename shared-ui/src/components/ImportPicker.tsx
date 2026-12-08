// What can be brought over from another browser: bookmarks, open tabs and a password
// file. Shared by the "move over" dialog and the last step of the first run.

import { useEffect, useState } from 'react';
import { bridge } from '../lib/bridge';
import { tx } from '../lib/lang';
import type { ImportSource } from '../lib/types';
import { useUI } from '../store';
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
              const result = await bridge.importPasswordsCsv();
              if (!result) return;
              useUI.setState({ vault: result.view });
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
 * `onDone` is told when something was brought over without bookmarks (which report
 * themselves); `onDismiss`, if given, adds a button to leave without importing.
 */
export function ImportPicker({ onDone, onDismiss }: { onDone: () => void; onDismiss?: () => void }) {
  const [found, setFound] = useState<ImportSource[] | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [what, setWhat] = useState({ bookmarks: true, tabs: true });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void bridge.importSources().then(setFound, () => setFound([]));
  }, []);

  const chosen = (found ?? []).filter((s) => !skip.has(s.id)).map((s) => s.id);
  const anyTabs = (found ?? []).some((s) => s.tabs > 0);
  const toggle = (id: string) =>
    setSkip((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const bring = async () => {
    setBusy(true);
    try {
      if (what.tabs && anyTabs) useUI.getState().addAsleep(await bridge.importTabs(chosen));
      if (what.bookmarks) await useUI.getState().importBookmarks(chosen);
      else onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {found === null ? (
        <p className="mt-4 text-[13px] text-ink-dim" role="status">
          {tx('Tarayıcılar aranıyor…')}
        </p>
      ) : found.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-dim">{tx('Bu bilgisayarda Chrome, Edge, Brave veya Firefox verisi bulunamadı.')}</p>
      ) : (
        <>
          <fieldset className="mt-4 space-y-1">
            <legend className="sr-only">{tx('Aktarılacak tarayıcılar')}</legend>
            {found.map((s) => (
              <label key={s.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={!skip.has(s.id)} onChange={() => toggle(s.id)} className={check} />
                <span className="flex-1">{s.name}</span>
                <span className="telemetry text-ink-faint">
                  {tx('{0} yer imi', s.bookmarks)}{s.tabs > 0 && tx(' • {0} açık sekme', s.tabs)}
                </span>
              </label>
            ))}
          </fieldset>
          {anyTabs && (
            <fieldset className="mt-2 flex gap-4 border-t border-line pt-2">
              <legend className="sr-only">{tx('Neler aktarılsın')}</legend>
              {([['bookmarks', tx('Yer imleri')], ['tabs', tx('Açık sekmeler')]] as const).map(([key, label]) => (
                <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={what[key]} onChange={() => setWhat((w) => ({ ...w, [key]: !w[key] }))} className={check} />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <CsvLogins />
      <div className="mt-5 flex justify-end gap-2">
        {onDismiss && (
          <Button variant="quiet" onClick={onDismiss} data-autofocus>
            {found && found.length === 0 ? tx('Kapat') : tx('Şimdi değil')}
          </Button>
        )}
        {!!found?.length && (
          <Button variant={onDismiss ? 'primary' : undefined} disabled={busy || chosen.length === 0 || (!what.bookmarks && !(what.tabs && anyTabs))} onClick={() => void bring()}>
            {tx('İçe aktar')}
          </Button>
        )}
      </div>
    </>
  );
}
