// Beside the sheet: the tools on the left; look, order and layers of what is chosen on the right.

import { useId, type ReactNode } from 'react';
import { EyeIcon, EyeOffIcon, LockIcon } from '../../components/icons';
import { Button, IconButton, inputClass } from '../../components/ui';
import { mark, tx } from '../../lib/lang';
import * as arrange from './arrange';
import { hasText, isPath, isUpright, SWATCHES, type Doc, type Kind, type Shape, type Style, type Tool } from './model';
import { grown } from './render';
import { ToolIcon } from './ToolIcon';

/** Tools in their groups, each with the key that takes it up. */
export const TOOLS: [Tool, string, string][][] = [
  [['select', mark('Seç'), 'v'], ['pan', mark('Kaydır'), 'h'], ['crop', mark('Kırp'), 'c'], ['eraser', mark('Silgi'), 'e']],
  [['pen', mark('Kalem'), 'p'], ['marker', mark('Fosforlu kalem'), 'm'], ['line', mark('Çizgi'), 'l'], ['arrow', mark('Ok'), 'a'], ['double', mark('Çift ok'), 'd'], ['curve', mark('Eğri'), 'b'], ['link', mark('Bağlantı çizgisi'), 'k']],
  [['rect', mark('Dikdörtgen'), 'r'], ['round', mark('Yuvarlak kutu'), 'u'], ['ellipse', mark('Elips'), 'o'], ['polygon', mark('Çokgen'), 'g']],
  [['text', mark('Metin'), 't'], ['balloon', mark('Konuşma balonu'), 'q'], ['step', mark('Numaralı adım'), 'n'], ['sticky', mark('Yapışkan not'), 'y']],
  [['blur', mark('Bulanıklaştır'), 'w'], ['redact', mark('Karart'), 'x']],
];
const NAMES = new Map(TOOLS.flat().map(([tool, name]) => [tool, name]));
export const toolOf = (key: string): Tool | undefined => TOOLS.flat().find(([, , k]) => k === key)?.[0];
export const nameOf = (s: Shape) => (s.text?.trim() ? s.text.trim().split('\n')[0]!.slice(0, 40) : `${tx(NAMES.get(s.kind)!)}${s.n ? ` ${s.n}` : ''}`);

export const ToolRail = ({ tool, setTool }: { tool: Tool; setTool: (t: Tool) => void }) => (
  <div role="toolbar" aria-orientation="vertical" aria-label={tx('Çizim araçları')} className="w-[84px] shrink-0 overflow-y-auto border-r border-line p-2">
    {TOOLS.map((group, i) => (
      <div key={i} className="grid grid-cols-2 gap-1 border-t border-line py-2 first:border-t-0 first:pt-0">
        {group.map(([id, name, key]) => (
          <IconButton key={id} label={tx(name)} hint={key.toUpperCase()} pressed={tool === id} onClick={() => setTool(id)}>
            <ToolIcon name={id} />
          </IconButton>
        ))}
      </div>
    ))}
  </div>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="border-t border-line px-3 py-3 first:border-t-0">
    <h3 className="mb-2 text-xs font-medium text-ink-dim">{title}</h3>
    {children}
  </section>
);

function Slide({ label, value, min, max, step = 1, show, onChange, onDone }: { label: string; value: number; min: number; max: number; step?: number; show: string; onChange: (v: number) => void; onDone: () => void }) {
  const id = useId();
  return (
    <div className="mt-2 grid grid-cols-[72px_1fr_40px] items-center gap-2 text-xs">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onDone} onBlur={onDone} className="min-w-0 accent-[var(--kz-accent)]" />
      <output htmlFor={id} className="text-right tabular-nums text-ink-dim">{show}</output>
    </div>
  );
}

function Colours({ label, value, none, onChange, onDone }: { label: string; value: string | null; none?: boolean; onChange: (c: string | null) => void; onDone: () => void }) {
  return (
    <div role="group" aria-label={label} className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="w-full text-xs">{label}</span>
      {none && <button type="button" aria-label={tx('Dolgusuz')} title={tx('Dolgusuz')} aria-pressed={value === null} onClick={() => onChange(null)} className="kz-colour kz-colour-none" />}
      {SWATCHES.map((c) => (
        <button key={c} type="button" aria-label={c} title={c} aria-pressed={value === c} onClick={() => onChange(c)} className="kz-colour" style={{ backgroundColor: c }} />
      ))}
      <input type="color" aria-label={tx('Başka renk')} title={tx('Başka renk')} value={value ?? '#ffffff'} onChange={(e) => onChange(e.target.value)} onBlur={onDone} className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0" />
    </div>
  );
}

function Measure({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <label htmlFor={id} className="w-4 text-ink-dim">{label}</label>
      <input id={id} type="number" value={Math.round(value)} onChange={(e) => e.target.value !== '' && Number.isFinite(Number(e.target.value)) && onChange(Number(e.target.value))} className={`${inputClass} !min-h-7 !px-2 tabular-nums`} />
    </div>
  );
}

