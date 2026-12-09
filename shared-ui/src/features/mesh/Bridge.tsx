// The live bridge to the user's other device: pairing, then what goes across.

import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { problem } from '../../components/syncProblem';
import { pairingLinkIn } from '../../lib/qrScan';
import { QrImage } from '../../components/QrImage';
import { Button, Field, inputClass, Switch } from '../../components/ui';
import type { Board, SyncOffer } from '../../lib/types';
import { useUI } from '../../store';
import { useMesh, watchMesh } from './state';
import DropPanel from './DropPanel';

type Offer = Omit<SyncOffer, 'name'>;

// The QR decoder is loaded only when the camera is asked for.
const ScanQr = lazy(() => import('../../components/ScanQr'));

function Connected() {
  const { clip, tasks, shared } = useMesh();
  const [boards, setBoards] = useState<Board[]>([]);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => void bridge.boardsList().then(setBoards, () => {}), []);

  const act = (job: () => Promise<unknown>) => {
    setError('');
    return job().catch((e) => setError(problem(e)));
  };
  const option = (next: { clip: boolean; tasks: boolean }) => void act(async () => useMesh.setState(await bridge.meshOptions(next.clip, next.tasks)));

  const summarize = async () => {
    setBusy(true);
    setAnswer('');
    await act(async () => setAnswer(await bridge.meshSummarize(text)));
    setBusy(false);
  };

  return (
    <div className="space-y-2.5 rounded-md border border-line p-3">
      <p role="status" className="text-[13px] text-accent">
        {tx('Diğer cihaz bağlı.')}
      </p>
      <DropPanel />
      <Switch label={tx('Panoyu eşle')} description={tx('Kopyaladığınız karşıya gider; gelen panonuza yazılır. Gizli işaretli kopyalar gitmez.')} checked={clip} onChange={(v) => option({ clip: v, tasks })} />
      <Switch label={tx('Gelen özet işlerini yap')} description={tx('Diğer cihazın metni bu bilgisayardaki modelle özetlenir.')} checked={tasks} onChange={(v) => option({ clip, tasks: v })} />
      {boards.length > 0 && (
        <select aria-label={tx('Ortak tuval panosu')} value="" onChange={(e) => e.target.value && void act(async () => useMesh.setState(await bridge.meshShare(e.target.value)))} className={inputClass}>
          <option value="">{tx('Bir tuval panosunu paylaş')}</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {shared.includes(b.id) ? tx('{0} (paylaşılıyor)', b.name) : b.name}
            </option>
          ))}
        </select>
      )}
      <textarea aria-label={tx('Karşı cihazda özetlenecek metin')} placeholder={tx('Karşı cihazda özetlenecek metin')} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} h-20 py-2`} />
      <Button disabled={busy || !text.trim()} onClick={() => void summarize()}>
        {busy ? tx('Özet bekleniyor…') : tx('Karşı cihazda özetlet')}
      </Button>
      {answer && (
        <pre data-testid="mesh-answer" className="max-h-48 overflow-auto rounded-md border border-line p-2 text-xs whitespace-pre-wrap">
          {answer}
        </pre>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      )}
      <Button variant="quiet" onClick={() => void act(async () => useMesh.setState(await bridge.meshStop()))}>
        {tx('Köprüyü kapat')}
      </Button>
    </div>
  );
}

export default function Bridge() {
  const state = useMesh((s) => s.state);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    watchMesh();
    void bridge.meshStatus().then((s) => useMesh.setState(s));
    // A code that nobody used does not outlive the panel; a session does.
    return () => {
      if (useMesh.getState().state === 'waiting') void bridge.meshStop().then((s) => useMesh.setState(s));
    };
  }, []);

  const host = async () => {
    setError('');
    try {
      setOffer(await bridge.meshHost());
      useMesh.setState({ state: 'waiting' });
    } catch (e) {
      setError(problem(e));
    }
  };
  const joinWith = async (to: string, typedCode: string) => {
    setError('');
    try {
      useMesh.setState(await bridge.meshJoin(to, typedCode));
      setTarget('');
      setCode('');
    } catch (e) {
      setError(problem(e));
    }
  };
  const join = (event: FormEvent) => {
    event.preventDefault();
    return joinWith(target.trim(), code.trim());
  };
  /** What the camera read: only a bridge link is acted on. */
  const scanned = (text: string) => {
    setScanning(false);
    const link = pairingLinkIn(text, 'kuzgun-mesh://');
    if (link) void joinWith(link, '');
    else setError(tx('Bu QR kodu bir köprü kodu değil.'));
  };

  return (
    <section className="space-y-2.5" data-testid="bridge">
      <h3 className="telemetry text-ink-faint">{tx('CANLI KÖPRÜ • AÇIK KALAN BAĞLANTI')}</h3>
      {state === 'connected' ? (
        <Connected />
      ) : state === 'waiting' && offer ? (
        <div className="space-y-2 rounded-md border border-line p-3">
          <div className="flex justify-center">
            <QrImage qr={offer.qr} label={tx('Köprü QR kodu')} size={160} />
          </div>
          <p className="select-all break-all font-mono text-[13px]" data-testid="mesh-link">
            {offer.link}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => void bridge.meshStop().then((s) => useMesh.setState(s))}>
              {tx('İptal')}
            </Button>
            <Button onClick={() => void useUI.getState().copyText(offer.link, tx('Panoya kopyalandı.'))}>{tx('Bağlantıyı kopyala')}</Button>
          </div>
        </div>
      ) : (
        <>
          <Button className="w-full" onClick={() => void host()}>
            {tx('Köprü kodu oluştur')}
          </Button>
          {scanning ? (
            <Suspense fallback={null}>
              <ScanQr onText={scanned} onClose={() => setScanning(false)} />
            </Suspense>
          ) : (
            <Button className="w-full" onClick={() => setScanning(true)}>
              {tx('Köprü QR kodunu okut')}
            </Button>
          )}
          <form className="space-y-2" onSubmit={(e) => void join(e)}>
            <Field label={tx('Köprü bağlantısı veya adres')} value={target} onChange={(e) => setTarget(e.target.value)} />
            {target.trim() && !target.includes('#') && <Field label={tx('Köprü kodu')} value={code} onChange={(e) => setCode(e.target.value)} />}
            <Button type="submit" className="w-full" disabled={!target.trim()}>
              {tx('Köprüye bağlan')}
            </Button>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      )}
    </section>
  );
}
