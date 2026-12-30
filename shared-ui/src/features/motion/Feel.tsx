import { useState } from 'react';
import { Button, Switch } from '../../components/ui';
import { tx } from '../../lib/lang';
import { profileOf } from '../../lib/moves';
import { calm } from '../../lib/theme';
import type { Moves, Theme } from '../../lib/types';
import { Range } from '../appearance/choices';

/** A tab that takes its place, a panel that comes in and the light on a row one came back to: once for each press. */
function Example() {
  const [plays, setPlays] = useState(0);
  const [still, setStill] = useState(false);
  const moving = plays > 0;
  return (
    <div className="flex items-center gap-4 py-3">
      <div aria-hidden="true" data-testid="motion-example" className="relative h-24 w-56 shrink-0 overflow-hidden rounded-lg border border-line-strong bg-obsidian">
        <div key={plays} className="flex h-full flex-col">
          <div className="flex gap-1 border-b border-line p-1.5">
            <span className="h-4 w-12 rounded bg-wash/10" />
            <span className={`h-4 w-12 rounded bg-accent/40 ${moving ? 'kz-tab' : ''}`} />
          </div>
          <div className="flex flex-1 flex-col justify-center gap-1.5 px-2">
            <span className="h-3 w-24 rounded bg-wash/8" />
            <span className={`h-3 w-24 rounded bg-wash/8 ${moving ? 'kz-trace' : ''}`} />
          </div>
          <span className={`absolute inset-y-0 right-0 w-20 border-l border-line-strong bg-raised ${moving ? 'kz-slide' : ''}`} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <Button
          onClick={() => {
            setStill(calm());
            setPlays(plays + 1);
          }}
        >
          {tx('Örneği oynat')}
        </Button>
        {still && (
          <p role="status" className="mt-2 text-xs text-ink-dim">
            {tx('Hareket kapalı ya da Windows az hareket istiyor: her şey yerinde belirir.')}
          </p>
        )}
      </div>
    </div>
  );
}

/** How the interface moves, beyond the choice of a profile. */
export function Feel({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  const { moves } = theme;
  const put = (next: Partial<Moves>) => onChange({ ...theme, moves: { ...moves, ...next } });
  const own = profileOf(theme) === 'custom';
  return (
    <section aria-label={tx('Hareket ve görünüm')} className="py-3">
      <h3 className="text-[13px] font-medium">{tx('Hareket ve görünüm')}</h3>
      <Example />
      {own && (
        <>
          <Range label={tx('Geçiş hızı')} value={moves.speed} min={50} max={200} step={10} unit="%" onChange={(speed) => put({ speed })} />
          <Range label={tx('Hareket mesafesi')} value={moves.distance} min={0} max={200} step={10} unit="%" onChange={(distance) => put({ distance })} />
          <Range label={tx('Bırakılan sekmenin esnemesi')} value={moves.spring} min={0} max={100} step={10} unit="%" onChange={(spring) => put({ spring })} />
          <Range label={tx('İmleç ışığı')} value={moves.light} min={0} max={100} step={10} unit="%" onChange={(light) => put({ light })} />
        </>
      )}
      <Switch label={tx('Sekmeler yerine kayar')} checked={moves.tabs} onChange={(tabs) => put({ tabs })} />
      <Switch label={tx('Paneller ve menüler geçişle açılır')} checked={moves.panels} onChange={(panels) => put({ panels })} />
      <Switch label={tx('Döndüğünüz satır kısaca ışır')} checked={moves.trace} onChange={(trace) => put({ trace })} />
      <Range label={tx('Pencere arkasının karartması')} value={moves.veil} min={50} max={150} step={10} unit="%" onChange={(veil) => put({ veil })} />
    </section>
  );
}
