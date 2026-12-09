// KUZGUN Drop: send a page, some text or a file to the other device, and decide on what it sent.
// Nothing opens, copies or saves by itself.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge, type DropArrival } from '../../lib/bridge';
import { problem } from '../../components/syncProblem';
import { Button, inputClass } from '../../components/ui';
import { useUI } from '../../store';
import { refreshDrop, useDrop } from './drop';

const size = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

function Arrival({ item, act }: { item: DropArrival; act: (job: () => Promise<unknown>) => void }) {
  const forget = () => bridge.dropDismiss(item.id).then(refreshDrop);
  if (item.kind === 'tab') {
    return (
      <li className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px]">{item.title || item.url}</span>
          <span className="telemetry block truncate text-ink-faint">{item.url}</span>
        </span>
        <Button
          aria-label={tx('Sekmede aç: {0}', item.title || item.url)}
          onClick={() =>
            act(async () => {
              useUI.getState().newTab({ url: item.url });
              await forget();
            })
          }
        >
          {tx('Sekmede aç')}
        </Button>
        <Button variant="quiet" aria-label={tx('Yoksay: {0}', item.title || item.url)} onClick={() => act(forget)}>
          {tx('Yoksay')}
        </Button>
      </li>
    );
  }
  if (item.kind === 'text') {
    return (
      <li className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px]">{item.text}</span>
        <Button
          aria-label={tx('Kopyala: {0}', item.text)}
          onClick={() =>
            act(async () => {
              await useUI.getState().copyText(item.text, tx('Panoya kopyalandı.'));
              await forget();
            })
          }
        >
          {tx('Kopyala')}
        </Button>
        <Button variant="quiet" aria-label={tx('Yoksay: {0}', item.text)} onClick={() => act(forget)}>
          {tx('Yoksay')}
        </Button>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]">{item.name}</span>
        <span className="telemetry block text-ink-faint">
          {item.state === 'offered' && tx('{0} • kabul bekliyor', size(item.size))}
          {item.state === 'receiving' && tx('{0} • geliyor…', size(item.size))}
          {item.state === 'done' && tx('İndirilenler klasörüne kaydedildi: {0}', item.saved ?? item.name)}
          {item.state === 'failed' && tx('Dosya eksiksiz gelmedi; hiçbir şey saklanmadı.')}
        </span>
      </span>
      {item.state === 'offered' && (
        <>
          <Button aria-label={tx('Kabul et: {0}', item.name)} onClick={() => act(() => bridge.dropAccept(item.id).then(refreshDrop))}>
            {tx('Kabul et')}
          </Button>
          <Button variant="quiet" aria-label={tx('Reddet: {0}', item.name)} onClick={() => act(forget)}>
            {tx('Reddet')}
          </Button>
        </>
      )}
      {item.state !== 'offered' && item.state !== 'receiving' && (
        <Button variant="quiet" aria-label={tx('Yoksay: {0}', item.name)} onClick={() => act(forget)}>
          {tx('Yoksay')}
        </Button>
      )}
    </li>
  );
}

export default function DropPanel() {
  const items = useDrop((s) => s.items);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => void refreshDrop(), []);

  const act = (job: () => Promise<unknown>) => {
    setError('');
    void job().catch((e) => setError(problem(e)));
  };
  const sendFile = async () => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const name = await bridge.dropSendFile();
      if (name) setNote(tx('Gönderildi: {0}', name));
    } catch (e) {
      setError(problem(e));
    }
    setBusy(false);
  };
  const tab = useUI((s) => s.tabs.find((t) => t.id === s.activeTabId));

  return (
    <div className="space-y-2" data-testid="drop">
      <h4 className="telemetry text-ink-faint">{tx('KUZGUN DROP • YALNIZ BU AĞDA')}</h4>
      <div className="flex gap-2">
        <Button
          disabled={!tab || !/^https?:/i.test(tab.url)}
          onClick={() => tab && act(() => bridge.dropSendTab(tab.url, tab.title).then(() => setNote(tx('Sekme diğer cihaza gönderildi.'))))}
        >
          {tx('Bu sekmeyi gönder')}
        </Button>
        <Button disabled={busy} aria-label={tx('Dosya gönder')} onClick={() => void sendFile()}>
          {busy ? tx('Karşı cihazın onayı bekleniyor…') : tx('Dosya gönder')}
        </Button>
      </div>
      <div className="flex gap-2">
        <input aria-label={tx('Cihaza gönderilecek metin')} placeholder={tx('Cihaza gönderilecek metin')} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
        <Button
          aria-label={tx('Metni gönder')}
          disabled={!text.trim()}
          onClick={() =>
            act(async () => {
              await bridge.dropSendText(text);
              setText('');
              setNote(tx('Metin gönderildi.'));
            })
          }
        >
          {tx('Gönder')}
        </Button>
      </div>
      {note && (
        <p role="status" className="text-xs text-accent">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <ul className="space-y-2" aria-label={tx('Diğer cihazdan gelenler')}>
          {items.map((item) => (
            <Arrival key={item.id} item={item} act={act} />
          ))}
        </ul>
      )}
    </div>
  );
}
