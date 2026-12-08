// The citation generator: read the page, correct what it says, copy or keep.

import { useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button, Field, inputClass } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { format, STYLES, type Style } from './citeFormat';
import { keep, useAddons, useWebTab } from './state';
import type { Source } from './types';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const copy = (text: string) => void useUI.getState().copyText(text, tx('Panoya kopyalandı.'));

export default function Cite() {
  const tab = useWebTab();
  const sources = useAddons((s) => s.data?.sources) ?? [];
  const [source, setSource] = useState<Source | null>(null);
  const [style, setStyle] = useState<Style>('APA');

  const read = () =>
    tab &&
    void bridge.addonRead(tab.id, 'cite').then((found) => setSource({ volume: '', issue: '', pages: '', journal: '', publisher: '', doi: '', ...(found as Partial<Source>), accessed: today() } as Source), complain);
  const set = (patch: Partial<Source>) => setSource((s) => s && { ...s, ...patch });

  return (
    <div className="space-y-3">
      <Button className="w-full" variant="primary" disabled={!tab} onClick={read}>
        {tx('Bu sayfadan kaynak çıkar')}
      </Button>
      <select aria-label={tx('Atıf biçimi')} value={style} onChange={(e) => setStyle(e.target.value as Style)} className={inputClass}>
        {STYLES.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      {source && (
        <div className="space-y-2">
          <Field label={tx('Başlık')} value={source.title} onChange={(e) => set({ title: e.target.value })} />
          <Field label={tx('Yazarlar (noktalı virgülle)')} value={source.authors.join('; ')} onChange={(e) => set({ authors: e.target.value.split(';').map((a) => a.trimStart()) })} />
          <Field label={tx('Yayın tarihi (YYYY-AA-GG)')} value={source.published} onChange={(e) => set({ published: e.target.value })} />
          <pre data-testid="citation" className="max-h-48 overflow-auto rounded-md border border-line p-2 text-xs whitespace-pre-wrap select-all">
            {format({ ...source, authors: source.authors.filter((a) => a.trim()) }, style)}
          </pre>
          <div className="flex gap-2">
            <Button onClick={() => copy(format(source, style))}>{tx('Kopyala')}</Button>
            <Button onClick={() => void bridge.addonSourceSave(source).then(keep, complain)}>{tx('Kaynakçaya ekle')}</Button>
          </div>
        </div>
      )}
      {sources.length > 0 && (
        <section className="space-y-2 border-t border-line pt-3">
          <h3 className="telemetry text-ink-faint">{tx('KAYNAKÇA • {0}', sources.length)}</h3>
          <ul aria-label={tx('Kaynakça')} className="space-y-1.5">
            {sources.map((s) => (
              <li key={s.url} className="flex items-start gap-2 text-xs">
                <span className="min-w-0 flex-1 break-words">{format(s, style)}</span>
                <Button variant="quiet" aria-label={tx('Sil: {0}', s.title)} onClick={() => void bridge.addonSourceRemove(s.url).then(keep, complain)}>
                  {tx('Sil')}
                </Button>
              </li>
            ))}
          </ul>
          <Button onClick={() => copy(sources.map((s) => format(s, style)).sort((a, b) => a.localeCompare(b)).join('\n\n'))}>{tx('Kaynakçayı kopyala')}</Button>
        </section>
      )}
    </div>
  );
}
