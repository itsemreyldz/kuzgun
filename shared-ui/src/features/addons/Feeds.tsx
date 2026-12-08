// The feed reader: titles from feeds you added, fetched when you ask. No pictures,
// markup or tracking pixels: only what the shell kept.

import { useState, type FormEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button, Field, inputClass } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { keep, useAddons } from './state';

const when = (published: string) => Date.parse(published) || 0;

export default function Feeds() {
  const feeds = useUI((s) => s.vault?.data.feeds) ?? [];
  const news = useUI((s) => s.news);
  const read = useAddons((s) => s.data?.read);
  const [address, setAddress] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);

  const seen = new Set(read ?? []);
  const items = (news?.items ?? []).filter((i) => !source || i.feed === source).sort((a, b) => when(b.published) - when(a.published));
  const mark = (urls: string[]) => void bridge.addonFeedRead(urls).then(keep, complain);

  const refresh = async () => {
    setBusy(true);
    await useUI.getState().loadNews();
    setBusy(false);
  };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await useUI.getState().addFeed(address.trim())) setAddress('');
  };
  const open = (url: string) => {
    mark([url]);
    useUI.getState().newTab({ url });
  };

  return (
    <div className="space-y-3">
      <form className="space-y-2" onSubmit={(e) => void add(e)}>
        <Field label={tx('Akış adresi (RSS veya Atom)')} value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" disabled={!address.trim()}>
          {tx('Akış ekle')}
        </Button>
      </form>
      {feeds.length > 0 && (
        <>
          <div className="flex gap-2">
            <select aria-label={tx('Akış')} value={source} onChange={(e) => setSource(e.target.value)} className={inputClass}>
              <option value="">{tx('Tüm akışlar')}</option>
              {feeds.map((f) => (
                <option key={f.url} value={f.title}>
                  {f.title}
                </option>
              ))}
            </select>
            {source && (
              <Button variant="quiet" onClick={() => void useUI.getState().removeFeed(feeds.find((f) => f.title === source)!.url).then(() => setSource(''))}>
                {tx('Kaldır')}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy} onClick={() => void refresh()}>
              {busy ? tx('Getiriliyor…') : tx('Yenile')}
            </Button>
            {items.length > 0 && (
              <Button variant="quiet" onClick={() => mark(items.map((i) => i.url))}>
                {tx('Hepsi okundu')}
              </Button>
            )}
          </div>
        </>
      )}
      {news && news.failed.length > 0 && <p className="text-xs text-warn">{tx('Okunamayan: {0}', news.failed.join(', '))}</p>}
      <ul aria-label={tx('Başlıklar')} className="space-y-1">
        {items.map((i) => (
          <li key={i.url}>
            <button type="button" onClick={() => open(i.url)} className="w-full cursor-pointer rounded-md p-1.5 text-left hover:bg-white/[0.06]">
              <span className={`block text-[13px] break-words ${seen.has(i.url) ? 'text-ink-faint' : 'font-medium'}`}>{i.title}</span>
              <span className="telemetry block text-ink-faint">{i.feed}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
