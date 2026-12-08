// Highlight, sign and black out a PDF. The pages are drawn on this computer.

import { useState, type PointerEvent } from 'react';
import { mark, tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { stem, toBase64 } from '../../lib/files';
import { useUI } from '../../store';
import { Button } from '../../components/ui';
import { burn, drawn, type Mark, type Point, type Tool } from './marks';

const TOOLS: { id: Tool; name: string }[] = [
  { id: 'redact', name: mark('Karart') },
  { id: 'highlight', name: mark('Vurgula') },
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

interface Open {
  name: string;
  data: string;
  pages: number;
}
interface Shown {
  page: number;
  png: string;
}

function Layer({ marks, tool, add }: { marks: Mark[]; tool: Tool; add: (from: Point, path: Point[]) => void }) {
  const [drag, setDrag] = useState<{ from: Point; path: Point[] } | null>(null);
  const at = (e: PointerEvent<SVGSVGElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - box.left) / (box.width || 1), (e.clientY - box.top) / (box.height || 1)];
  };
  const preview = drag ? drawn(tool, 0, drag.from, drag.path) : null;
  return (
    <svg
      data-testid="pdf-layer"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDrag({ from: at(e), path: [] });
      }}
      onPointerMove={(e) => {
        const point = at(e);
        setDrag((d) => d && { ...d, path: [...d.path, point] });
      }}
      onPointerUp={(e) => {
        if (drag) add(drag.from, [...drag.path, at(e)]);
        setDrag(null);
      }}
    >
      {[...marks, ...(preview ? [preview] : [])].map((m, i) =>
        m.kind === 'ink' ? (
          <polyline key={i} points={m.points.map((p) => p.join(',')).join(' ')} fill="none" stroke="#0d1a73" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : (
          <rect key={i} x={m.x} y={m.y} width={m.w} height={m.h} fill={m.kind === 'redact' ? '#000' : 'rgba(255,217,0,0.4)'} />
        ),
      )}
    </svg>
  );
}

export default function PdfStudio() {
  const [file, setFile] = useState<Open | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [tool, setTool] = useState<Tool>('redact');
  const [busy, setBusy] = useState('');

  const work = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    try {
      await job();
    } catch (e) {
      complain(e);
    } finally {
      setBusy('');
    }
  };

  const open = (chosen: File) =>
    work(tx('Açılıyor…'), async () => {
      const data = await toBase64(chosen);
      const first = await bridge.studioPage(data, 0);
      setFile({ name: chosen.name, data, pages: first.pages });
      setShown({ page: 0, png: first.png });
      setMarks([]);
    });

  const turn = (page: number) =>
    work(tx('Açılıyor…'), async () => {
      const next = await bridge.studioPage(file!.data, page);
      setShown({ page, png: next.png });
    });

  const scan = () =>
    work(tx('Taranıyor…'), async () => {
      const found: Mark[] = [];
      for (let page = 0; page < file!.pages; page++) {
        const hits = await bridge.studioScan(file!.data, page);
        found.push(...hits.map((f): Mark => ({ page, kind: 'redact', x: f.x, y: f.y, w: f.w, h: f.h, label: `${tx(KINDS[f.kind]!)}: ${f.text}` })));
      }
      setMarks((all) => [...all.filter((m) => !(m.kind !== 'ink' && m.label)), ...found]);
      say(found.length ? tx('{0} yer işaretlendi; kaydetmeden önce gözden geçirin.', found.length) : tx('Hassas bilgi bulunamadı; elle de işaretleyebilirsiniz.'));
    });

  const redacting = marks.some((m) => m.kind === 'redact');
  const save = () =>
    work(tx('Kaydediliyor…'), async () => {
      const name = `${stem(file!.name)} ${tx('işaretli')}`;
      let saved: string | null;
      if (redacting) {
        const pages = [];
        for (let page = 0; page < file!.pages; page++) {
          const drawnPage = await bridge.studioPage(file!.data, page);
          const jpeg = await burn(drawnPage.png, marks.filter((m) => m.page === page));
          pages.push({ jpeg, width: drawnPage.width, height: drawnPage.height });
        }
        saved = await bridge.studioFlatten(pages, name);
      } else {
        const over = marks.map((m) => (m.kind === 'ink' ? m : { page: m.page, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h }));
        saved = await bridge.studioAnnotate(file!.data, over, name);
      }
      if (saved) say(tx('Kaydedildi: {0}', saved));
    });

  const here = shown ? marks.filter((m) => m.page === shown.page) : [];
  return (
    <div className="space-y-3">
      <label className="block cursor-pointer rounded-md border border-dashed border-line-strong p-3 text-center text-[13px] text-ink-dim hover:bg-white/5">
        {file ? file.name : tx('PDF seçin veya sürükleyin')}
        <input
          type="file"
          aria-label={tx('PDF seçin veya sürükleyin')}
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void open(chosen);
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
            <Button disabled={!marks.length} onClick={() => setMarks((all) => all.slice(0, -1))}>
              {tx('Geri al')}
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
            <Button variant="primary" disabled={!!busy || !marks.length} onClick={() => void save()}>
              {tx('Kopyayı kaydet')}
            </Button>
          </div>
          {redacting && <p className="text-xs text-warn">{tx('Karartma var: kopyanın sayfaları resme çevrilir, gizlenen yazı dosyada kalmaz.')}</p>}
          {busy && (
            <p role="status" className="text-xs text-ink-dim">
              {busy}
            </p>
          )}
          <div className="relative mx-auto w-full max-w-3xl border border-line bg-white select-none">
            <img src={`data:image/png;base64,${shown.png}`} alt={tx('{0}. sayfa', shown.page + 1)} className="block w-full" draggable={false} />
            <Layer
              marks={here}
              tool={tool}
              add={(from, path) => {
                const made = drawn(tool, shown.page, from, path);
                if (made) setMarks((all) => [...all, made]);
              }}
            />
          </div>
          {here.length > 0 && (
            <ul aria-label={tx('Bu sayfadaki işaretler')} className="text-xs">
              {here.map((m, i) => (
                <li key={i} className="flex items-center justify-between gap-2 border-b border-line py-1">
                  <span className="min-w-0 break-all">{m.kind !== 'ink' && m.label ? m.label : tx(TOOLS.find((t) => t.id === m.kind)!.name)}</span>
                  <Button variant="quiet" onClick={() => setMarks((all) => all.filter((other) => other !== m))}>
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
