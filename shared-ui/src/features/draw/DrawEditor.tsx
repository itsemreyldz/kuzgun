// The drawing editor: for a screenshot, a picture of the user's or an empty sheet.
// It is loaded when first used, and everything happens on this computer.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { errorText } from '../../i18n';
import { Button, IconButton } from '../../components/ui';
import { MoreIcon } from '../../components/icons';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import * as arrange from './arrange';
import { copy, print, save, type Format } from './exporting';
import { ExportPanel } from './ExportPanel';
import { pictureOf } from './files';
import * as hist from './history';
import { firstStyle, type Doc, type Style, type Tool } from './model';
import { Inspector, Layers, toolOf, ToolRail } from './Panels';
import { flat, type Drawable } from './render';
import { ToolIcon } from './ToolIcon';
import { Stage, zoomed, type View } from './Stage';

const say = (text: string) => useUI.getState().showToast(text);
const GRID = 20;

export interface EditorProps {
  start: hist.History;
  name: string;
  firstTool?: Tool;
  /** Told of every step, so that the owner can keep the drawing. */
  onChange?: (h: hist.History) => void;
  /** The drawing was written to a file, or put on the download shelf. */
  onDone?: (where: 'file' | 'shelf') => void;
  /** Buttons of the place the editor is in. */
  children?: ReactNode;
}

