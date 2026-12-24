// Highlight, comment, sign, search and black out a PDF. The pages are drawn on this computer.

import { useEffect, useRef, useState } from 'react';
import { mark, tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { stem, toBase64 } from '../../lib/files';
import { useUI } from '../../store';
import { Button, inputClass } from '../../components/ui';
import { docOfPng } from '../draw/files';
import * as hist from '../draw/history';
import { keepDrawing, keptDrawing } from '../draw/kept';
import { keepPdf, keptPdf, type OpenPdf } from './keptPdf';
import { burn, drawn, pageList, type Mark, type Tool } from './marks';
import { Layer } from './PdfLayer';

const TOOLS: { id: Tool; name: string }[] = [
  { id: 'redact', name: mark('Karart') },
  { id: 'highlight', name: mark('Vurgula') },
  { id: 'note', name: mark('Not') },
  { id: 'ink', name: mark('İmza çiz') },
];
const KINDS: Record<string, string> = {
  national_id: mark('TC kimlik no'),
  iban: mark('IBAN'),
  card: mark('Kart no'),
  email: mark('E-posta'),
  phone: mark('Telefon'),
  address: mark('Adres'),
};

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};
/** Thrown between two pages when the user stops a long job. */
class Stopped extends Error {}

export default function PdfStudio({ toDrawing }: { toDrawing?: () => void }) {
  const [file, setFile] = useState<OpenPdf | null>(() => keptPdf()?.file ?? null);
  const [shown, setShown] = useState<{ page: number; png: string } | null>(keptPdf);
  const [h, setH] = useState<hist.History<Mark[]>>(() => keptPdf()?.marks ?? hist.start<Mark[]>([]));
  const [tool, setTool] = useState<Tool>('redact');
  const [busy, setBusy] = useState('');
  const [ranges, setRanges] = useState('');
  const [wanted, setWanted] = useState('');
  const [hits, setHits] = useState<Mark[] | null>(null);
  const stop = useRef(false);
  const marks = h.now;
  const change = (next: Mark[], tag?: string) => setH((old) => hist.push(old, next, tag ?? null));

  // Marks that were not saved wait here while another part of the studio is open.
  useEffect(() => keepPdf(file && shown && hist.isDirty(h) ? { file, ...shown, marks: h } : null), [file, shown, h]);

  const work = async (what: string, job: () => Promise<void>) => {
    stop.current = false;
    setBusy(what);
    try {
      await job();
    } catch (e) {
      if (e instanceof Stopped) say(tx('Durduruldu; dosyaya bir şey yazılmadı.'));
      else complain(e);
    } finally {
      setBusy('');
    }
  };
  /** One page after another, so that a large document can be stopped in between. */
  const paged = async (what: string, pages: number[], each: (page: number) => Promise<void>) => {
    for (const [i, page] of pages.entries()) {
      if (stop.current) throw new Stopped();
      if (pages.length > 1) setBusy(`${what} ${i + 1} / ${pages.length}`);
      await each(page);
    }
    if (stop.current) throw new Stopped();
  };

  const open = (chosen: File) =>
    work(tx('Açılıyor…'), async () => {
      const data = await toBase64(chosen);
      const [first, signed] = await Promise.all([bridge.studioPage(data, 0), bridge.studioSigned(data).catch(() => false)]);
      setFile({ name: chosen.name, data, pages: first.pages, signed });
      setShown({ page: 0, png: first.png });
      setH(hist.start<Mark[]>([]));
      setHits(null);
      setRanges('');
    });

  const turn = (page: number) =>
    work(tx('Açılıyor…'), async () => {
      const next = await bridge.studioPage(file!.data, page);
      setShown({ page, png: next.png });
    });

  const everyPage = () => Array.from({ length: file!.pages }, (_, i) => i);
  const scan = () =>
    work(tx('Taranıyor…'), async () => {
      const found: Mark[] = [];
      await paged(tx('Taranıyor…'), everyPage(), async (page) => {
        const seen = await bridge.studioScan(file!.data, page);
        found.push(...seen.map((f): Mark => ({ page, kind: 'redact', x: f.x, y: f.y, w: f.w, h: f.h, label: `${tx(KINDS[f.kind]!)}: ${f.text}` })));
      });
      change([...marks.filter((m) => !(m.kind === 'redact' && m.label)), ...found]);
      say(found.length ? tx('{0} yer işaretlendi; kaydetmeden önce gözden geçirin.', found.length) : tx('Hassas bilgi bulunamadı; elle de işaretleyebilirsiniz.'));
    });

  const search = () =>
    work(tx('Aranıyor…'), async () => {
      const found: Mark[] = [];
      await paged(tx('Aranıyor…'), everyPage(), async (page) => {
        found.push(...(await bridge.studioFind(file!.data, page, wanted)).map((p): Mark => ({ page, kind: 'highlight', ...p })));
      });
      setHits(found);
      const first = found[0];
      if (first && first.page !== shown!.page) setShown({ page: first.page, png: (await bridge.studioPage(file!.data, first.page)).png });
    });
  const take = (kind: 'highlight' | 'redact') => {
    change([...marks, ...(hits ?? []).map((m): Mark => ({ ...m, kind, ...(kind === 'redact' && { label: wanted.trim() }) }) as Mark)]);
    setHits(null);
  };

  const redacting = marks.some((m) => m.kind === 'redact');
  const chosen = file ? pageList(ranges, file.pages) : null;
  const written = marks.filter((m) => m.kind !== 'note' || m.text.trim());
  const save = () =>
    work(tx('Kaydediliyor…'), async () => {
      const name = `${stem(file!.name)} ${tx('işaretli')}`;
      const kept = written.filter((m) => chosen!.includes(m.page));
      let saved: string | null;
      if (kept.some((m) => m.kind === 'redact')) {
        const pages: { jpeg: string; width: number; height: number }[] = [];
        await paged(tx('Kaydediliyor…'), chosen!, async (page) => {
          const drawnPage = await bridge.studioPage(file!.data, page);
          const jpeg = await burn(drawnPage.png, kept.filter((m) => m.page === page));
          pages.push({ jpeg, width: drawnPage.width, height: drawnPage.height });
        });
        saved = await bridge.studioFlatten(pages, name);
      } else {
        const over = kept.map((m) => (m.kind === 'ink' || m.kind === 'note' ? m : { page: m.page, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h }));
        saved = await bridge.studioAnnotate(file!.data, over, name, ranges.trim() || null);
      }
      if (!saved) return;
      setH((old) => ({ ...old, saved: old.now }));
      say(tx('Kaydedildi: {0}', saved));
    });

  const draw = () =>
    work(tx('Açılıyor…'), async () => {
      const there = keptDrawing();
      if (there && hist.isDirty(there.history)) return say(tx('Önce Çizim bölümündeki açık çizimi kaydedin veya kapatın.'));
      keepDrawing({ history: hist.start(await docOfPng(shown!.png)), name: `${stem(file!.name)} ${shown!.page + 1}` });
      toDrawing?.();
    });

  const here = shown ? marks.filter((m) => m.page === shown.page) : [];
  const nameOf = (m: Mark) => (m.kind === 'note' ? tx('Not') : m.kind !== 'ink' && m.label ? m.label : tx(TOOLS.find((t) => t.id === m.kind)!.name));
  return (
    <div className="space-y-3">
      <label
        className="block cursor-pointer rounded-xl border border-dashed border-line-strong p-3 text-center text-[13px] text-ink-dim hover:bg-wash/5"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer.files[0];
          if (dropped) void open(dropped);
        }}
      >
        {file ? file.name : tx('PDF seçin veya sürükleyin')}
        <input
          type="file"
          aria-label={tx('PDF seçin veya sürükleyin')}
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) void open(picked);
          }}
        />
      </label>

      {file && shown && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={tx('PDF araçları')}>
            {TOOLS.map((t) => (
              <Button key={t.id} aria-pressed={tool === t.id} variant={tool === t.id ? 'primary' : 'secondary'} onClick={() => setTool(t.id)}>
                {tx(t.name)}
              </Button>
            ))}
            <Button disabled={!!busy} onClick={() => void scan()}>
              {tx('Hassas bilgileri bul')}
            </Button>
            <Button disabled={!h.past.length} onClick={() => setH(hist.undo)}>
              {tx('Geri al')}
            </Button>
            <Button disabled={!h.next.length} onClick={() => setH(hist.redo)}>
              {tx('Yinele')}
            </Button>
            <span className="mx-1 flex items-center gap-1">
              <Button disabled={!!busy || shown.page === 0} aria-label={tx('Önceki sayfa')} onClick={() => void turn(shown.page - 1)}>
                ←
              </Button>
              <span className="telemetry">{`${shown.page + 1} / ${file.pages}`}</span>
              <Button disabled={!!busy || shown.page + 1 >= file.pages} aria-label={tx('Sonraki sayfa')} onClick={() => void turn(shown.page + 1)}>
                →
              </Button>
            </span>
            {toDrawing && (
              <Button disabled={!!busy} onClick={() => void draw()}>
                {tx('Sayfayı çiz')}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form
              role="search"
              className="flex min-w-56 flex-1 items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (wanted.trim() && !busy) void search();
              }}
            >
              <input
                type="search"
                aria-label={tx('Belgede ara')}
                placeholder={tx('Belgede ara')}
                value={wanted}
                onChange={(e) => {
                  setWanted(e.target.value);
                  setHits(null);
                }}
                className={inputClass}
              />
              <Button type="submit" disabled={!!busy || !wanted.trim()}>
                {tx('Bul')}
              </Button>
            </form>
            <input
              aria-label={tx('Kopyaya girecek sayfalar')}
              title={tx('Kopyaya girecek sayfalar')}
              placeholder={tx('Tüm sayfalar, ya da 1-3, 5')}
              aria-invalid={!chosen}
              value={ranges}
              onChange={(e) => setRanges(e.target.value)}
              className={`${inputClass} !w-52`}
            />
            <Button variant="primary" disabled={!!busy || !chosen || (!written.length && !ranges.trim())} onClick={() => void save()}>
              {tx('Kopyayı kaydet')}
            </Button>
          </div>
          {hits && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-[13px]">
              {hits.length ? tx('{0} yerde bulundu.', hits.length) : tx('Bulunamadı. Sayfalar okunarak aranır; çok küçük yazı atlanabilir.')}
              {hits.length > 0 && <Button onClick={() => take('highlight')}>{tx('Hepsini vurgula')}</Button>}
              {hits.length > 0 && <Button onClick={() => take('redact')}>{tx('Hepsini karart')}</Button>}
            </p>
          )}
          {file.signed && <p className="text-xs text-warn">{tx('Bu belge imzalı. Kaydedilen kopyada imza geçersiz olur; asıl dosya değişmez.')}</p>}
          {redacting && <p className="text-xs text-warn">{tx('Karartma var: kopyanın sayfaları resme çevrilir, gizlenen yazı dosyada kalmaz.')}</p>}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-xs text-ink-dim">
              {busy}
              {/\d \/ \d/.test(busy) && (
                <Button className="!min-h-7 !px-2 !text-xs" onClick={() => (stop.current = true)}>
                  {tx('Durdur')}
                </Button>
              )}
            </p>
          )}
          <div className="relative mx-auto w-full max-w-3xl border border-line bg-white select-none">
            <img src={`data:image/png;base64,${shown.png}`} alt={tx('{0}. sayfa', shown.page + 1)} className="block w-full" draggable={false} />
            <Layer
              marks={[...here, ...(hits ?? []).filter((m) => m.page === shown.page)]}
              tool={tool}
              add={(from, path) => {
                const made = drawn(tool, shown.page, from, path);
                if (made) change([...marks, made]);
              }}
            />
          </div>
          {here.length > 0 && (
            <ul aria-label={tx('Bu sayfadaki işaretler')} className="text-xs">
              {here.map((m, i) => (
                <li key={i} className="flex items-center justify-between gap-2 border-b border-line py-1">
                  {m.kind === 'note' ? (
                    <textarea
                      aria-label={tx('Not')}
                      autoFocus={!m.text}
                      rows={2}
                      maxLength={5000}
                      value={m.text}
                      onChange={(e) => change(marks.map((other) => (other === m ? { ...m, text: e.target.value } : other)), `note:${marks.indexOf(m)}`)}
                      onBlur={() => setH(hist.seal)}
                      className={`${inputClass} py-1.5`}
                    />
                  ) : (
                    <span className="min-w-0 break-all">{nameOf(m)}</span>
                  )}
                  <Button variant="quiet" aria-label={tx('Kaldır: {0}', nameOf(m))} onClick={() => change(marks.filter((other) => other !== m))}>
                    {tx('Kaldır')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
