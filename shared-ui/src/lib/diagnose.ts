// "Why did this page not open?" Five things are looked at apart, and each says only what is known
// here. Nothing is measured, fetched or sent: it is all in front of us already.
import { tx } from './lang';
import type { SitePrefs, ShieldEvent, Tab } from './types';
import type { Want } from './types/sites';
import { siteOf } from './site';

export type Area = 'connection' | 'certificate' | 'permission' | 'filter' | 'engine';
/** `cause`: this is why. `maybe`: it can be why. `fine`: it is not this. `unknown`: it cannot be told from here. */
export type Verdict = 'cause' | 'maybe' | 'fine' | 'unknown';
export interface Finding {
  area: Area;
  verdict: Verdict;
  says: string;
}

export interface Known {
  tab: Pick<Tab, 'url' | 'error'>;
  online: boolean;
  /** Something was blocked on this page since the vault was opened. */
  blocked: number;
  guarded: boolean;
  /** What the site asked for and was refused. */
  refused: Want[];
}

const UNREACHED = ['dns', 'connect', 'timeout', 'offline'];

/** What was blocked while this site was the page. */
export const blockedOn = (url: string, events: ShieldEvent[]) => {
  const site = siteOf(url);
  return site ? events.filter((e) => siteOf(e.source) === site).length : 0;
};

export function diagnose({ tab, online, blocked, guarded, refused }: Known): Finding[] {
  const code = tab.error?.code;
  const opened = !code || code === 'crashed' || code === 'frozen' || code === 'resend';
  const open = /^http:/i.test(tab.url);

  const connection = (): [Verdict, string] => {
    if (code === 'dns') return ['cause', tx('Bu adın bir sunucusu bulunamadı. Adres yanlış yazılmış ya da site taşınmış olabilir.')];
    if (code === 'connect') return ['cause', tx('Sunucu bulundu ama bağlantıyı kabul etmedi.')];
    if (code === 'timeout') return ['cause', tx('Sunucu zamanında yanıt vermedi.')];
    if (code === 'offline' || (!online && !opened)) return ['cause', tx('Bu bilgisayarın ağ bağlantısı yok.')];
    if (code === 'tunnel') return ['cause', tx('Sayfa bir tünele bağlı ve tünel açılamıyor.')];
    if (code === 'insecure') return ['cause', tx('Ağ parolasız, adres şifresiz: KUZGUN sayfayı durdurdu.')];
    if (!opened) return ['unknown', tx('Sayfa sunucuya sorulmadan durduruldu.')];
    return ['fine', tx('Sunucu yanıt verdi.')];
  };
  const certificate = (): [Verdict, string] => {
    if (code === 'certificate') return ['cause', tx('Site kim olduğunu kanıtlayamadı. Bilgisayarın tarihi yanlışsa da böyle olur.')];
    if (open) return ['fine', tx('Adres şifresiz: denetlenecek sertifika yok.')];
    if (!opened) return ['unknown', tx('Bağlantı kurulmadığı için sertifika görülmedi.')];
    return ['fine', tx('Sertifika kabul edildi.')];
  };
  const permission = (): [Verdict, string] => {
    if (code === 'focus') return ['cause', tx('Bu siteyi odak oturumu boyunca kapattınız.')];
    if (code === 'lookalike') return ['cause', tx('Adres tanınmış bir siteye benziyor; açmak için onayınız bekleniyor.')];
    if (refused.length) return ['maybe', tx('Site {0} izin istedi, verilmedi. Sayfanın bir bölümü bu yüzden çalışmıyor olabilir.', refused.length)];
    return ['fine', tx('Site geri çevrilen bir izin istemedi.')];
  };
  const filter = (): [Verdict, string] => {
    if (code === 'blocked') return ['cause', tx('Adres Kalkan’ın bir listesinde.')];
    if (!guarded) return ['fine', tx('Kalkan bu sitede kapalı.')];
    if (UNREACHED.includes(code ?? '')) return ['fine', tx('Kalkan bu adresi engellemedi.')];
    if (blocked) return ['maybe', tx('Bu sitede {0} istek engellendi. Eksik bir parça bunlardan biri olabilir.', blocked)];
    return ['fine', tx('Bu sitede engellenen bir istek yok.')];
  };
  const engine = (): [Verdict, string] => {
    if (code === 'engine') return ['cause', tx('Kalkan sayfaya bağlanamadı, bu yüzden sayfa yüklenmedi.')];
    if (code === 'crashed') return ['cause', tx('Sayfanın süreci beklenmedik biçimde sona erdi.')];
    if (code === 'frozen') return ['cause', tx('Sayfanın süreci yanıt vermiyor.')];
    return ['unknown', tx('Sitenin kullandığı bir özelliğin bu motorda eksik olup olmadığı buradan görülemez.')];
  };
  return (
    [
      ['connection', connection()],
      ['certificate', certificate()],
      ['permission', permission()],
      ['filter', filter()],
      ['engine', engine()],
    ] as const
  ).map(([area, [verdict, says]]) => ({ area, verdict, says }));
}

/** Whether the user keeps anything of their own for the site that changes how its page is drawn. */
export const hasOwnRules = (p: SitePrefs) =>
  p.hidden.length > 0 || p.font_scale !== 0 || p.font !== '' || p.video_speed !== 0 || p.video_quality !== '' || !!p.volume_wheel || p.focus || p.dark || p.css !== '' || p.js !== '';

export const noRules = (p: SitePrefs): SitePrefs => ({ ...p, hidden: [], font_scale: 0, font: '', video_speed: 0, video_quality: '', volume_wheel: false, focus: false, dark: false, css: '', js: '' });
