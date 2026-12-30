// The reading studio: the page's text on its own, in the reader's paper and
// type, read aloud by a voice of this computer, or with the local model's
// translation under each paragraph. The page stays open, hidden, behind it.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton, inputClass } from '../../components/ui';
import { errorText } from '../../i18n';
import * as ai from '../../lib/ai';
import { bridge, toCmdError } from '../../lib/bridge';
import { locale, mark, tx } from '../../lib/lang';
import * as aloud from '../../lib/readAloud';
import type { Tab } from '../../lib/types';
import { useUI } from '../../store';
import { wordsIn } from '../panel/parts';

interface Block {
  tag: string;
  text: string;
}

interface Doc {
  title: string;
  blocks: Block[];
}

/** Words a minute. The middle one is what most people read quietly at. */
const SPEEDS = [120, 160, 200, 250, 300, 400];
const WORDS_PER_MINUTE = 200;
const SIZES = { min: 14, max: 28 };
const KEY = 'kuzgun.reader';

const FONTS = [
  { id: 'sans', label: 'Sans', family: 'var(--font-sans)' },
  { id: 'serif', label: 'Serif', family: "Georgia, 'Times New Roman', serif" },
  { id: 'mono', label: 'Mono', family: 'var(--font-mono)' },
] as const;

const PAPERS = [
  { id: 'dark', label: mark('Koyu') },
  { id: 'sepia', label: mark('Sepya') },
  { id: 'light', label: mark('Aydınlık') },
] as const;

interface Prefs {
  font: (typeof FONTS)[number]['id'];
  paper: (typeof PAPERS)[number]['id'];
  size: number;
  /** Words a minute, for the time a text will take. */
  speed: number;
}

/** How the reader likes it; says nothing about what was read. */
function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    // Until a paper is chosen it follows the look of the window.
    const plain: Prefs = { font: 'sans', paper: document.documentElement.dataset.mode === 'light' ? 'light' : 'dark', size: 18, speed: WORDS_PER_MINUTE };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
      return {
        font: FONTS.some((f) => f.id === saved.font) ? saved.font! : plain.font,
        paper: PAPERS.some((p) => p.id === saved.paper) ? saved.paper! : plain.paper,
        size: Math.min(SIZES.max, Math.max(SIZES.min, Number(saved.size) || plain.size)),
        speed: SPEEDS.includes(saved.speed!) ? saved.speed! : plain.speed,
      };
    } catch {
      return plain;
    }
  });
  const change = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  return [prefs, change] as const;
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="kz-segment"
    >
      {children}
    </button>
  );
}

/** Translations by paragraph, filled a batch at a time. */
function useTranslation(blocks: Block[]) {
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const part of ai.batches(blocks.map((b) => b.text))) {
        const done = await ai.translateBatch(part.texts, (messages) => bridge.aiChat(messages));
        if (gone.current) return;
        setLines((all) => {
          const next = [...all];
          done.forEach((text, i) => (next[part.from + i] = text));
          return next;
        });
      }
    } catch (e) {
      const { code, message } = toCmdError(e);
      setError(errorText(code, message));
    } finally {
      setBusy(false);
    }
  };

  return { lines, busy, error, start };
}

function Block({ tag, text }: Block) {
  if (tag === 'h1' || tag === 'h2') return <h2 className="mt-8 mb-3 text-[1.35em] leading-snug font-semibold">{text}</h2>;
  if (tag === 'h3' || tag === 'h4') return <h3 className="mt-6 mb-2 text-[1.15em] font-semibold">{text}</h3>;
  if (tag === 'li') return <p className="my-1.5 pl-5 -indent-3.5">• {text}</p>;
  if (tag === 'blockquote') return <blockquote className="my-4 border-l-2 border-accent pl-4 opacity-80">{text}</blockquote>;
  if (tag === 'pre') return <pre className="my-4 overflow-x-auto font-mono text-[0.85em] whitespace-pre-wrap">{text}</pre>;
  return <p className="my-4">{text}</p>;
}

