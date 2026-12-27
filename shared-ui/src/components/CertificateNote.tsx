import { useState } from 'react';
import { bridge } from '../lib/bridge';
import { locale, tx } from '../lib/lang';
import type { Certificate } from '../lib/types';

const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });

/** Who gave the site its certificate and until when it holds; the engine is asked only when this is opened. */
export function CertificateNote({ id }: { id: string }) {
  const [told, setTold] = useState<Certificate | null | undefined>();
  const [asked, setAsked] = useState(false);
  const ask = () => {
    setAsked(true);
    void bridge.paneCertificate(id).then(setTold, () => setTold(null));
  };
  if (!asked)
    return (
      <button type="button" onClick={ask} className="min-h-6 cursor-pointer text-ink-dim underline underline-offset-2 hover:text-ink">
        {tx('Sertifikayı göster')}
      </button>
    );
  if (told === undefined) return <span className="text-ink-dim">{tx('Bakılıyor…')}</span>;
  if (told === null) return <span className="text-ink-dim">{tx('Sertifika bilgisi alınamadı.')}</span>;
  return (
    <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs text-ink-dim [&_dd]:text-ink [&_dd]:[overflow-wrap:anywhere]">
      <dt>{tx('Site')}</dt>
      <dd>{told.name}</dd>
      <dt>{tx('Veren kuruluş')}</dt>
      <dd>{told.issuer}</dd>
      <dt>{tx('Geçerlilik')}</dt>
      <dd>
        {day(told.from)} – {day(told.to)}
      </dd>
      <dt>{tx('Şifreleme')}</dt>
      <dd>{told.protocol}</dd>
    </dl>
  );
}
