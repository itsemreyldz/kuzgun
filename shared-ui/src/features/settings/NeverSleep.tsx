// Sites whose tabs stay awake.
import { useState, type FormEvent } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton, inputClass } from '../../components/ui';
import { tx } from '../../lib/lang';
import { hostFrom } from '../../lib/siteRules';
import { useUI } from '../../store';

export function NeverSleep() {
  const hosts = useUI((s) => s.vault?.data.settings.never_sleep);
  const [site, setSite] = useState('');
  const [error, setError] = useState('');
  if (!hosts) return null;

  const add = (e: FormEvent) => {
    e.preventDefault();
    const host = hostFrom(site);
    if (!host) return setError(tx('Bir site adresi yazın, örneğin banka.com.tr'));
    setError('');
    setSite('');
    if (!hosts.includes(host)) useUI.getState().toggleNeverSleep(host);
  };

  return (
    <div className="py-2">
      <p className="text-[13px] font-medium">{tx('Hiç uyutulmayan siteler')}</p>
      <p className="mt-0.5 text-xs leading-relaxed text-ink-dim">
        {tx('Ses çalan, görüşmede olan, indirme yapan ve gönderilmemiş yazı tutan sayfalar zaten uyutulmaz.')}
      </p>
      <ul className="mt-2">
        {hosts.map((h) => (
          <li key={h} className="flex min-h-9 items-center gap-2 border-t border-line text-[13px] first:border-t-0">
            <span className="min-w-0 flex-1 truncate">{h}</span>
            <IconButton label={tx('Listeden çıkar: {0}', h)} onClick={() => useUI.getState().toggleNeverSleep(h)}>
              <CloseIcon width={14} height={14} />
            </IconButton>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 flex gap-2">
        <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="ornek.com" aria-label={tx('Uyutulmayacak site')} aria-invalid={!!error} className={`${inputClass} min-w-0 flex-1`} />
        <Button type="submit">{tx('Ekle')}</Button>
      </form>
      {error && <p role="alert" className="mt-1 text-xs text-danger-ink">{error}</p>}
    </div>
  );
}
