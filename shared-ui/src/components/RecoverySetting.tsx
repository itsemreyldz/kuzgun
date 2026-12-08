// Recovery package: everything locked with a password, as a file or inside a picture.

import { tx } from '../lib/lang';
import { useRef, useState } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import { convertImage } from '../lib/files';
import { Button, Field } from './ui';

export const MIN_RECOVERY_PASSWORD = 10;

export function RecoverySetting() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const picture = useRef<HTMLInputElement>(null);
  const say = useUI((s) => s.showToast);
  const ready = password.length >= MIN_RECOVERY_PASSWORD && !busy;

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const path = await work();
      if (path) {
        say(tx('Kurtarma paketi kaydedildi: {0}', path));
        setPassword('');
      }
    } catch (e) {
      const err = toCmdError(e);
      say(errorText(err.code, err.message));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-2 py-2">
      <p className="text-xs text-ink-dim">
        {tx('Bilgisayarınız bozulur veya sıfırlanırsa kasanızı geri getirir. Dosyayı USB belleğe ya da güvendiğiniz bir yere koyun.')}
      </p>
      <Field
        label={tx('Paket parolası (en az {0} karakter)', MIN_RECOVERY_PASSWORD)}
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!ready} onClick={() => void run(() => bridge.recoverySave(password))}>
          {tx('Dosya olarak kaydet')}
        </Button>
        <Button variant="quiet" disabled={!ready} onClick={() => picture.current?.click()}>
          {tx('Bir resmin içine gizle')}
        </Button>
        <input
          ref={picture}
          type="file"
          accept="image/*"
          hidden
          aria-label={tx('Gizlenecek resmi seç')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void run(async () => bridge.recoveryHide(password, (await convertImage(file, 'image/png', 1, 0)).data));
          }}
        />
      </div>
      <p className="text-xs text-ink-faint">
        {tx('Resme gizlenen pakette geçmiş, açık sekmeler ve belge dosyaları bulunmaz. Resim sıradan görünür ama uzman incelemesi içinde veri olduğunu anlayabilir; korumayı parola sağlar. Parolayı unutursanız paket açılamaz.')}
      </p>
    </div>
  );
}
