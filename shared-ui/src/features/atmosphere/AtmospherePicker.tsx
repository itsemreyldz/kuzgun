import { useId } from 'react';
import { Button, Switch } from '../../components/ui';
import { ATMOSPHERES, NO_ATMOSPHERE, type AtmosphereDial } from '../../lib/atmosphere';
import { tx } from '../../lib/lang';
import type { AtmosphereChoice } from '../../lib/types';
import { useUI } from '../../store';
import { Range } from '../appearance/choices';
import { useScene } from './scene';

const RANGES: { key: 'density' | 'speed' | 'wind'; name: () => string; min: number }[] = [
  { key: 'density', name: () => tx('Yoğunluk'), min: 0 },
  { key: 'speed', name: () => tx('Hız'), min: 0 },
  { key: 'wind', name: () => tx('Rüzgâr'), min: -100 },
];

/** Which environment lies behind a new tab, with the dials that mean something for it. */
export function AtmospherePicker({ value, onChange }: { value: AtmosphereChoice; onChange: (value: AtmosphereChoice) => void }) {
  const group = useId();
  const chosen = ATMOSPHERES.find((a) => a.id === value.id);
  const has = (dial: AtmosphereDial) => !!chosen?.dials.includes(dial);
  return (
    <div>
      <div role="radiogroup" aria-label={tx('Ortam')} className="flex flex-wrap gap-1.5">
        {[{ id: '' as const, name: tx('Kapalı') }, ...ATMOSPHERES.map((a) => ({ id: a.id, name: tx(a.name) }))].map((a) => (
          <label key={a.id} className="kz-chip cursor-pointer rounded-lg px-2.5 py-1.5 text-xs">
            <input type="radio" name={group} className="sr-only" checked={value.id === a.id} onChange={() => onChange({ ...value, id: a.id })} />
            {a.name}
          </label>
        ))}
      </div>
      {chosen && (
        <div className="mt-1">
          {RANGES.filter((r) => has(r.key)).map(({ key, name, min }) => (
            <Range key={key} label={name()} value={value[key]} min={min} max={100} unit="%" onChange={(v) => onChange({ ...value, [key]: v })} />
          ))}
          {has('touch') && <Switch label={tx('İmleçle etkileşim')} checked={value.touch} onChange={(touch) => onChange({ ...value, touch })} />}
          {has('play') && <Switch label={tx('Kar topu')} description={tx('Boş alanda basılı tutun, savurup bırakın')} checked={value.play} onChange={(play) => onChange({ ...value, play })} />}
          <div className="flex justify-end">
            {value.id === 'snow' && (
              <Button variant="quiet" onClick={() => useScene.getState().sweep()}>
                {tx('Karı temizle')}
              </Button>
            )}
            <Button variant="quiet" onClick={() => onChange({ ...NO_ATMOSPHERE, id: value.id })}>
              {tx('Sıfırla')}
            </Button>
          </div>
          <p className="text-xs text-pretty text-ink-dim">{tx('Yalnız öndeki yeni sekmede çalışır. Pilde ve azaltılmış harekette durağan resim olur.')}</p>
        </div>
      )}
    </div>
  );
}

/** The same, kept as soon as it is chosen. */
export function AtmosphereSetting() {
  const theme = useUI((s) => s.vault?.data.theme);
  if (!theme) return null;
  return <AtmospherePicker value={theme.atmosphere} onChange={(atmosphere) => void useUI.getState().saveTheme({ ...theme, atmosphere })} />;
}
