// Ayarlar › Gizlilik ve güvenlik › Kullanım modu. Nothing changes until the form under the choice is sent.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Field } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { copiedShort } from '../../lib/clipboard';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { startGuest } from './guest';
import { WayCards, type Way } from './modes';
import { NewPassword } from './NewPassword';

const useMode = () => useUI((s) => s.usage?.mode);
const words = (e: unknown) => {
  const err = toCmdError(e);
  return errorText(err.code, err.message);
};

export function UsageSetting() {
  const usage = useUI((s) => s.usage);
  const [wanted, setWanted] = useState<Way | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [second, setSecond] = useState(false);
  useEffect(() => {
    void bridge.decoyStatus().then(setSecond, () => {});
  }, []);
  if (!usage || usage.mode === 'guest') return null;
  const now: Way = usage.mode;
  const pick = (way: Way) => {
    setWanted(way === now ? null : way);
    setPassword('');
    setError(null);
  };
  const change = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      const said = await work();
      await useUI.getState().refreshUsage();
      setWanted(null);
      setPassword('');
      useUI.getState().showToast(said);
    } catch (e) {
      setError(words(e));
    }
    setBusy(false);
  };
  const toStandard = (e: FormEvent) => {
    e.preventDefault();
    if (password && !busy)
      void change(async () => {
        await bridge.usageToStandard(password);
        return tx('KUZGUN artık parola sormadan açılacak.');
      });
  };
  const toProtected = (fresh: string) =>
    void change(async () => {
      useUI.setState({ vault: await bridge.usageToProtected(fresh) });
      return tx('KUZGUN artık açılırken parolanızı soracak. Eski anahtar ve kurtarma kodu geçersiz.');
    });

  return (
    <div className="py-3" data-testid="usage" data-mode={now}>
      <WayCards value={wanted ?? now} onChange={pick} offered={usage.offered} />
      {wanted === 'standard' && (
        <form onSubmit={toStandard} className="mt-3 flex flex-col gap-3">
          <p className="text-[13px] leading-relaxed text-pretty text-warn">
            {tx('Windows hesabınızı kullanabilen herkes parolalarınızı ve geçmişinizi görebilir. Otomatik kilit çalışmaz.')}
            {second && ` ${tx('İkinci parolanız da kullanılmaz: KUZGUN parola sormadan asıl kasayı açar.')}`}
          </p>
          <Field label={tx('Onay için ana parolanız')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" variant="primary" disabled={!password || busy}>
            {busy ? tx('Bekleyin…') : tx('Standart kullanıma geç')}
          </Button>
        </form>
      )}
      {wanted === 'protected' && (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-[13px] leading-relaxed text-pretty text-ink-dim">{tx('Verileriniz aynen kalır. Kasa yeni bir anahtar alır; parolasız açan eski anahtar geçersiz olur.')}</p>
          <NewPassword label={tx('Korumalı kullanıma geç')} busy={busy} error={error} done={toProtected} />
        </div>
      )}
    </div>
  );
}

/** Rows about the password mean nothing where none is asked; the first of them says so. */
export function OnlyProtected({ children, say }: { children: ReactNode; say?: boolean }) {
  if (useMode() !== 'standard') return <>{children}</>;
  return say ? <p className="py-3 text-[13px] leading-relaxed text-ink-dim">{tx('Otomatik kilit, parmak izi ve kurtarma parçaları Korumalı kullanımdadır (Gizlilik ve güvenlik).')}</p> : null;
}

/** The way back in when Windows no longer gives the key: a new account, a new computer, a reinstalled Windows. */
export function RecoveryCode() {
  const usage = useUI((s) => s.usage);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (usage?.mode !== 'standard') return null;
  const make = () =>
    void bridge.usageCode().then(
      (made) => {
        setCode(made);
        setError(null);
        void useUI.getState().refreshUsage();
      },
      (e) => setError(words(e)),
    );
  const say = useUI.getState().showToast;
  return (
    <div className="py-3">
      <div className="flex min-h-[36px] items-center justify-between gap-5 text-[13px] font-medium">
        <span className="min-w-0">
          {tx('Kurtarma kodu')}
          <span className="mt-0.5 block text-xs leading-relaxed font-normal text-pretty text-ink-dim">
            {usage.has_code
              ? tx('Bir kodunuz var. Yenisini oluşturursanız eskisi geçersiz olur.')
              : tx('Kasa bu Windows hesabına bağlıdır. Windows yeniden kurulursa veya hesap değişirse kasayı bu kodla açarsınız.')}
          </span>
        </span>
        {!code && <Button onClick={make} className="shrink-0">{usage.has_code ? tx('Yeni kod oluştur') : tx('Kod oluştur')}</Button>}
      </div>
      {code && (
        <div className="mt-3 rounded-lg border border-line p-3">
          <code data-testid="recovery-code" className="block font-mono text-[15px] leading-relaxed break-words select-all">{code}</code>
          <p className="mt-2 text-xs leading-relaxed text-pretty text-warn">{tx('Kod yalnız şimdi gösterilir. Bu bilgisayarın dışında saklayın; ele geçiren biri kasanızı onunla açabilir.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void bridge.passwordsCopyText(code).then((s) => say(copiedShort(s)), (e) => setError(words(e)))}>{tx('Kopyala')}</Button>
            <Button onClick={() => void bridge.textSave('KUZGUN-kurtarma-kodu.txt', `${code}\n`).catch((e) => setError(words(e)))}>{tx('Dosyaya kaydet')}</Button>
            <Button variant="primary" onClick={() => setCode(null)}>{tx('Kodu sakladım')}</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-danger-ink">{error}</p>}
    </div>
  );
}

export function GuestSetting() {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-5 py-3 text-[13px] font-medium">
      <span className="min-w-0">
        {tx('Misafir penceresi')}
        <span className="mt-0.5 block text-xs leading-relaxed font-normal text-pretty text-ink-dim">
          {tx('Kasanızı görmeyen, kapanınca izleri silinen ayrı bir pencere. Diğer programlar ve dosyalar yine görülebilir.')}
        </span>
      </span>
      <Button className="shrink-0" onClick={() => void startGuest(useUI.getState())}>{tx('Misafir penceresi aç')}</Button>
    </div>
  );
}
