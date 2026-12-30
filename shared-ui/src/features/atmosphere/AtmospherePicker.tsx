import { useId } from 'react';
import { Button, Switch } from '../../components/ui';
import { ATMOSPHERES, CALM_DIALS, NO_ATMOSPHERE, SNOWS, type AtmosphereDial } from '../../lib/atmosphere';
import { mark, tx } from '../../lib/lang';
import type { AtmosphereChoice } from '../../lib/types';
import { useUI } from '../../store';
import { Range } from '../appearance/choices';
import { useScene } from './scene';

const RANGES: { key: 'density' | 'speed' | 'wind' | 'pile' | 'melt' | 'grain'; name: string; min: number }[] = [
  { key: 'density', name: mark('Yoğunluk'), min: 0 },
  { key: 'speed', name: mark('Hız'), min: 0 },
  { key: 'wind', name: mark('Rüzgâr'), min: -100 },
  { key: 'pile', name: mark('Birikim'), min: 0 },
  { key: 'melt', name: mark('Erime'), min: 0 },
  { key: 'grain', name: mark('Tane boyu'), min: 0 },
];
const QUALITY: { id: AtmosphereChoice['quality']; name: string }[] = [
  { id: 'auto', name: mark('Otomatik') },
  { id: 'low', name: mark('Düşük') },
  { id: 'balanced', name: mark('Dengeli') },
  { id: 'high', name: mark('Yüksek') },
];
/** What a click on the empty page does in each scene, once it is allowed to. */
const PLAY: Partial<Record<AtmosphereChoice['id'], { name: string; hint: string }>> = {
  snow: { name: mark('Kar topu'), hint: mark('Boş alanda basılı tutun, savurup bırakın') },
  rain: { name: mark('Buğulu cam'), hint: mark('İmleçle çizilen iz yavaşça kapanır') },
  autumn: { name: mark('Yaprak girdabı'), hint: mark('Boş alana tıklayınca yapraklar döner') },
  sakura: { name: mark('Yükselen esinti'), hint: mark('Boş alana tıklayınca yapraklar havalanır') },
  ocean: { name: mark('Buluşan halkalar'), hint: mark('Suya tıklayınca iki halka birbirine karışır') },
  cove: { name: mark('Buluşan halkalar'), hint: mark('Suya tıklayınca iki halka birbirine karışır') },
  stars: { name: mark('Takımyıldız'), hint: mark('Tıkladığınız yıldızlar kısa süre birleşir') },
};

/** Which environment lies behind a new tab, with the dials that mean something for it. */
export function AtmospherePicker({ value, onChange, onPlay }: { value: AtmosphereChoice; onChange: (value: AtmosphereChoice) => void; /** Only where the page itself is in front. */ onPlay?: () => void }) {
  const group = useId();
  const chosen = ATMOSPHERES.find((a) => a.id === value.id);
  const has = (dial: AtmosphereDial) => !!chosen?.dials.includes(dial);
  const play = value.id && PLAY[value.id];
  const is = (dials: object) => Object.entries(dials).every(([key, v]) => value[key as keyof AtmosphereChoice] === v);
  const chip = 'kz-chip cursor-pointer rounded-lg px-2.5 py-1.5 text-xs';
  return (
    <div>
      <div role="radiogroup" aria-label={tx('Ortam')} className="flex flex-wrap gap-1.5">
        {[{ id: '' as const, name: tx('Kapalı') }, ...ATMOSPHERES.map((a) => ({ id: a.id, name: tx(a.name) }))].map((a) => (
          <label key={a.id} className={chip}>
            <input type="radio" name={group} className="sr-only" checked={value.id === a.id} onChange={() => onChange({ ...value, id: a.id })} />
            {a.name}
          </label>
        ))}
      </div>
      {chosen && (
        <div className="mt-1">
          {value.id === 'snow' && (
            <div role="radiogroup" aria-label={tx('Kar türü')} className="mt-2 flex flex-wrap gap-1.5">
              {SNOWS.map((s) => (
                <label key={s.id} className={chip}>
                  <input type="radio" name={`${group}-snow`} className="sr-only" checked={is(s.dials)} onChange={() => onChange({ ...value, ...s.dials })} />
                  {tx(s.name)}
                </label>
              ))}
            </div>
          )}
          {play && has('play') && <Switch label={tx(play.name)} description={tx(play.hint)} checked={value.play} onChange={(on) => onChange({ ...value, play: on })} />}
          <div className="flex flex-wrap justify-end">
            {value.id === 'snow' && onPlay && <Button onClick={onPlay}>{tx('Karla oyna')}</Button>}
            {value.id === 'snow' && (
              <>
                <Button variant="quiet" onClick={() => useScene.getState().shake()}>
                  {tx('Kar küresi')}
                </Button>
                <Button variant="quiet" onClick={() => useScene.getState().sweep()}>
                  {tx('Karı temizle')}
                </Button>
              </>
            )}
            {has('density') && (
              <Button variant="quiet" onClick={() => onChange({ ...value, ...CALM_DIALS })}>
                {tx('Sakin görünüm')}
              </Button>
            )}
          </div>
          <details className="kz-details mt-1 text-[13px]">
            <summary className="cursor-pointer py-1.5 text-ink-dim">{tx('Gelişmiş')}</summary>
            {RANGES.filter((r) => has(r.key)).map(({ key, name, min }) => (
              <Range key={key} label={tx(name)} value={value[key]} min={min} max={100} unit="%" onChange={(v) => onChange({ ...value, [key]: v })} />
            ))}
            {has('touch') && <Switch label={tx('İmleçle etkileşim')} checked={value.touch} onChange={(touch) => onChange({ ...value, touch })} />}
            {value.id !== 'daylight' && (
              <div className="kz-setting flex min-h-[44px] flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium">{tx('Görüntü kalitesi')}</span>
                <span role="radiogroup" aria-label={tx('Görüntü kalitesi')} className="flex flex-wrap gap-1.5">
                  {QUALITY.map((q) => (
                    <label key={q.id} className={chip}>
                      <input type="radio" name={`${group}-quality`} className="sr-only" checked={value.quality === q.id} onChange={() => onChange({ ...value, quality: q.id })} />
                      {tx(q.name)}
                    </label>
                  ))}
                </span>
              </div>
            )}
            <div className="flex justify-end">
              <Button variant="quiet" onClick={() => onChange({ ...NO_ATMOSPHERE, id: value.id })}>
                {tx('Sıfırla')}
              </Button>
            </div>
          </details>
          <p className="text-xs text-pretty text-ink-dim">{tx('Yalnız öndeki yeni sekmede çalışır. Pilde ve azaltılmış harekette durağan resim olur.')}</p>
        </div>
      )}
    </div>
  );
}

/** The same, kept as soon as it is chosen. */
export function AtmosphereSetting({ onPlay }: { onPlay?: () => void }) {
  const theme = useUI((s) => s.vault?.data.theme);
  if (!theme) return null;
  return <AtmospherePicker value={theme.atmosphere} onChange={(atmosphere) => void useUI.getState().saveTheme({ ...theme, atmosphere })} onPlay={onPlay} />;
}
