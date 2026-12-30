// The media centre: what is playing in any tab, saving what the open page
// plays, and listening to an article.

import { mark, tx } from '../lib/lang';
import { useCallback, useEffect, useState } from 'react';
import { activeTab, isLive, useUI } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { bridge, toCmdError } from '../lib/bridge';
import { clockOf as clock } from '../lib/telemetry';
import { listed } from './chromeParts';
import { errorText } from '../i18n';
import * as aloud from '../lib/readAloud';
import { useReadAloud } from '../lib/readAloud';
import type { FoundMedia, MediaPlayer } from '../lib/types';
import { BOOST_STEP } from '../lib/volume';
import { Button, Drawer, inputClass, Switch } from './ui';
import { PageFiles } from '../features/media/PageFiles';

const heading = 'mb-1 mt-4 text-xs font-semibold text-ink';

const toast = (text: string) => useUI.setState({ toast: text });
/** Width as a share of the screen. */
const SIZES = [
  [16, mark('Küçük')],
  [25, mark('Orta')],
  [38, mark('Büyük')],
] as const;
const report = (e: unknown) => {
  const err = toCmdError(e);
  toast(errorText(err.code, err.message));
};

interface Group {
  id: string;
  title: string;
  players: MediaPlayer[];
}

/** The loudness of one tab, as in its own menu, up to what the page itself asks for. */
function Loudness({ id }: { id: string }) {
  const tab = useUI((s) => s.tabs.find((t) => t.id === id));
  if (!tab) return null;
  const value = tab.volume ?? 100;
  return (
    <div className="mt-1 flex items-center gap-2">
      <Button variant="quiet" aria-pressed={tab.muted} onClick={() => useUI.getState().toggleMute(id)}>
        {tab.muted ? tx('Sesi aç') : tx('Sessize al')}
      </Button>
      <input
        type="range"
        min={0}
        max={Math.max(100, value)}
        step={BOOST_STEP}
        value={value}
        aria-label={tx('Bu sekmenin ses düzeyi')}
        onChange={(e) => useUI.getState().setVolume(id, Number(e.target.value))}
        className="min-w-0 flex-1 accent-[var(--kz-accent)]"
      />
      <span className="telemetry w-9 text-right text-ink-dim">%{value}</span>
    </div>
  );
}

/** Asked of the shell, which keeps it for the window itself. */
function OnTop() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    void bridge.playerPlace().then((place) => setOn(place.on_top), () => {});
  }, []);
  if (on === null) return null;
  return (
    <Switch
      label={tx('Küçük oynatıcı üstte kalsın')}
      description={tx('Kapalıyken diğer pencerelerin arkasına geçebilir.')}
      checked={on}
      onChange={(next) => {
        setOn(next);
        void bridge.playerOnTop(next).catch((e) => {
          setOn(!next);
          report(e);
        });
      }}
    />
  );
}

/** Only while there is a small player to change. */
function Sizes() {
  return (
    <div role="group" aria-label={tx('Küçük oynatıcının boyu')} className="mt-2 flex items-center gap-1">
      <span className="mr-1 text-xs text-ink-dim">{tx('Boy')}</span>
      {SIZES.map(([percent, name]) => (
        <Button key={percent} variant="quiet" onClick={() => void bridge.playerSize(percent).then((there) => there || toast(tx('Açık bir küçük oynatıcı yok.')), report)}>
          {tx(name)}
        </Button>
      ))}
    </div>
  );
}

