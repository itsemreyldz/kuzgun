import { useState } from 'react';
import { bridge } from '../lib/bridge';
import { locale, tx } from '../lib/lang';
import type { Certificate } from '../lib/types';

const originOf = (url: string) => URL.parse(url)?.origin;
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });

/** Who gave the site its certificate and until when it holds; the engine is asked only when this is opened. */
export function CertificateNote({ id, url }: { id: string; url: string }) {
  const [told, setTold] = useState<Certificate | null | undefined>();
  const [asked, setAsked] = useState(false);
  const ask = () => {
    setAsked(true);
    // While a page is being left the engine still speaks of the old one: such an answer is not shown.
    const here = (c: Certificate | null) => (c && originOf(c.page) === originOf(url) ? c : null);
    setTold(undefined);
    void bridge.paneCertificate(id).then((c) => setTold(here(c)), () => setTold(null));
  };
  if (!asked || told === null)
    return (
      <>
      {told === null && <span className="mr-2 text-ink-dim">{tx('Sertifika bilgisi alınamadı.')}</span>}
      <button type="button" onClick={ask} className="min-h-6 cursor-pointer text-ink-dim underline underline-offset-2 hover:text-ink">
        {told === null ? tx('Yeniden dene') : tx('Sertifikayı göster')}
      </button>
      </>
    );
  if (told === undefined) return <span className="text-ink-dim">{tx('Bakılıyor…')}</span>;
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
