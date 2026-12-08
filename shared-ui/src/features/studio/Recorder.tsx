// Record the screen or one window, and read the writing in a part of the screen.

import { useState, type PointerEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { useUI } from '../../store';
import { Button, inputClass, Switch } from '../../components/ui';
import { drawn, type Box, type Point } from './marks';
import { cut, grabScreen, startRecording, stopRecording, useRecording } from './capture';

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  // The user closing Windows' own window is not an error.
  if (e instanceof Error && e.name === 'NotAllowedError') return;
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

function Picker({ png, onPick }: { png: string; onPick: (box: Box | null) => void }) {
  const [from, setFrom] = useState<Point | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const at = (e: PointerEvent<HTMLDivElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1)];
  };
  const select = (to: Point) => from && (drawn('highlight', 0, from, [to]) as Box | null);
  return (
    <div
      data-testid="screen-picture"
      className="relative cursor-crosshair touch-none border border-line select-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setFrom(at(e));
      }}
      onPointerMove={(e) => from && setBox(select(at(e)))}
      onPointerUp={(e) => {
        const made = select(at(e));
        setBox(made);
        onPick(made);
        setFrom(null);
      }}
    >
      <img src={`data:image/png;base64,${png}`} alt={tx('Ekran görüntüsü')} className="block w-full" draggable={false} />
      {box && <div className="absolute border-2 border-accent bg-accent/10" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
    </div>
  );
}

export default function Recorder() {
  const since = useRecording((s) => s.since);
  const [sound, setSound] = useState(false);
  const [picture, setPicture] = useState('');
  const [region, setRegion] = useState<Box | null>(null);
  const [question, setQuestion] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const whole = { x: 0, y: 0, w: 1, h: 1 };
  const part = () => (region ? { x: region.x, y: region.y, w: region.w, h: region.h } : whole);
  const work = async (job: () => Promise<string>) => {
    setBusy(true);
    try {
      setText(await job());
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };

  const take = () =>
    grabScreen().then((shot) => {
      setPicture(shot.png);
      setRegion(null);
      setText('');
    }, complain);

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="telemetry text-ink-dim">{tx('EKRAN KAYDI')}</h2>
        <Switch label={tx('Sesi de kaydet')} checked={sound} onChange={setSound} disabled={since !== null} />
        {since === null ? (
          <Button variant="primary" onClick={() => void startRecording(sound).catch(complain)}>
            {tx('Kaydı başlat')}
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => stopRecording()}>
              {tx('Durdur ve kaydet')}
            </Button>
            <Button onClick={() => stopRecording(false)}>{tx('Vazgeç')}</Button>
          </div>
        )}
        <p className="text-xs text-ink-dim">{tx('Neyin kaydedileceğini Windows sorar. Başka sekmeye geçince kayıt sürer.')}</p>
      </section>

      <section className="space-y-2">
        <h2 className="telemetry text-ink-dim">{tx('EKRANDAN OKU')}</h2>
        <Button onClick={() => void take()}>{tx('Ekran görüntüsü al')}</Button>
        {picture && (
          <>
            <p className="text-xs text-ink-dim">{tx('Okunacak yeri sürükleyerek seçin; seçmezseniz tümü okunur.')}</p>
            <Picker png={picture} onPick={setRegion} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => void work(() => bridge.studioReadPicture(picture, part()))}>
                {tx('Yazıyı oku')}
              </Button>
              <input aria-label={tx('Görüntü hakkında soru')} placeholder={tx('Görüntü hakkında soru')} value={question} onChange={(e) => setQuestion(e.target.value)} className={`${inputClass} flex-1`} />
              <Button disabled={busy || !question.trim()} onClick={() => void work(async () => bridge.aiLook(await cut(picture, part()), question.trim()))}>
                {tx('Yerel modele sor')}
              </Button>
            </div>
          </>
        )}
        {busy && (
          <p role="status" className="text-xs text-ink-dim">
            {tx('Okunuyor…')}
          </p>
        )}
        {text && (
          <div className="space-y-1">
            <pre data-testid="screen-text" className="max-h-60 overflow-auto rounded-md border border-line p-3 text-xs whitespace-pre-wrap">
              {text}
            </pre>
            <Button onClick={() => void useUI.getState().copyText(text, tx('Panoya kopyalandı.'))}>{tx('Kopyala')}</Button>
          </div>
        )}
      </section>
    </div>
  );
}
