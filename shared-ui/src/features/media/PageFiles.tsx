// The pictures, sounds and videos of the open page, listed when asked and saved
// to a folder of the user's choice.

import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { mark, tx } from '../../lib/lang';
import type { PageFile } from '../../lib/types';
import { activeTab, useUI } from '../../store';

const KINDS = { image: mark('Görsel'), audio: mark('Müzik ve ses'), video: mark('Video') } as const;

const toast = (text: string) => useUI.setState({ toast: text });
const report = (e: unknown) => {
  const err = toCmdError(e);
  toast(errorText(err.code, err.message));
};

export function PageFiles() {
  const tab = useUI(activeTab);
  const [files, setFiles] = useState<PageFile[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // A list belongs to one page.
  useEffect(() => {
    setFiles(null);
    setChosen(new Set());
  }, [tab?.id, tab?.url]);

  const run = async (work: (id: string) => Promise<void>) => {
    if (!tab?.url) return;
    setBusy(true);
    try {
      await work(tab.id);
    } catch (e) {
      report(e);
    }
    setBusy(false);
  };
  const scan = () =>
    run(async (id) => {
      setFiles(await bridge.pageFiles(id));
      setChosen(new Set());
    });
  const save = () =>
    run(async (id) => {
      const done = await bridge.pageFilesSave(id, [...chosen]);
      if (!done) return;
      toast(done.failed ? tx('{0} dosya kaydedildi, {1} dosya kaydedilemedi.', done.saved, done.failed) : tx('{0} dosya kaydedildi.', done.saved));
    });

  const toggle = (url: string) => {
    const next = new Set(chosen);
    if (!next.delete(url)) next.add(url);
    setChosen(next);
  };

  return (
    <section aria-label={tx('Sayfadaki görsel ve sesler')}>
      <div className="mt-4 mb-1 flex items-center gap-2">
        <h3 className="telemetry flex-1 text-ink-dim">{tx('GÖRSEL VE SESLER')}</h3>
        <Button variant="quiet" disabled={!tab?.url || !!tab.error || busy} onClick={() => void scan()}>
          {tx('Sayfayı tara')}
        </Button>
      </div>
      {files?.length === 0 && <p className="text-xs text-ink-dim">{tx('Bu sayfada kaydedilebilecek görsel veya ses bulunamadı.')}</p>}
      {!!files?.length && (
        <>
          <label className="flex cursor-pointer items-center gap-2 py-1 text-xs text-ink-dim">
            <input
              type="checkbox"
              className="accent-accent"
              checked={chosen.size === files.length}
              onChange={() => setChosen(chosen.size === files.length ? new Set() : new Set(files.map((f) => f.url)))}
            />
            {tx('Tümünü seç')}
          </label>
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {files.map((f) => (
              <li key={f.url}>
                <label className="flex cursor-pointer items-start gap-2 rounded-md border border-line p-2" title={f.url}>
                  <input type="checkbox" className="mt-0.5 accent-accent" checked={chosen.has(f.url)} onChange={() => toggle(f.url)} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px]">{f.name}</span>
                    <span className="telemetry text-ink-faint">
                      {tx(KINDS[f.kind])}
                      {f.width ? ` • ${f.width}×${f.height}` : ''} • {f.host}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Button className="mt-2" disabled={!chosen.size || busy} onClick={() => void save()}>
            {busy ? tx('Kaydediliyor…') : tx('Klasöre kaydet ({0})', chosen.size)}
          </Button>
          <p className="mt-1 text-xs text-ink-dim">{tx('Oturum isteyen dosyalar kaydedilemeyebilir; arka plan resimleri listelenmez.')}</p>
        </>
      )}
    </section>
  );
}
