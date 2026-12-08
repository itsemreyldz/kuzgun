// Flashcards from the page or the selection: draft, choose, keep, export.

import { useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { cardsFrom, parseCards, toCsv, type Draft } from './flash';
import { keep, useAddons, useWebTab } from './state';

interface PageText {
  url: string;
  title: string;
  text: string;
}

export default function Cards() {
  const tab = useWebTab();
  const deck = useAddons((s) => s.data?.cards) ?? [];
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const draft = async (withModel: boolean) => {
    if (!tab) return;
    setBusy(true);
    try {
      const page = (await bridge.addonRead(tab.id, 'cards')) as PageText;
      setUrl(page.url);
      setDrafts(
        withModel
          ? parseCards(
              await bridge.aiChat([
                { role: 'system', content: tx('Metinden bilgi kartları çıkar. Her satıra yalnız "soru | yanıt" yaz.') },
                { role: 'user', content: page.text.slice(0, 8000) },
              ]),
            )
          : cardsFrom(page.text),
      );
    } catch (e) {
      complain(e);
    }
    setBusy(false);
  };

  const save = () =>
    void bridge.addonCardsAdd((drafts ?? []).map((d) => ({ ...d, url }))).then((data) => {
      keep(data);
      setDrafts(null);
    }, complain);
  const exportCsv = () =>
    void bridge.textSave(`${tx('bilgi-kartlari')}.csv`, toCsv(deck)).then((path) => path && useUI.getState().showToast(tx('Kaydedildi: {0}', path)), complain);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!tab || busy} onClick={() => void draft(false)}>
          {tx('Kart çıkar')}
        </Button>
        <Button disabled={!tab || busy} onClick={() => void draft(true)}>
          {busy ? tx('Hazırlanıyor…') : tx('Yerel modelle çıkar')}
        </Button>
      </div>
      <p className="text-xs text-ink-dim">{tx('Sayfada seçili bir bölüm varsa yalnız o kullanılır.')}</p>
      {drafts && drafts.length === 0 && (
        <p role="status" className="text-[13px] text-ink-dim">
          {tx('Bu metinden kart çıkmadı.')}
        </p>
      )}
      {drafts && drafts.length > 0 && (
        <>
          <ul aria-label={tx('Taslak kartlar')} className="space-y-2">
            {drafts.map((d, i) => (
              <li key={`${d.front}\n${d.back}`} className="rounded-md border border-line p-2 text-xs">
                <p>{d.front}</p>
                <p className="font-medium text-accent">{d.back}</p>
                <Button variant="quiet" onClick={() => setDrafts(drafts.filter((_, at) => at !== i))}>
                  {tx('Çıkar')}
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="primary" onClick={save}>
            {tx('Desteye ekle')}
          </Button>
        </>
      )}
      <section className="space-y-2 border-t border-line pt-3">
        <h3 className="telemetry text-ink-faint">{tx('DESTE • {0}', deck.length)}</h3>
        <ul aria-label={tx('Deste')} className="space-y-1.5">
          {deck.map((c) => (
            <li key={`${c.front}\n${c.back}`}>
              <details className="text-xs">
                <summary className="cursor-pointer">{c.front}</summary>
                <p className="py-1 text-accent">{c.back}</p>
                <Button variant="quiet" onClick={() => void bridge.addonCardRemove(c.front, c.back).then(keep, complain)}>
                  {tx('Sil')}
                </Button>
              </details>
            </li>
          ))}
        </ul>
        {deck.length > 0 && <Button onClick={exportCsv}>{tx('CSV olarak kaydet')}</Button>}
      </section>
    </div>
  );
}
