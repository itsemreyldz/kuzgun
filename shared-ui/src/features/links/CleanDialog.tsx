// What is taken off a link before it is copied: known tracking parameters, each of which can stay.
import { useEffect, useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';

const close = () => useUI.setState({ tool: null });

export function CleanDialog({ url }: { url: string }) {
  const [found, setFound] = useState<string[]>([]);
  const [keep, setKeep] = useState<string[]>([]);
  const [clean, setClean] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void bridge.cleanLink(url, keep).then(
      ([address, , gone]) => {
        if (!alive) return;
        setClean(address);
        if (!keep.length) setFound(gone);
      },
      (e: unknown) => alive && (useUI.getState().showToast(errorText(toCmdError(e).code, toCmdError(e).message)), close()),
    );
    return () => {
      alive = false;
    };
  }, [url, keep]);

  const copy = async (address: string, said: string) => {
    await useUI.getState().copyText(address, said);
    close();
  };
  return (
    <Modal title={tx('Temiz bağlantı')} description={tx('Yalnız bilinen takip alanları çıkarılır; kalan adres olduğu gibi kopyalanır.')} onClose={close} className="max-w-md">
      <fieldset className="mt-4">
        <legend className="text-[13px] font-medium">{tx('Çıkarılacaklar')}</legend>
        {found.map((name) => (
          <label key={name} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
            <input type="checkbox" className="h-4 w-4 accent-[var(--kz-accent)]" checked={!keep.includes(name)} onChange={() => setKeep(keep.includes(name) ? keep.filter((k) => k !== name) : [...keep, name])} />
            <span className="min-w-0 break-all font-mono text-xs">{name}</span>
          </label>
        ))}
      </fieldset>
      <p className="mt-3 text-xs text-ink-dim">{tx('Kopyalanacak adres')}</p>
      <p data-testid="clean-address" className="max-h-24 overflow-y-auto break-all font-mono text-[12px]">
        {clean}
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="quiet" onClick={() => void copy(url, tx('Bağlantı olduğu gibi kopyalandı.'))}>
          {tx('Olduğu gibi kopyala')}
        </Button>
        <Button variant="primary" data-autofocus disabled={clean === null} onClick={() => clean !== null && void copy(clean, tx('Temiz bağlantı kopyalandı.'))}>
          {tx('Temiz bağlantıyı kopyala')}
        </Button>
      </div>
    </Modal>
  );
}
