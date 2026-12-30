// The assistant that runs on the user's own computer: page summary, terms check,
// two-language reading, questions, captions and voice. Nothing leaves the
// user's machines.

import { tx } from '../lib/lang';
import { isPassing, NOT_KEPT } from '../lib/keeping';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { part } from '../lib/part';
import { activeTab, useUI, vaultTurn } from '../store';
import { bridge } from '../lib/bridge';
import { parseVoiceCommand } from '../lib/ai';
import { goToMoment, momentNow, momentOf, withMoment, type Moment } from '../lib/moments';
import { clockOf } from '../lib/telemetry';
import * as session from '../lib/aiSession';
import { useAi } from '../lib/aiSession';
import { record, type Recording } from '../lib/recorder';
import type { LocalConfig, NoteMeta } from '../lib/types';
import { Button, Drawer, Field, inputClass, Switch } from './ui';
import { AnswerCard } from '../features/panel/AnswerCard';
import { Skeleton } from '../features/panel/parts';

const EMPTY: LocalConfig = { ai_endpoint: 'http://127.0.0.1:11434', ai_model: '', ai_embed_model: '', speech_endpoint: '', speech_model: '', ffmpeg: '' };

const heading = 'mb-1 mt-4 text-xs font-semibold text-ink';
const ModelHub = part(() => import('../features/hub/ModelHub'));