export function DrawEditor({ start, name, firstTool = 'select', onChange, onDone, children }: EditorProps) {
  const [h, setH] = useState(start);
  const [tool, setToolNow] = useState<Tool>(firstTool);
  const [chosen, choose] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [style, setStyle] = useState<Style>(() => firstStyle(start.now));
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [grid, setGrid] = useState(false);
  const [picture, setPicture] = useState<Drawable | null>(null);
  const [exporting, setExporting] = useState(false);
  const [more, setMore] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const room = useRef<[number, number]>([800, 600]);
  const fitted = useRef('');
  const doc = h.now;

  useEffect(() => onChange?.(h), [h, onChange]);

  const src = doc.base?.src;
  useEffect(() => {
    let live = true;
    setPicture(null);
    if (src) void pictureOf({ src, x: 0, y: 0, w: 1, h: 1 }).then((p) => live && setPicture(p), () => live && say(tx('Görsel açılamadı.')));
    return () => {
      live = false;
    };
  }, [src]);

  const fit = useCallback((d: Doc) => {
    const [w, hh] = room.current;
    const scale = Math.min(1, (w - 48) / d.w, (hh - 48) / d.h);
    setView({ scale: Math.max(0.02, scale), x: (w - d.w * scale) / 2, y: (hh - d.h * scale) / 2 });
  }, []);
  // A page of another size is shown whole again.
  useEffect(() => {
    const size = `${doc.w}x${doc.h}`;
    if (fitted.current !== size) fit(doc);
    fitted.current = size;
  }, [doc, fit]);

  const commit = useCallback((next: Doc, tag?: string) => setH((old) => hist.push(old, next, tag ?? null)), []);
  const seal = useCallback(() => setH(hist.seal), []);
  const step = (go: (old: hist.History) => hist.History) => {
    setEditing(null);
    setH(go);
  };
  const setTool = (t: Tool) => {
    setToolNow(t);
    if (t !== 'select') choose([]);
  };
  const closer = (by: number) => setView((v) => zoomed(v, by, [room.current[0] / 2, room.current[1] / 2]));
  const ready = !doc.base || !!picture;
  const alive = chosen.filter((id) => doc.shapes.some((s) => s.id === id));

  const onKeys = (e: KeyboardEvent): boolean => {
    const key = e.key.toLowerCase();
    if (e.ctrlKey && !e.altKey) {
      if (key === 'z') step(e.shiftKey ? hist.redo : hist.undo);
      else if (key === 'y') step(hist.redo);
      else if (key === 'a') {
        setToolNow('select');
        choose(doc.shapes.filter((s) => !s.locked && !s.hidden).map((s) => s.id));
      } else if (key === 'd' && alive.length) {
        const next = arrange.duplicate(doc, alive, 16);
        commit(next.doc);
        choose(next.ids);
      } else if (key === 'g' && alive.length) commit(e.shiftKey ? arrange.ungroup(doc, alive) : arrange.group(doc, alive));
      else if (key === '0') fit(doc);
      else if (key === '+' || key === '=') closer(1.25);
      else if (key === '-') closer(0.8);
      else return ['d', 'g'].includes(key);
      return true;
    }
    if (e.altKey || e.metaKey) return false;
    const by = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { arrowleft: [-by, 0], arrowright: [by, 0], arrowup: [0, -by], arrowdown: [0, by] };
    if (arrows[key]) {
      if (alive.length) commit(arrange.move(doc, alive, ...arrows[key]), `keys:${alive.join()}`);
      else setView((v) => ({ ...v, x: v.x - arrows[key]![0] * 24, y: v.y - arrows[key]![1] * 24 }));
      return true;
    }
    if ((key === 'delete' || key === 'backspace') && alive.length) {
      commit(arrange.remove(doc, alive));
      choose([]);
      return true;
    }
    if ((key === '[' || key === ']') && alive.length) {
      commit(arrange.reorder(doc, alive, key === ']' ? 'forward' : 'backward'));
      return true;
    }
    const next = !e.shiftKey && !e.ctrlKey ? toolOf(key) : undefined;
    if (next) setTool(next);
    return !!next;
  };

  const work = async (job: () => Promise<void>) => {
    try {
      await job();
    } catch (e) {
      const err = toCmdError(e);
      say(errorText(err.code, err.message));
    }
  };
  const write = (format: Format, scale = 1) =>
    work(async () => {
      const path = await save(doc, picture, format, name, scale);
      if (!path) return;
      setH((old) => ({ ...old, saved: old.now }));
      setExporting(false);
      say(tx('Kaydedildi: {0}', path));
      // A project is kept to go on with.
      if (format !== 'project') onDone?.('file');
    });

  const MORE: [string, () => void][] = [
    [tx('Panoya kopyala'), () => void copy(doc, picture).then(() => say(tx('Görüntü panoya kopyalandı.')), () => say(tx('Görüntü panoya kopyalanamadı; kaydedebilirsiniz.')))],
    [tx('Rafa koy'), () => void bridge.shelfAdd(`${name}.png`, flat(doc, picture, 'image/png').toDataURL('image/png').split(',')[1] ?? '').then(() => { say(tx('Görüntü indirme rafında; istediğiniz yükleme kutusuna sürükleyin.')); onDone?.('shelf'); }, () => say(tx('Görüntü rafa konulamadı.')))],
    [tx('Yazdır'), () => void work(() => print(doc, picture))],
  ];

  return (
    <div data-testid="draw" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-3 py-1.5">
        <IconButton label={tx('Geri al')} hint="Ctrl+Z" disabled={!h.past.length} onClick={() => step(hist.undo)}><ToolIcon name="undo" /></IconButton>
        <IconButton label={tx('Yinele')} hint="Ctrl+Y" disabled={!h.next.length} onClick={() => step(hist.redo)}><ToolIcon name="redo" /></IconButton>
        <span className="mx-1 h-5 border-l border-line" />
        <IconButton label={tx('Uzaklaştır')} hint="Ctrl+-" onClick={() => closer(0.8)}>−</IconButton>
        <button type="button" title={tx('Ekrana sığdır')} aria-label={tx('Ekrana sığdır')} onClick={() => fit(doc)} className="min-h-8 w-14 cursor-pointer rounded-md text-xs tabular-nums hover:bg-wash/[0.08]">{`%${Math.round(view.scale * 100)}`}</button>
        <IconButton label={tx('Yakınlaştır')} hint="Ctrl++" onClick={() => closer(1.25)}>+</IconButton>
        <Button variant="quiet" aria-pressed={grid} className={grid ? '!text-accent' : ''} onClick={() => setGrid(!grid)}>{tx('Izgara')}</Button>
        <span className="min-w-2 flex-1 truncate px-2 text-center text-xs text-ink-dim">{name}{hist.isDirty(h) ? ' •' : ''}</span>
        <div className="relative">
          <IconButton label={tx('Diğer')} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore(!more)} disabled={!ready}><MoreIcon width={17} height={17} /></IconButton>
          {more && (
            <div
              role="menu"
              aria-label={tx('Diğer')}
              className="glass kz-pop absolute right-0 top-9 z-10 w-48 rounded-xl p-1"
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setMore(false);
              }}
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMore(false)}
            >
              {MORE.map(([label, run], i) => (
                <button key={label} type="button" role="menuitem" autoFocus={i === 0} onClick={() => { setMore(false); run(); }} className="block min-h-8 w-full cursor-pointer rounded-lg px-3 text-left text-[13px] hover:bg-wash/[0.08] focus-visible:bg-wash/[0.08]">{label}</button>
              ))}
            </div>
          )}
        </div>
        <Button disabled={!ready} onClick={() => setExporting(true)}>{tx('Dışa aktar…')}</Button>
        <Button variant="primary" disabled={!ready} onClick={() => void write('png')}>{tx('Kaydet')}</Button>
        {children}
      </div>
      <div className="flex min-h-0 flex-1">
        <ToolRail tool={tool} setTool={(t) => { setTool(t); stage.current?.focus({ preventScroll: true }); }} />
        <Stage doc={doc} picture={picture} tool={tool} style={style} chosen={alive} editing={editing} view={view} grid={grid ? GRID : 0} setView={setView} setTool={setTool} choose={choose} setEditing={setEditing} commit={commit} seal={seal} onKeys={onKeys} focus={stage}
          onRoom={(w, hh) => { room.current = [w, hh]; if (!fitted.current) fit(doc); }} />
        <aside aria-label={tx('Çizim ayarları')} className="w-60 shrink-0 overflow-y-auto border-l border-line">
          <Inspector doc={doc} tool={tool} chosen={doc.shapes.filter((s) => alive.includes(s.id))} style={style} setStyle={setStyle} commit={commit} seal={seal} choose={choose} />
          <Layers doc={doc} chosen={alive} commit={commit} choose={(ids) => { setToolNow('select'); choose(ids); }} />
          {!doc.shapes.length && tool === 'select' && <p className="px-3 py-3 text-xs text-ink-dim">{tx('Soldan bir araç seçin ve sayfada sürükleyin. Klavyeyle: araç harfine, sonra Enter’a basın.')}</p>}
        </aside>
      </div>
      <p id="kz-draw-help" className="sr-only">{tx('Enter seçili aracın şeklini ortaya ekler, ok tuşları taşır, Delete siler, Escape bırakır.')}</p>
      {exporting && <ExportPanel doc={doc} picture={picture} onSave={(f, k) => void write(f, k)} onClose={() => setExporting(false)} />}
    </div>
  );
}