const SIDES: [arrange.Side, string][] = [['left', mark('Sola hizala')], ['center', mark('Yatay ortala')], ['right', mark('Sağa hizala')], ['top', mark('Üste hizala')], ['middle', mark('Dikey ortala')], ['bottom', mark('Alta hizala')]];

export interface InspectorProps {
  doc: Doc;
  tool: Tool;
  chosen: Shape[];
  style: Style;
  setStyle: (s: Style) => void;
  commit: (doc: Doc, tag?: string) => void;
  seal: () => void;
  choose: (ids: string[]) => void;
}

export function Inspector({ doc, tool, chosen, style, setStyle, commit, seal, choose }: InspectorProps) {
  const ids = chosen.map((s) => s.id);
  const open = chosen.filter((s) => !s.locked);
  const look = open[0] ?? style;
  const kinds: Kind[] = open.length ? open.map((s) => s.kind) : ['select', 'pan', 'eraser', 'crop'].includes(tool) ? [] : [tool as Kind];
  const plain = kinds.every((k) => k === 'redact' || k === 'blur');
  /** For what is chosen, and for what will be drawn next. */
  const set = (p: Partial<Style>) => {
    if (!open.length) return setStyle({ ...style, ...p });
    if (open.length === 1 && open[0]!.kind !== 'marker') setStyle({ ...style, ...p });
    commit({ ...doc, shapes: doc.shapes.map((s) => (open.includes(s) && s.kind !== 'redact' && s.kind !== 'blur' ? (s.text === undefined ? { ...s, ...p } : grown({ ...s, ...p })) : s)) }, `${Object.keys(p)[0]}:${ids.join()}`);
  };
  const one = open.length === 1 && open[0]!.kind !== 'link' ? open[0]! : null;
  const place = (p: Partial<Shape>) => one && commit(arrange.patch(doc, [one.id], p), `place:${one.id}`);
  const act = (next: Doc) => {
    seal();
    commit(next);
  };
  return (
    <>
      {kinds.length > 0 && !plain && (
        <Section title={open.length ? tx('Görünüş') : tx('Yeni çizimin görünüşü')}>
          <Colours label={kinds.every((k) => k === 'text' || k === 'sticky') ? tx('Yazı rengi') : tx('Renk')} value={look.color} onChange={(c) => c && set({ color: c })} onDone={seal} />
          {kinds.some((k) => ['rect', 'round', 'ellipse', 'polygon', 'balloon', 'sticky'].includes(k)) && <Colours label={tx('Dolgu')} value={look.fill} none={!kinds.includes('balloon') && !kinds.includes('sticky')} onChange={(fill) => set({ fill })} onDone={seal} />}
          {kinds.some((k) => !['text', 'sticky', 'step'].includes(k)) && <Slide label={tx('Kalınlık')} value={look.width} min={1} max={60} show={`${Math.round(look.width)}`} onChange={(width) => set({ width })} onDone={seal} />}
          {kinds.some(hasText) && <Slide label={tx('Yazı boyu')} value={look.size} min={8} max={160} show={`${Math.round(look.size)}`} onChange={(size) => set({ size })} onDone={seal} />}
          <Slide label={tx('Opaklık')} value={Math.round(look.opacity * 100)} min={10} max={100} step={5} show={`%${Math.round(look.opacity * 100)}`} onChange={(v) => set({ opacity: v / 100 })} onDone={seal} />
          {kinds.some((k) => (isPath(k) && k !== 'marker') || k === 'link' || k === 'rect' || k === 'round' || k === 'ellipse') && (
            <div className="mt-2 flex gap-1.5">
              <Button className="!min-h-7 flex-1 !px-2 !text-xs" aria-pressed={look.dash} variant={look.dash ? 'primary' : 'secondary'} onClick={() => set({ dash: !look.dash })}>{tx('Kesikli')}</Button>
              {kinds.some((k) => isPath(k)) && <Button className="!min-h-7 flex-1 !px-2 !text-xs" aria-pressed={look.cap === 'butt'} variant={look.cap === 'butt' ? 'primary' : 'secondary'} onClick={() => set({ cap: look.cap === 'butt' ? 'round' : 'butt' })}>{tx('Düz uç')}</Button>}
            </div>
          )}
        </Section>
      )}
      {kinds.includes('blur') && <p className="border-t border-line px-3 py-3 text-xs text-warn">{tx('Bulanıklaştırma yalnız süstür, bilgi gizlemez. Gizlemek için Karart aracını kullanın.')}</p>}
      {kinds.includes('redact') && <p className="border-t border-line px-3 py-3 text-xs text-ink-dim">{tx('Karartılan yer dışa aktarılan görselde bulunmaz. Proje dosyası ise asıl görseli içerir.')}</p>}
      {open.length > 0 && (
        <Section title={tx('Yerleşim')}>
          {one && (
            <div className="grid grid-cols-2 gap-1.5">
              <Measure label="X" value={one.x} onChange={(x) => place({ x })} />
              <Measure label="Y" value={one.y} onChange={(y) => place({ y })} />
              <Measure label={tx('G')} value={one.w} onChange={(w) => w > 0 && place({ w })} />
              <Measure label={tx('B')} value={one.h} onChange={(h) => h > 0 && place({ h })} />
              {!isUpright(one.kind) && <Measure label="°" value={(one.angle * 180) / Math.PI} onChange={(a) => place({ angle: arrange.wrap((a * Math.PI) / 180) })} />}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-0.5">
            {SIDES.map(([side, name]) => (
              <IconButton key={side} label={tx(name)} onClick={() => act(arrange.align(doc, ids, side))}><ToolIcon name={side} /></IconButton>
            ))}
            <IconButton label={tx('Yatay eşit dağıt')} disabled={open.length < 3} onClick={() => act(arrange.distribute(doc, ids, true))}><ToolIcon name="across" /></IconButton>
            <IconButton label={tx('Dikey eşit dağıt')} disabled={open.length < 3} onClick={() => act(arrange.distribute(doc, ids, false))}><ToolIcon name="down" /></IconButton>
            <IconButton label={tx('Öne getir')} hint="]" onClick={() => act(arrange.reorder(doc, ids, 'forward'))}><ToolIcon name="front" /></IconButton>
            <IconButton label={tx('Arkaya gönder')} hint="[" onClick={() => act(arrange.reorder(doc, ids, 'backward'))}><ToolIcon name="back" /></IconButton>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Button className="!min-h-7 !px-2 !text-xs" title="Ctrl+D" onClick={() => { const next = arrange.duplicate(doc, ids, 16); act(next.doc); choose(next.ids); }}>{tx('Çoğalt')}</Button>
            <Button className="!min-h-7 !px-2 !text-xs" title="Delete" onClick={() => { act(arrange.remove(doc, ids)); choose([]); }}>{tx('Sil')}</Button>
            {open.length > 1 && !open.every((s) => s.group && s.group === open[0]!.group) && <Button className="!min-h-7 !px-2 !text-xs" title="Ctrl+G" onClick={() => act(arrange.group(doc, ids))}>{tx('Grupla')}</Button>}
            {open.some((s) => s.group) && <Button className="!min-h-7 !px-2 !text-xs" title="Ctrl+Shift+G" onClick={() => act(arrange.ungroup(doc, ids))}>{tx('Grubu çöz')}</Button>}
          </div>
        </Section>
      )}
    </>
  );
}

/** The parts of the drawing, the topmost first. */
export function Layers({ doc, chosen, commit, choose }: { doc: Doc; chosen: string[]; commit: (doc: Doc) => void; choose: (ids: string[]) => void }) {
  if (!doc.shapes.length) return null;
  return (
    <Section title={tx('Katmanlar')}>
      <ul className="-mx-1 max-h-64 overflow-y-auto">
        {[...doc.shapes].reverse().slice(0, 300).map((s) => (
          <li key={s.id} className={`flex items-center rounded-md ${chosen.includes(s.id) ? 'bg-accent/15' : ''}`}>
            <button
              type="button"
              aria-pressed={chosen.includes(s.id)}
              onClick={(e) => choose(e.shiftKey || e.ctrlKey ? (chosen.includes(s.id) ? chosen.filter((id) => id !== s.id) : [...chosen, s.id]) : arrange.wholeGroups(doc, [s.id]))}
              className={`flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-xs ${s.hidden ? 'text-ink-faint' : ''}`}
            >
              <span className="text-ink-dim"><ToolIcon name={s.kind} /></span>
              <span className="truncate">{nameOf(s)}</span>
            </button>
            <IconButton label={s.locked ? tx('Kilidi aç: {0}', nameOf(s)) : tx('Kilitle: {0}', nameOf(s))} pressed={!!s.locked} onClick={() => commit(arrange.patch(doc, [s.id], { locked: !s.locked }))}><LockIcon width={14} height={14} /></IconButton>
            {/* A redaction that can be hidden could be forgotten hidden. */}
            <IconButton label={s.hidden ? tx('Göster: {0}', nameOf(s)) : tx('Gizle: {0}', nameOf(s))} disabled={s.kind === 'redact'} onClick={() => commit(arrange.patch(doc, [s.id], { hidden: !s.hidden }))}>{s.hidden ? <EyeOffIcon width={14} height={14} /> : <EyeIcon width={14} height={14} />}</IconButton>
          </li>
        ))}
      </ul>
    </Section>
  );
}
