import { useId } from 'react';
import { tx } from '../../lib/lang';
import { layoutOf, LAYOUTS, type Layout } from '../../lib/layouts';
import { useUI } from '../../store';
import { Swatch } from './choices';
import { PlainLykia } from './PlainLykia';

/** The window of a layout, drawn from its own switches. */
function Plan({ bars, density }: Layout) {
  const gap = density === 'roomy' ? 'gap-1.5 p-2.5' : density === 'compact' ? 'gap-0.5 p-1.5' : 'gap-1 p-2';
  const line = (key: string, width: string, strong = false) => <span key={key} className={`h-1.5 rounded-full ${strong ? 'bg-accent' : 'bg-wash/20'}`} style={{ width }} />;
  return (
    <span className={`absolute inset-0 flex flex-col ${gap}`}>
      <span className="flex items-center gap-1">
        {!bars.vertical_tabs && [line('a', '16%', true), line('b', '16%')]}
        {bars.compact_bar && line('c', '46%')}
      </span>
      {!bars.compact_bar && <span className="flex justify-center">{line('d', '56%')}</span>}
      {bars.bookmarks_bar && <span className="flex gap-1">{['e', 'f', 'g'].map((k) => line(k, '12%'))}</span>}
      <span className="flex min-h-0 flex-1 gap-1">
        {bars.vertical_tabs && (
          <span className="flex w-1/4 flex-col gap-1">
            {line('h', '90%', true)}
            {line('i', '80%')}
            {line('j', '80%')}
          </span>
        )}
        <span className="flex-1 rounded bg-wash/8" />
      </span>
      {bars.show_status_bar && <span className="h-0.5 w-full rounded-full bg-wash/15" />}
    </span>
  );
}

export function LayoutPicker() {
  const group = useId();
  const data = useUI((s) => s.vault?.data);
  if (!data) return null;
  const { settings, theme } = data;
  const current = layoutOf(settings, theme);
  const pick = (l: Layout) => {
    const s = useUI.getState();
    void s.saveSettings({ ...settings, ...l.bars }).then((ok) => ok && theme.density !== l.density && s.saveTheme({ ...theme, density: l.density }));
  };
  const chosen = LAYOUTS.find((l) => l.id === current);
  return (
    <fieldset className="py-3">
      <legend className="float-left mb-2 w-full text-[13px] font-medium">{tx('Hazır düzen')}</legend>
      <div className="clear-both grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-3">
        {LAYOUTS.map((l) => (
          <Swatch key={l.id} group={group} name={tx(l.name)} checked={l.id === current} onPick={() => pick(l)}>
            <Plan {...l} />
          </Swatch>
        ))}
      </div>
      <div className="mt-2 flex min-h-9 items-center justify-between gap-3">
        <p aria-live="polite" className="text-xs text-ink-dim">
          {chosen ? tx(chosen.hint) : tx('Özel düzen: aşağıdaki seçimler size ait.')}
        </p>
        <PlainLykia />
      </div>
    </fieldset>
  );
}
