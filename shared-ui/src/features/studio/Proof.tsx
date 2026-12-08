// Save an open page as a signed, timestamped proof, and check such a file.

import { useState, type DragEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { toBase64 } from '../../lib/files';
import { useUI } from '../../store';
import { inputClass } from '../../components/ui';
import { readableTabs } from '../agent/hands';

/** The page has to be on screen for its picture: time for it to be drawn. */
export const SHOW_MS = 600;

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

async function seal(id: string) {
  useUI.getState().selectTab(id);
  await new Promise((resolve) => setTimeout(resolve, SHOW_MS));
  const path = await bridge.studioProof(id).catch(complain);
  if (path) say(tx('Kaydedildi: {0}', path));
}

type Checked = Awaited<ReturnType<typeof bridge.studioProofCheck>>;

export default function Proof() {
  const [pages] = useState(readableTabs);
  const [result, setResult] = useState<Checked | 'broken' | null>(null);

  const check = async (file: File) => {
    setResult(null);
    try {
      setResult(await bridge.studioProofCheck(await toBase64(file)));
    } catch (e) {
      if (toCmdError(e).code === 'proof_broken') setResult('broken');
      else complain(e);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) void check(file);
  };

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="telemetry text-ink-dim">{tx('KANIT OLUŞTUR')}</h2>
        {pages.length ? (
          <select aria-label={tx('Kanıtlanacak sayfa')} value="" onChange={(e) => e.target.value && void seal(e.target.value)} className={inputClass}>
            <option value="">{tx('Kanıtlanacak sayfa')}</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs text-ink-dim">{tx('Önce kanıtlayacağınız sayfayı bir sekmede açın.')}</p>
        )}
        <p className="text-xs text-ink-dim">{tx('Sayfa, görüntüsü, adresi ve saati kasanızdaki anahtarla imzalanıp tek bir dosyaya yazılır.')}</p>
        <p className="text-xs text-ink-dim">{tx('Dosyada sayfada görünen her şey bulunur; paylaşmadan önce içine bakın.')}</p>
        <p className="text-xs text-warn">{tx('Saat bu bilgisayarın saatidir; noter veya zaman damgası kurumu yerine geçmez.')}</p>
      </section>

      <section className="space-y-2">
        <h2 className="telemetry text-ink-dim">{tx('KANIT DENETLE')}</h2>
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={drop}
          className="block cursor-pointer rounded-md border border-dashed border-line-strong p-3 text-center text-[13px] text-ink-dim hover:bg-white/5"
        >
          {tx('Kanıt dosyasını seçin veya sürükleyin')}
          <input
            type="file"
            aria-label={tx('Kanıt dosyası')}
            accept=".zip"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void check(file);
            }}
          />
        </label>
        {result === 'broken' && (
          <p role="alert" data-testid="proof-result" className="text-[13px] text-panic">
            {tx('Geçersiz: dosya değiştirilmiş veya bir KUZGUN kanıtı değil.')}
          </p>
        )}
        {result && result !== 'broken' && (
          <div role="status" data-testid="proof-result" className="space-y-1 text-[13px]">
            <p className="text-accent">{tx('Geçerli: mühürlendiğinden beri değişmemiş.')}</p>
            <p className="break-all">{result.title}</p>
            <p className="font-mono text-xs break-all">{result.url}</p>
            <p className="text-xs text-ink-dim">{new Date(result.taken_ms).toLocaleString()}</p>
            <p className="text-xs text-ink-dim">{result.ours ? tx('Bu kasanın anahtarıyla imzalanmış.') : tx('Başka bir anahtarla imzalanmış: {0}', result.fingerprint)}</p>
          </div>
        )}
      </section>
    </div>
  );
}
