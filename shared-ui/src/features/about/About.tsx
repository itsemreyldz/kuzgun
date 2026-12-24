// What this copy of KUZGUN is: its name, the exact version and how it got on the computer.
import { Button } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useSide } from '../../lib/useSide';
import { NO_WALLPAPER } from '../../lib/wallpapers';
import { useUI } from '../../store';
import { Emblem } from '../brand/Brand';
import { Backdrop } from '../home/Backdrop';

/** Everything someone who helps would ask for, together, ready to be copied. */
function Technical() {
  const info = useUI((s) => s.info);
  if (!info) return null;
  const facts = [
    [tx('Teknik sürüm'), info.version],
    [tx('Kanal'), info.version.includes('-') ? tx('Ön sürüm') : tx('Kararlı')],
    [tx('Kurulum türü'), info.portable ? tx('Taşınabilir: bu klasörden çalışır') : tx('Bu bilgisayara kurulu')],
    [tx('Hedef'), info.target],
    [tx('Web motoru'), `WebView2 ${engine()}`],
  ];
  const copy = () => useUI.getState().copyText(facts.map(([name, value]) => `${name}: ${value}`).join('\n'), tx('Kopyalandı.'));
  return (
    <details className="kz-details mt-4 text-[13px]">
      <summary className="w-fit cursor-pointer rounded-md py-1.5 font-medium">{tx('Teknik ayrıntılar')}</summary>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-ink-dim">{name}</dt>
            <dd className="min-w-0 break-words select-text">{value}</dd>
          </div>
        ))}
      </dl>
      <Button className="mt-3" onClick={() => void copy()}>
        {tx('Kopyala')}
      </Button>
    </details>
  );
}

const engine = () => /Edg\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '';

/** Only that this is a trial version; which one it is stands in the technical details. */
export function Stage({ className = '' }: { className?: string }) {
  const version = useUI((s) => s.info?.version);
  if (!version?.includes('-')) return null;
  return (
    <p className={`rounded-md bg-warn/12 px-1.5 py-0.5 text-xs font-medium text-warn ${className}`}>
      {tx('Ön sürüm')}
    </p>
  );
}

export function About() {
  const info = useUI((s) => s.info);
  const mode = useUI((s) => s.vault?.data.theme.mode ?? 'system');
  const side = useSide(mode);
  const facts = [
    [tx('Verilerinizin yeri'), info?.data_dir ?? ''],
    [tx('Lisans'), 'AGPL-3.0'],
  ];
  return (
    <div className="py-4" data-testid="about">
      <div className="relative h-32 overflow-hidden rounded-xl" aria-hidden="true">
        <Backdrop side={side} choice={{ ...NO_WALLPAPER, id: 'lykia', y: 78 }} />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Emblem size={40} />
        <div>
          <h3 className="text-base font-semibold">KUZGUN Lykia</h3>
          <div className="mt-0.5 flex w-fit">
            <Stage />
          </div>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[13px]">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-ink-dim">{name}</dt>
            <dd className="min-w-0 break-words select-text">{value}</dd>
          </div>
        ))}
      </dl>
      <Technical />
    </div>
  );
}

/** Only Windows may change the default browser; this opens its page. A portable copy is not on Windows' list. */
export function DefaultBrowser() {
  const portable = useUI((s) => s.info?.portable);
  return (
    <div className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2.5 text-[13px] font-medium">
      <span className="min-w-0">
        {tx('Varsayılan tarayıcı')}
        <span className="block text-xs font-normal text-ink-dim">
          {portable ? tx('Taşınabilir kopya Windows’un tarayıcı listesinde yer almaz.') : tx('Seçimi Windows’ta siz yaparsınız; KUZGUN kendiliğinden değiştirmez.')}
        </span>
      </span>
      {!portable && <Button onClick={() => void bridge.defaultAppsOpen().catch(() => useUI.setState({ toast: tx('Windows ayarları açılamadı.') }))}>{tx('Windows ayarını aç')}</Button>}
    </div>
  );
}
