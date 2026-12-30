import { useEffect } from 'react';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { endFrozenPage } from '../store/slices/paneEvents';
import { stopFocus } from '../features/addons/focusSession';
import { openWithoutTunnel } from '../features/addons/tunnelRoute';
import { hostOf } from '../lib/url';
import { shortUrl } from '../lib/telemetry';
import type { Tab, TabError } from '../lib/types';
import { part } from '../lib/part';
import { Button } from './ui';
import { AlertIcon, ShieldIcon } from './icons';

const SavedHere = part(() => import('./SavedHere'));
/** The site was not reached: a saved copy is worth more than another try. */
const UNREACHED: TabError['code'][] = ['dns', 'connect', 'timeout', 'offline'];

export const ERROR_COPY: Record<TabError['code'], { title: string; body: string }> = {
  dns: { get title() {
    return tx('Sunucu bulunamadı');
  }, get body() {
    return tx('Alan adı çözümlenemedi. Adresi kontrol edin veya birazdan yeniden deneyin.');
  } },
  connect: { get title() {
    return tx('Bağlantı kurulamadı');
  }, get body() {
    return tx('Sunucu yanıt vermiyor veya bağlantıyı reddediyor.');
  } },
  timeout: { get title() {
    return tx('Zaman aşımı');
  }, get body() {
    return tx('Sunucu zamanında yanıt vermedi.');
  } },
  offline: { get title() {
    return tx('İnternet bağlantısı yok');
  }, get body() {
    return tx('Ağ bağlantınızı kontrol edin. Bağlantı gelince sayfa kendiliğinden açılır.');
  } },
  certificate: {
    get title() {
    return tx('Güvenli bağlantı kurulamadı');
  },
    get body() {
    return tx('Sitenin kimliği doğrulanamadı. Bağlantınıza biri araya girmiş olabilir; sayfa açılmadı ve hiçbir şey gönderilmedi.');
  },
  },
  engine: { get title() {
    return tx('Sayfa motoru başlatılamadı');
  }, get body() {
    return tx('Kalkan bu sayfaya bağlanamadığı için sayfa yüklenmedi.');
  } },
  blocked: { get title() {
    return tx('Kalkan bu adresi engelledi');
  }, get body() {
    return tx('Adres bir izleyici, reklam veya zararlı içerik listesinde.');
  } },
  crashed: { get title() {
    return tx('Sayfa kapandı');
  }, get body() {
    return tx('Bu sekmenin sayfa süreci beklenmedik biçimde sona erdi. Diğer sekmeleriniz etkilenmedi.');
  } },
  frozen: { get title() {
    return tx('Sayfa yanıt vermiyor');
  }, get body() {
    return tx('Bu sekme uzun süredir yanıt vermiyor. Diğer sekmeleriniz etkilenmedi.');
  } },
  resend: { get title() {
    return tx('Form yeniden gönderilsin mi?');
  }, get body() {
    return tx('Bu sayfa bir form gönderilerek açıldı. Yeniden yüklenirse form tekrar gider: sipariş veya ödeme iki kez işlenebilir.');
  } },
  tunnel: { get title() {
    return tx('Tünel açılamıyor');
  }, get body() {
    return tx('Bu sayfa bir tünele bağlı; tünel silinmiş veya eklenti kapalı. Sayfa doğrudan açılmadı.');
  } },
  focus: {
    get title() {
      return tx('Odak sürüyor');
    },
    get body() {
      return tx('Bu siteyi odak oturumu boyunca kapattınız.');
    },
  },
  insecure: {
    get title() {
    return tx('Parolasız ağda şifresiz sayfa');
  },
    get body() {
    return tx('Ağ herkese açık, adres şifresiz: yazdıklarınız okunabilir veya sayfa değiştirilebilir. Sayfa açılmadı.');
  },
  },
  lookalike: {
    get title() {
    return tx('Bu adres taklit olabilir');
  },
    get body() {
    return tx('Tanıdık bir siteye benzeyecek şekilde yazılmış. Sayfa açılmadı ve hiçbir şey gönderilmedi.');
  },
  },
};

/** The address with the letters marked that are not those of the real one: `1` and `l` look alike. */
function Marked({ shown, real }: { shown: string; real: string | null }) {
  const [a, b] = [[...shown], [...(real ?? '')]];
  if (a.length !== b.length) return <>{shown}</>;
  return (
    <>
      {a.map((c, i) =>
        c === b[i] ? (
          c
        ) : (
          <mark key={i} className="rounded-[3px] bg-white px-0.5 text-black">
            {c}
          </mark>
        ),
      )}
    </>
  );
}