function Players() {
  const tabs = useUI(useShallow(listed));
  const [groups, setGroups] = useState<Group[] | null>(null);
  // Only pages that are loaded can be asked; the list is read again after each change.
  const live = tabs.filter((t) => isLive(t) && !t.error && /^https?:/.test(t.url));
  const front = useUI((s) => s.activeTabId);
  const key = live.map((t) => `${t.id}:${t.url}:${t.playing}`).join() + front;

  const load = useCallback(async () => {
    const found = await Promise.all(
      listed(useUI.getState())
        .filter((t) => isLive(t) && !t.error && /^https?:/.test(t.url))
        .map(async (t) => ({
          id: t.id,
          title: t.title,
          players: (await bridge.paneTool<MediaPlayer[]>(t.id, 'media').catch(() => null)) ?? [],
        })),
    );
    setGroups(found.filter((g) => g.players.length));
  }, []);
  useEffect(() => {
    void load();
  }, [key, load]);

  const control = async (id: string, index: number, action: string) => {
    try {
      await bridge.paneTool<boolean>(id, 'control', [index, action]);
      // The page needs a moment before it reports the new state.
      await new Promise((done) => setTimeout(done, 200));
      await load();
    } catch (e) {
      report(e);
    }
  };

  return (
    <section aria-label={tx('Sekmelerdeki oynatıcılar')} onPointerEnter={() => void load()}>
      <div className="mt-3 flex items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold text-ink">{tx('Sekmelerde çalanlar')}</h3>
        <Button variant="quiet" onClick={() => void load()}>
          {tx('Yenile')}
        </Button>
      </div>
      {groups?.length === 0 && <p className="text-xs text-ink-dim">{tx('Açık sayfalarda video veya ses yok. Başka bir siteden gömülen oynatıcılar burada görünmez.')}</p>}
      <ul className="space-y-2">
        {(groups ?? []).flatMap((g) =>
          g.players.map((p) => (
            <li key={`${g.id}-${p.i}`} className="rounded-md border border-line p-2" data-testid="player">
              <button type="button" title={tx('Bu sekmeye git')} onClick={() => useUI.getState().selectTab(g.id)} className="block max-w-full cursor-pointer truncate text-left text-[13px] font-medium hover:underline">
                {g.title}
              </button>
              <p className="telemetry text-ink-dim">
                {p.video ? tx('Video') : tx('Sesli içerik')} • {p.paused ? tx('Durdu') : tx('Çalıyor')} • {clock(p.time)}
                {p.duration ? ` / ${clock(p.duration)}` : ''}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <Button variant="quiet" onClick={() => void control(g.id, p.i, p.paused ? 'play' : 'pause')}>
                  {p.paused ? tx('Oynat') : tx('Duraklat')}
                </Button>
                <Button variant="quiet" onClick={() => void control(g.id, p.i, 'back')}>
                  {tx('−10 sn')}
                </Button>
                <Button variant="quiet" onClick={() => void control(g.id, p.i, 'forward')}>
                  {tx('+10 sn')}
                </Button>
                {p.video && (
                  <Button variant="quiet" onClick={() => void useUI.getState().pressPlayer(g.id, p.film).then(load)}>
                    {p.out ? tx('Sayfaya geri al') : tx('Küçük oynatıcı')}
                  </Button>
                )}
              </div>
              {p === g.players[0] && <Loudness id={g.id} />}
            </li>
          )),
        )}
      </ul>
      {groups?.some((g) => g.players.some((p) => p.out)) && <Sizes />}
      {groups?.some((g) => g.players.some((p) => p.video)) && <OnTop />}
    </section>
  );
}