function Article({ doc, tab }: { doc: Doc; tab: Tab }) {
  const [prefs, change] = usePrefs();
  const voice = aloud.useReadAloud((s) => s.state);
  const translation = useTranslation(doc.blocks);
  // The text does not change while it is read: counted once.
  const words = useMemo(() => wordsIn(doc.blocks.map((b) => b.text).join(' ')), [doc]);
  const minutes = Math.max(1, Math.ceil(words / prefs.speed));

  // Asking for the voices once makes the engine load them.
  useEffect(() => {
    aloud.localVoices();
    return aloud.stop;
  }, []);

  const listen = () => {
    if (!aloud.speak(doc.title, doc.blocks.map((b) => b.text))) useUI.setState({ toast: tx('Okunacak metin veya yüklü bir ses bulunamadı.') });
  };

  return (
    <>
      <div role="toolbar" aria-label={tx('Okuma ayarları')} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-3 py-2">
        <span className="kz-segments">
          {PAPERS.map((p) => (
            <Choice key={p.id} on={prefs.paper === p.id} onClick={() => change({ paper: p.id })}>
              {tx(p.label)}
            </Choice>
          ))}
        </span>
        <span className="kz-segments">
          {FONTS.map((f) => (
            <Choice key={f.id} on={prefs.font === f.id} onClick={() => change({ font: f.id })}>
              {f.label}
            </Choice>
          ))}
        </span>
        <span className="flex gap-1">
          <IconButton label={tx('Yazıyı küçült')} disabled={prefs.size <= SIZES.min} onClick={() => change({ size: prefs.size - 1 })}>
            <span className="text-xs">A−</span>
          </IconButton>
          <IconButton label={tx('Yazıyı büyüt')} disabled={prefs.size >= SIZES.max} onClick={() => change({ size: prefs.size + 1 })}>
            <span className="text-sm">A+</span>
          </IconButton>
        </span>
        <span className="flex items-center gap-2">
          <span className="telemetry text-ink-dim">
            {tx('{0} sözcük', words.toLocaleString(locale()))} • {tx('Yaklaşık {0} dk okuma', minutes)}
          </span>
          <select aria-label={tx('Okuma hızınız')} className={`${inputClass} !h-7 !w-auto !py-0 text-xs`} value={prefs.speed} onChange={(e) => change({ speed: Number(e.target.value) })}>
            {SPEEDS.map((n) => (
              <option key={n} value={n}>
                {tx('Dakikada {0} sözcük', n)}
              </option>
            ))}
          </select>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {voice === 'idle' ? (
            <Button onClick={listen}>{tx('Sesli dinle')}</Button>
          ) : (
            <>
              <Button onClick={voice === 'paused' ? aloud.resume : aloud.pause}>{voice === 'paused' ? tx('Sürdür') : tx('Duraklat')}</Button>
              <Button variant="quiet" onClick={aloud.stop}>
                {tx('Okumayı bitir')}
              </Button>
            </>
          )}
          <Button disabled={translation.busy} onClick={() => void translation.start()}>
            {translation.busy ? tx('Çevriliyor…') : tx('İki dilli oku')}
          </Button>
          <IconButton label={tx('Okuma görünümünü kapat')} onClick={() => useUI.getState().toggleReading(tab.id)}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </span>
        {translation.error && (
          <p role="alert" className="w-full text-xs text-danger-ink">
            {translation.error}
          </p>
        )}
      </div>
      <div className="kz-reader min-h-0 flex-1 overflow-y-auto" data-paper={prefs.paper} tabIndex={0}>
        <article className="mx-auto max-w-[42rem] px-6 py-10 leading-[1.75]" style={{ fontFamily: FONTS.find((f) => f.id === prefs.font)!.family, fontSize: `${prefs.size}px` }}>
          <h1 className="mb-6 text-[1.8em] leading-tight font-semibold">{doc.title}</h1>
          {doc.blocks.map((block, i) => (
            <div key={i}>
              <Block {...block} />
              {translation.lines[i] && <p className="-mt-2 mb-4 border-l-2 border-accent pl-3 opacity-75">{translation.lines[i]}</p>}
            </div>
          ))}
        </article>
      </div>
    </>
  );
}

export default function ReaderView({ tab }: { tab: Tab }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setFailed(false);
    void bridge.paneTool<Doc>(tab.id, 'reader').then(
      (d) => current && setDoc(d),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [tab.id, tab.url, attempt]);

  // Escape gives the page back, unless something lies on top or the press belongs to a box being typed in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role=dialog]')) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      if (useUI.getState().activeTabId === tab.id) useUI.getState().toggleReading(tab.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab.id]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian" data-testid="reader">
      {doc ? (
        <Article doc={doc} tab={tab} />
      ) : (
        <div className="m-auto flex flex-col items-center gap-3 p-6 text-center text-sm text-ink-dim">
          <p role={failed ? 'alert' : 'status'}>{failed ? tx('Bu sayfanın metni okunamadı.') : tx('Sayfa okunuyor…')}</p>
          <span className="flex gap-2">
            {failed && <Button onClick={() => setAttempt((n) => n + 1)}>{tx('Yeniden dene')}</Button>}
            <Button variant="quiet" onClick={() => useUI.getState().toggleReading(tab.id)}>
              {tx('Okuma görünümünü kapat')}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