/** A full red warning: going on is possible, but never the highlighted choice. */
function LookalikeWarning({ tab }: { tab: Tab }) {
  const { url, shown, imitates } = tab.error!;
  // Not the shared Button: its translucent look is unreadable on red.
  const safe = 'min-h-9 cursor-pointer rounded-md bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/90';
  return (
    <div className="flex h-full overflow-y-auto bg-ghost p-6 text-white" data-testid="lookalike-page">
      <div className="kz-error m-auto w-full max-w-md" role="alert">
        <AlertIcon width={36} height={36} />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">{ERROR_COPY.lookalike.title}</h1>
        <p className="mt-2 text-sm leading-relaxed">{ERROR_COPY.lookalike.body}</p>
        <p className="mt-3 break-all rounded-md bg-black/30 px-3 py-2 font-mono text-sm" aria-label={shown}><Marked shown={shown ?? ''} real={imitates ?? null} /></p>
        {imitates && (
          <p className="mt-2 text-[13px]">
            {tx('Gerçek site:')}{' '}<strong className="font-mono">{imitates}</strong>
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {imitates ? (
            <button type="button" className={safe} onClick={() => void useUI.getState().navigate(tab.id, `https://${imitates}/`)}>
              {tx('{0} adresine git', imitates)}
            </button>
          ) : (
            <button type="button" className={safe} onClick={() => useUI.getState().goHome(tab.id)}>
              {tx('Güvenli sayfaya dön')}
            </button>
          )}
          <Button variant="quiet" className="!text-white underline hover:!bg-black/20" onClick={() => void useUI.getState().proceedLookalike(tab.id)}>
            {tx('Riski anlıyorum, yine de aç')}
          </Button>
        </div>
        {/* Never upper-cased: an address must read exactly as written. */}
        <p className="mt-5 break-all font-mono text-[11px]">{shortUrl(url, 160)}</p>
      </div>
    </div>
  );
}

/** The red full warning for a site that cannot prove who it is. There is no way past it. */
function CertificateWarning({ tab }: { tab: Tab }) {
  const safe = 'min-h-9 cursor-pointer rounded-md bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/90';
  return (
    <div className="flex h-full overflow-y-auto bg-ghost p-6 text-white" data-testid="error-page">
      <div className="kz-error m-auto w-full max-w-md" role="alert">
        <AlertIcon width={36} height={36} />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">{ERROR_COPY.certificate.title}</h1>
        <p className="mt-2 text-sm leading-relaxed">{ERROR_COPY.certificate.body}</p>
        <p className="mt-2 text-[13px]">
          {tx('Halka açık Wi-Fi’deyseniz ağdan çıkın. Bilgisayarınızın tarihi yanlışsa da bu uyarı görünür.')}
        </p>
        <p className="mt-3 break-all rounded-md bg-black/30 px-3 py-2 font-mono text-sm">{shortUrl(tab.error!.url, 160)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={safe} onClick={() => useUI.getState().goHome(tab.id)}>
            {tx('Güvenli sayfaya dön')}
          </button>
          <Button variant="quiet" className="!text-white underline hover:!bg-black/20" onClick={() => void useUI.getState().pageAction('reload')}>
            {tx('Yeniden dene')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** On a network without a password: offer the encrypted address first. */
function InsecureWarning({ tab }: { tab: Tab }) {
  const url = tab.error!.url;
  const safe = 'min-h-9 cursor-pointer rounded-md bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/90';
  return (
    <div className="flex h-full overflow-y-auto bg-ghost p-6 text-white" data-testid="insecure-page">
      <div className="kz-error m-auto w-full max-w-md" role="alert">
        <AlertIcon width={36} height={36} />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">{ERROR_COPY.insecure.title}</h1>
        <p className="mt-2 text-sm leading-relaxed">{ERROR_COPY.insecure.body}</p>
        <p className="mt-3 break-all rounded-md bg-black/30 px-3 py-2 font-mono text-sm">{shortUrl(url, 160)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={safe} onClick={() => void useUI.getState().navigate(tab.id, url.replace(/^http:/i, 'https:'))}>
            {tx('Güvenli hâliyle aç')}
          </button>
          <Button variant="quiet" className="!text-white underline hover:!bg-black/20" onClick={() => void useUI.getState().proceedInsecure(tab.id)}>
            {tx('Ağın giriş sayfası için şifresiz aç')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Pages asked for again once because the network was back before they were looked at. */
const askedAgain = new Map<string, string>();

/** Shown instead of the native page (which is hidden while this is on screen). */
export function ErrorPage({ tab }: { tab: Tab }) {
  const error = tab.error!;
  const unreached = UNREACHED.includes(error.code);
  // The network being back is no reason to order something twice.
  const itself = unreached && !error.form;
  // The network says when it is back; nothing is asked in between.
  useEffect(() => {
    if (!itself) return;
    const back = () => {
      const s = useUI.getState();
      // In a split view the other side may be the one in front.
      void (s.activeTabId === tab.id ? s.pageAction('reload') : s.navigate(tab.id, tab.error!.url));
    };
    addEventListener('online', back);
    // A tab that was not in front has missed that moment; it is asked for once, not again and again.
    if (error.code === 'offline' && navigator.onLine && askedAgain.get(tab.id) !== error.url) {
      askedAgain.set(tab.id, error.url);
      back();
    }
    return () => removeEventListener('online', back);
  }, [itself, tab.id, error.code, error.url]);
  if (error.code === 'lookalike') return <LookalikeWarning tab={tab} />;
  if (error.code === 'certificate') return <CertificateWarning tab={tab} />;
  if (error.code === 'insecure') return <InsecureWarning tab={tab} />;
  const copy = ERROR_COPY[error.code];
  const blocked = error.code === 'blocked';
  const held = error.code === 'focus';
  const noRoute = error.code === 'tunnel';
  const frozen = error.code === 'frozen';
  const again = error.times ?? 0;
  // Nothing went wrong: the page is still there, and only a question stands before it.
  const asking = error.code === 'resend';

  const allowSite = async () => {
    const s = useUI.getState();
    await s.setSiteShield(error.url, false);
    await s.navigate(tab.id, error.url);
  };

  return (
    <div className="flex h-full overflow-y-auto bg-obsidian p-6" data-testid="error-page">
      <div className="kz-error m-auto w-full max-w-md" role="alert">
        <span className={blocked ? 'text-accent' : 'text-warn'}>
          {blocked ? <ShieldIcon width={28} height={28} /> : <AlertIcon width={28} height={28} />}
        </span>
        <h1 className="mt-3 text-lg font-semibold">{copy.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-dim">{error.form && error.code === 'offline' ? tx('Ağ bağlantınızı kontrol edin.') : copy.body}</p>
        {again > 1 && (
          <p className="mt-2 text-sm leading-relaxed" data-testid="fell-again">
            {tx('Son 10 dakikada {0} kez oldu. Yalnız bu sekme bekletiliyor; siz istemeden yeniden yüklenmez.', again)}
          </p>
        )}
        {error.form && !asking && (
          <p className="mt-2 text-sm leading-relaxed" data-testid="form-held">
            {tx('Bu sayfaya bir form gönderiliyordu. İki kez gitmesin diye kendiliğinden yeniden denenmez.')}
          </p>
        )}
        {frozen && <p className="mt-2 text-sm leading-relaxed text-ink-dim">{tx('Sonlandırırsanız veya kapatırsanız sayfaya yazıp göndermedikleriniz gider.')}</p>}
        <p className="mt-3 break-all rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs text-ink-dim">{shortUrl(error.url, 160)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {held ? (
            <Button onClick={() => void stopFocus()}>{tx('Odağı bitir ve aç')}</Button>
          ) : noRoute ? (
            <>
              <Button variant="primary" onClick={() => void useUI.getState().pageAction('reload')}>
                {tx('Yeniden dene')}
              </Button>
              <Button onClick={() => void openWithoutTunnel(tab.id)}>{tx('Tüneli kaldır ve aç')}</Button>
            </>
          ) : frozen ? (
            <>
              <Button variant="primary" onClick={() => endFrozenPage(tab.id)}>
                {tx('Sayfayı sonlandır ve yeniden yükle')}
              </Button>
              <Button onClick={() => useUI.getState().keepWaiting(tab.id)}>{tx('Beklemeye devam et')}</Button>
              <Button onClick={() => useUI.getState().closeTab(tab.id)}>{tx('Sekmeyi kapat')}</Button>
            </>
          ) : (
            <>
              {error.form && (
                <Button variant="primary" onClick={() => (asking ? useUI.getState().keepWaiting(tab.id) : void useUI.getState().pageAction('back'))}>
                  {asking ? tx('Vazgeç, sayfaya dön') : tx('Forma dön')}
                </Button>
              )}
              <Button variant={error.form ? undefined : 'primary'} onClick={() => void useUI.getState().pageAction('reload')}>
                {error.form ? tx('Formu yeniden gönder') : tx('Yeniden dene')}
              </Button>
            </>
          )}
          {again > 1 && (
            <>
              <Button onClick={() => useUI.getState().newTab({ url: error.url, container: 'temp', after: tab.id })}>{tx('Temiz bir sekmede dene')}</Button>
              <Button onClick={() => useUI.getState().closeTab(tab.id)}>{tx('Sekmeyi kapat')}</Button>
            </>
          )}
          {blocked && <Button onClick={() => void allowSite()}>{tx('{0} için Kalkanı kapat ve aç', hostOf(error.url))}</Button>}
          {!asking && (
            <Button variant="quiet" onClick={() => useUI.getState().setShieldOpen(true)}>
              {tx('Bu sayfa neden açılmadı?')}
            </Button>
          )}
          <Button variant="quiet" onClick={() => useUI.getState().focusAddress()}>
            {tx('Başka bir adres gir')}
          </Button>
        </div>
        {unreached && <SavedHere url={error.url} />}
        {!asking && <p className="telemetry mt-5 text-ink-faint">{tx('Hata kodu • {0}', error.code)}</p>}
      </div>
    </div>
  );
}
