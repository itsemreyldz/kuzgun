// Local memory: search what was read, by what the pages said.

import { useEffect, useState, type FormEvent } from 'react';
import { Button, Drawer, Field, IconButton, Switch } from '../../components/ui';
import { TrashIcon } from '../../components/icons';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { locale, tx } from '../../lib/lang';
import { hostOf } from '../../lib/url';
import { type RecallHit } from '../../lib/types';
import { useUI } from '../../store';

const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};
const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { dateStyle: 'medium' });

export default function MemoryDrawer() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<{ hits: RecallHit[]; semantic: boolean } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const recount = () => void bridge.recallCount()?.then(setCount, () => {});
  useEffect(recount, []);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setAnswer(await bridge.recallSearch(question, -new Date().getTimezoneOffset()));
    } catch (err) {
      complain(err);
    }
  };

  const forget = (url: string) =>
    void bridge.recallForget(url)?.then(() => {
      setAnswer((a) => a && { ...a, hits: a.hits.filter((h) => h.url !== url) });
      recount();
    }, complain);

  const clear = () =>
    void bridge.recallClear()?.then(() => {
      setSure(false);
      setAnswer(null);
      recount();
    }, complain);

  if (!settings) return null;
  return (
    <Drawer title={tx('Yerel hafıza')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="border-b border-line p-3">
        <Switch
          label={tx('Yerel hafıza')}
          description={tx('Okuduğunuz sayfaların yazısını şifreli saklar; sonra içinde geçenle ararsınız. Gizli sekmeler girmez')}
          checked={settings.recall}
          disabled={!settings.save_history}
          onChange={(recall) => void useUI.getState().saveSettings({ ...settings, recall })}
        />
        {!settings.save_history && <p className="mt-1 text-xs text-ink-dim">{tx('Önce “Geçmişi kaydet” ayarını açın.')}</p>}
        <form onSubmit={(e) => void search(e)} className="mt-3 flex items-end gap-2">
          <Field
            className="min-w-0 flex-1"
            label={tx('Okuduklarınızda arayın')}
            placeholder={tx('örneğin geçen hafta okuduğum kahve yazısı')}
            value={question}
            maxLength={200}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!question.trim()}>
            {tx('Ara')}
          </Button>
        </form>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {answer && (
          <>
            <ul aria-label={tx('Bulunan sayfalar')}>
              {answer.hits.map((hit) => (
                <li key={hit.url} className="border-b border-line px-4 py-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 cursor-pointer truncate text-left text-[13px] font-medium underline-offset-2 hover:underline"
                      title={hit.url}
                      onClick={() => useUI.getState().newTab({ url: hit.url })}
                    >
                      {hit.title || hostOf(hit.url)}
                    </button>
                    <IconButton label={tx('{0} sayfasını hafızadan sil', hit.title || hostOf(hit.url))} onClick={() => forget(hit.url)}>
                      <TrashIcon width={13} height={13} />
                    </IconButton>
                  </div>
                  <p className="text-xs text-ink-dim">{hit.snippet}</p>
                  <p className="text-xs text-ink-faint">
                    {hostOf(hit.url)} • {day(hit.seen_ms)}
                  </p>
                </li>
              ))}
            </ul>
            {answer.hits.length === 0 && <p className="p-4 text-[13px] text-ink-dim">{tx('Eşleşen sayfa yok.')}</p>}
            {!answer.semantic && (
              <p className="px-4 py-2 text-xs text-ink-faint">
                {tx('Arama sözcüklerle yapılıyor. Anlamla da aramak için yerel yardımcıda bir gömme modeli seçin.')}
              </p>
            )}
          </>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-3">
        <p className="min-w-0 flex-1 text-xs text-ink-dim">{count === null ? '' : tx('{0} sayfa saklı', count)}</p>
        {sure ? (
          <>
            <Button variant="quiet" onClick={() => setSure(false)}>
              {tx('Vazgeç')}
            </Button>
            <Button variant="danger" onClick={clear}>
              {tx('Evet, hepsini sil')}
            </Button>
          </>
        ) : (
          <Button variant="quiet" disabled={!count} onClick={() => setSure(true)}>
            {tx('Hafızayı sil')}
          </Button>
        )}
      </div>
    </Drawer>
  );
}