function Downloads() {
  const tab = useUI(activeTab);
  const found = useUI((s) => (tab ? s.mediaPages[tab.id] : undefined));
  const [streams, setStreams] = useState<FoundMedia[]>([]);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    setStreams([]);
    if (tab?.url) void bridge.mediaStreams(tab.id, tab.url).then((s) => setStreams(s ?? []), () => {});
  }, [tab?.id, tab?.url, found]);

  const save = async (url: string, format: string) => {
    if (!tab) return;
    setBusy(url);
    try {
      const path = await bridge.mediaDownload(tab.id, tab.url, url, format);
      if (path) toast(tx('Medya dosyası kaydedildi.'));
    } catch (e) {
      report(e);
    }
    setBusy('');
  };

  return (
    <section aria-label={tx('Bu sayfadaki medya')}>
      <h3 className={heading}>{tx('Bu sayfadan kaydet')}</h3>
      {!streams.length && (
        <p className="text-xs text-ink-dim">{tx('Kaydedilebilecek bir dosya görülmedi. Videoyu başlatıp yeniden bakın.')}</p>
      )}
      <ul className="space-y-2">
        {streams.map((s) => (
          <li key={s.url} className="rounded-md border border-line p-2" data-testid="stream">
            <p className="truncate text-[13px]" title={s.url}>
              {s.name}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Button disabled={!!busy} onClick={() => void save(s.url, '')}>
                {busy === s.url ? tx('Kaydediliyor…') : s.playlist ? tx('MP4 olarak indir') : tx('İndir')}
              </Button>
              <Button variant="quiet" disabled={!!busy} onClick={() => void save(s.url, 'mp3')}>
                {tx('MP3')}
              </Button>
              <Button variant="quiet" disabled={!!busy} onClick={() => void save(s.url, 'flac')}>
                {tx('FLAC')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-ink-dim">
        {tx('Biçim değiştirmek için bilgisayarınızda ffmpeg gerekir. Kopya korumalı yayınlar ve YouTube kaydedilmez.')}
      </p>
    </section>
  );
}

function Listen() {
  const tab = useUI(activeTab);
  const { state, title, rate, voice } = useReadAloud();
  const [voices, setVoices] = useState(aloud.localVoices);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const update = () => setVoices(aloud.localVoices());
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, []);

  const start = async () => {
    if (!tab?.url) return;
    try {
      const doc = await bridge.paneTool<{ title: string; blocks: { text: string }[] }>(tab.id, 'reader');
      if (!aloud.speak(doc.title, doc.blocks.map((b) => b.text))) toast(tx('Okunacak metin veya yüklü bir ses bulunamadı.'));
    } catch (e) {
      report(e);
    }
  };

  return (
    <section aria-label={tx('Sesli dinle')}>
      <h3 className={heading}>{tx('Sesli dinle')}</h3>
      <p className="mb-2 text-xs text-ink-dim">
        {state === 'idle' ? tx('Açık yazıyı reklamsız olarak Windows’taki seslerle okur.') : tx('Okunan: {0}', title)}
      </p>
      <div className="flex flex-wrap gap-2">
        {state === 'idle' ? (
          <Button disabled={!tab?.url || !!tab.error} onClick={() => void start()}>
            {tx('Sayfayı dinle')}
          </Button>
        ) : (
          <>
            <Button onClick={state === 'paused' ? aloud.resume : aloud.pause}>{state === 'paused' ? tx('Sürdür') : tx('Duraklat')}</Button>
            <Button variant="quiet" onClick={aloud.stop}>
              {tx('Okumayı bitir')}
            </Button>
          </>
        )}
      </div>
      <label className="mt-2 flex items-center justify-between gap-3 text-[13px] font-medium">
        {tx('Ses')}
        <select className={`${inputClass} !w-56`} value={voice} onChange={(e) => useReadAloud.setState({ voice: e.target.value })}>
          <option value="">{tx('Kendiliğinden')}</option>
          {voices.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-2 flex items-center justify-between gap-3 text-[13px] font-medium">
        {tx('Okuma hızı')}
        <select className={`${inputClass} !w-56`} value={rate} onChange={(e) => useReadAloud.setState({ rate: Number(e.target.value) })}>
          {[0.8, 1, 1.25, 1.5, 2].map((r) => (
            <option key={r} value={r}>
              {String(r).replace('.', ',')}×
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

// Reading aloud ends with the session; it is only ever started from here.
useUI.subscribe((s, prev) => {
  if ((s.phase !== 'unlocked' && prev.phase === 'unlocked') || (s.ghost && !prev.ghost)) aloud.stop();
});

export default function MediaDrawer() {
  return (
    <Drawer title={tx('Medya')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <Players />
        <Downloads />
        <PageFiles />
        <Listen />
      </div>
    </Drawer>
  );
}