/** Where the model runs; closed once it works. */
function Servers() {
  const saved = useUI((s) => s.vault?.data.local);
  const [config, setConfig] = useState<LocalConfig>(saved ?? EMPTY);
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<'checking' | 'ready' | string>('checking');
  const [open, setOpen] = useState(false);
  const [hub, setHub] = useState(false);

  const check = async () => {
    setStatus('checking');
    try {
      const found = await bridge.aiModels();
      setModels(found);
      setStatus(found.length ? 'ready' : tx('Sunucu açık ama yüklü model yok.'));
    } catch (e) {
      setModels([]);
      setStatus(session.failed(e));
    }
  };
  useEffect(() => {
    void check();
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const keep = vaultTurn();
    try {
      const vault = await bridge.localConfigSet(config);
      if (!keep(vault)) return;
      setConfig(vault.data.local);
      await check();
    } catch (err) {
      setStatus(session.failed(err));
    }
  };

  const set = (patch: Partial<LocalConfig>) => setConfig((c) => ({ ...c, ...patch }));

  return (
    <section className="border-b border-line pb-3">
      <div className="flex items-center gap-2">
        <p role="status" className="flex-1 text-xs text-ink-dim" data-testid="ai-status">
          {status === 'checking' ? tx('Model sunucusu aranıyor…') : status === 'ready' ? tx('Hazır: {0}', config.ai_model || models[0]) : status}
        </p>
        <Button variant="quiet" aria-expanded={hub} onClick={() => setHub(!hub)}>
          {tx('Model merkezi')}
        </Button>
        <Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tx('Sunucu ayarları')}
        </Button>
      </div>
      {hub && (
          <ModelHub onChange={() => void check()} />
      )}
      {open && (
        <form onSubmit={(e) => void save(e)} className="mt-2 flex flex-col gap-2">
          <Field
            label={tx('Model sunucusu')}
            hint={tx('Ollama veya LM Studio gibi, bu bilgisayarda ya da kendi ağınızda çalışan bir sunucu.')}
            value={config.ai_endpoint}
            onChange={(e) => set({ ai_endpoint: e.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            {tx('Model')}
            <select className={inputClass} value={config.ai_model} onChange={(e) => set({ ai_model: e.target.value })}>
              <option value="">{tx('Sunucudaki ilk model')}</option>
              {[...new Set([config.ai_model, ...models])].filter(Boolean).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={tx('Gömme modeli (isteğe bağlı)')}
            hint={tx('Yerel hafızada anlamla arama için, örneğin nomic-embed-text. Boşsa arama sözcüklerle yapılır.')}
            value={config.ai_embed_model}
            onChange={(e) => set({ ai_embed_model: e.target.value })}
          />
          <Field
            label={tx('Ses tanıma sunucusu')}
            hint={tx('Altyazı ve sesli komut için; bilgisayarınızda çalışan bir Whisper sunucusu. Boşsa bu özellikler kapalıdır.')}
            value={config.speech_endpoint}
            onChange={(e) => set({ speech_endpoint: e.target.value })}
          />
          <Field label={tx('Ses tanıma modeli')} value={config.speech_model} onChange={(e) => set({ speech_model: e.target.value })} />
          <Button type="submit">{tx('Kaydet ve dene')}</Button>
        </form>
      )}
    </section>
  );
}

/** One button that records until pressed again, then hands over the text. */
function Dictate({ label, onText }: { label: string; onText: (text: string) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'reading'>('idle');
  const recording = useRef<Recording | null>(null);
  const speech = useUI((s) => !!s.vault?.data.local.speech_endpoint);
  // Closing the panel must release the microphone.
  useEffect(() => () => recording.current?.cancel(), []);

  const toggle = async () => {
    if (state === 'idle') {
      try {
        recording.current = await record();
        setState('recording');
      } catch {
        useAi.setState({ error: tx('Mikrofona ulaşılamadı.') });
      }
      return;
    }
    const taken = recording.current;
    recording.current = null;
    if (!taken) return;
    setState('reading');
    try {
      const { audio, mime } = await taken.stop();
      onText(await session.heard(audio, mime));
    } catch (e) {
      useAi.setState({ error: session.failed(e) });
    }
    setState('idle');
  };

  return (
    <Button disabled={!speech || state === 'reading'} aria-pressed={state === 'recording'} onClick={() => void toggle()}>
      {state === 'recording' ? tx('Kaydı bitir') : state === 'reading' ? tx('Yazıya dökülüyor…') : label}
    </Button>
  );
}

const say = (text: string) => useUI.getState().showToast(text);

/** Notes tied to the open page, kept in the encrypted vault. */
function PageNotes({ tabId, url, title }: { tabId: string; url: string; title: string }) {
  const passing = useUI((s) => isPassing(s));
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState('');
  // Where the video stood at the first letter, not when the note was finished.
  const [at, setAt] = useState<Moment | null>(null);
  const write = (text: string) => {
    if (!draft && text) void momentNow(tabId).then(setAt, () => {});
    if (!text) setAt(null);
    setDraft(text);
  };

  const load = async () => {
    const mine = (await bridge.notesList()).filter((n) => n.url === url);
    const texts = await Promise.all(mine.map(async (n) => [n.id, await bridge.notesGet(n.id)] as const));
    setNotes(mine);
    setBodies(Object.fromEntries(texts));
  };
  useEffect(() => {
    void load().catch(() => {});
  }, [url]);

  const run = async (job: () => Promise<unknown>) => {
    try {
      await job();
      await load();
    } catch (e) {
      useAi.setState({ error: session.failed(e) });
    }
  };

  return (
    <section>
      <h3 className={heading}>{tx('Bu sayfanın notları')}</h3>
      <ul className="space-y-1">
        {notes.map((n) => [n, momentOf(bodies[n.id] ?? '')] as const).map(([n, body]) => (
          <li key={n.id} className="flex items-start gap-2 rounded-md border border-line p-2 text-[13px]">
            {body.at && (
              <Button variant="quiet" title={tx('Videoda bu ana git')} className="tabular-nums" onClick={() => void goToMoment(tabId, body.at!).then((there) => there || say(tx('Bu sayfadaki video değişmiş; not olduğu gibi duruyor.')), () => say(tx('Bu sayfada video yok.')))}>
                {clockOf(body.at.time)}
              </Button>
            )}
            <p className="min-w-0 flex-1 self-center whitespace-pre-wrap break-words">{body.text}</p>
            <Button variant="quiet" aria-label={tx('Notu sil: {0}', n.title)} onClick={() => void run(() => bridge.notesRemove(n.id))}>
              {tx('Sil')}
            </Button>
          </li>
        ))}
      </ul>
      {passing ? <p className="text-xs text-ink-dim">{tx(NOT_KEPT)}</p> : <>
      <textarea
        aria-label={tx('Sayfa notu')}
        className={`${inputClass} mt-2 min-h-16 py-2`}
        value={draft}
        onChange={(e) => write(e.target.value)}
        placeholder={tx('Bu sayfayla ilgili bir not')}
      />
      {at && (
        <p className="mt-1 flex items-center gap-2 text-xs text-ink-dim">
          {tx('Videonun {0} anına bağlanacak', clockOf(at.time))}
          <Button variant="quiet" onClick={() => setAt(null)}>
            {tx('Anı kaldır')}
          </Button>
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-2">
        <Dictate label={tx('Sesle yazdır')} onText={(text) => write(draft ? `${draft}\n${text}` : text)} />
        <Button
          disabled={!draft.trim()}
          onClick={() =>
            void run(async () => {
              await bridge.notesAddPage(url, title.slice(0, 100), withMoment(at, draft.trim()));
              write('');
            })
          }
        >
          {tx('Notu kaydet')}
        </Button>
      </div>
      </>}
    </section>
  );
}

export default function AiDrawer() {
  const tab = useUI(activeTab);
  const busy = useAi((s) => s.busy);
  const error = useAi((s) => s.error);
  const found = useAi((s) => s.answer);
  const captionsTab = useAi((s) => s.captionsTab);
  const handsFree = useAi((s) => s.handsFree);
  const chat = useAi((s) => (tab ? s.chats[tab.id] : undefined));
  const speech = useUI((s) => !!s.vault?.data.local.speech_endpoint);
  const [asked, setAsked] = useState('');
  const [translateCaptions, setTranslateCaptions] = useState(true);
  const [said, setSaid] = useState('');
  const url = tab?.url && /^https?:/.test(tab.url) && !tab.error ? tab.url : '';
  const turns = chat && chat.url === url ? chat.turns : [];
  const idle = !!url && !busy;
  // An answer that came late, or was left behind, belongs to its own page.
  const answer = found && (!found.url || (found.tabId === tab?.id && found.url === url)) ? found : null;

  const send = (e: FormEvent) => {
    e.preventDefault();
    void session.question(asked);
    setAsked('');
  };

  const command = (text: string) => {
    const parsed = parseVoiceCommand(text);
    setSaid(parsed ? tx('Anlaşıldı: “{0}”', text) : tx('Komut olarak anlaşılamadı: “{0}”', text));
    if (parsed) session.runCommand(parsed);
  };

  return (
    <Drawer title={tx('Yerel yardımcı')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <Servers />

        <h3 className={heading}>{tx('Bu sayfa')}</h3>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!idle} onClick={() => void session.summarize()}>
            {tx('Özetle')}
          </Button>
          <Button disabled={!idle} onClick={() => void session.checkTerms()}>
            {tx('Koşulları tara')}
          </Button>
          <Button disabled={!idle} onClick={() => void session.translatePage()}>
            {tx('İki dilli oku')}
          </Button>
          <Button variant="quiet" disabled={!idle} onClick={() => void session.clearTranslation()}>
            {tx('Çeviriyi kaldır')}
          </Button>
        </div>

        {busy && (
          <>
            <Skeleton label={busy} shown />
            <Button variant="quiet" className="mt-1" onClick={session.giveUp}>
              {tx('Vazgeç')}
            </Button>
          </>
        )}
        {error && (
          <p role="alert" className="mt-2 text-[13px] text-danger-ink">
            {error}
          </p>
        )}

        {answer && (
          <AnswerCard answer={answer} busy={!!busy} onClose={() => useAi.setState({ answer: null })} onMoments={() => void session.keyMoments(answer.text)} />
        )}

        <h3 className={heading}>{tx('Sayfaya sor')}</h3>
        <ul className="space-y-2" aria-live="polite">
          {turns.map((t, i) => (
            <li
              key={i}
              data-role={t.role}
              className={`whitespace-pre-wrap rounded-md p-2 text-[13px] ${t.role === 'user' ? 'bg-raised' : 'border border-line'}`}
            >
              {t.text}
            </li>
          ))}
        </ul>
        <form onSubmit={send} className="mt-2 flex gap-2">
          <input aria-label={tx('Sayfayla ilgili soru')} className={inputClass} value={asked} onChange={(e) => setAsked(e.target.value)} />
          <Button type="submit" disabled={!idle || !asked.trim()}>
            {tx('Sor')}
          </Button>
        </form>

        <h3 className={heading}>{tx('Video ve ses')}</h3>
        {!speech && <p className="mb-1 text-xs text-ink-dim">{tx('Ses özellikleri için sunucu ayarlarına bir ses tanıma sunucusu ekleyin.')}</p>}
        <Switch
          label={tx('Canlı altyazı')}
          description={tx('Sayfada oynayan videonun sözlerini altında gösterir.')}
          checked={!!captionsTab}
          disabled={!speech || (!url && !captionsTab)}
          onChange={(on) => void (on ? session.startCaptions(translateCaptions) : session.stopCaptions())}
        />
        <Switch
          label={tx('Altyazıyı Türkçeye çevir')}
          checked={translateCaptions && speech}
          disabled={!speech || !!captionsTab}
          onChange={setTranslateCaptions}
        />
        <Button disabled={!speech || !!busy} onClick={() => void session.subtitles()}>
          {tx('Dosyadan altyazı çıkar')}
        </Button>

        <h3 className={heading}>{tx('Sesli komut')}</h3>
        <p className="mb-2 text-xs text-ink-dim">
          {tx('“Hava durumu ara”, “sayfayı özetle”, “yeni sekme”, “sekmeyi kapat”, “geri git” diyebilirsiniz.')}
        </p>
        <Dictate label={tx('Komut söyle')} onText={command} />
        <Switch
          label={tx('Eller serbest')}
          description={tx('Mikrofon açık kalır; yalnız “Kuzgun” diye başlayan cümleler komuttur. Kilitlenince kapanır.')}
          checked={handsFree}
          disabled={!speech && !handsFree}
          onChange={(on) => void session.setHandsFree(on)}
        />
        {said && (
          <p role="status" className="mt-1 text-xs text-ink-dim">
            {said}
          </p>
        )}

        {url && tab && <PageNotes key={url} tabId={tab.id} url={url} title={tab.title} />}
      </div>
    </Drawer>
  );
}
