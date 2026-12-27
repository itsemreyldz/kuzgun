import { useState } from 'react';
import { Button, Field } from '../../components/ui';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';

/** An alias of one's own address and a new password for the sign-up form on screen. */
export function AliasSection() {
  const saved = useUI((s) => s.vault?.data.alias_address ?? '');
  const [address, setAddress] = useState(saved);
  const keep = () => {
    if (address.trim() !== saved) void useUI.getState().setAliasAddress(address.trim());
  };
  return (
    <div className="space-y-2">
      <Field
        label={tx('Takma adresler için e-postanız')}
        type="email"
        autoComplete="off"
        placeholder="ad@posta.com"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => e.key === 'Enter' && keep()}
        hint={
          saved
            ? tx('Takma adres “adınız+site” biçiminde üretilir. Sağlayıcınız artı işaretli adresleri kabul etmelidir.')
            : tx('Boş bırakırsanız @kuzgun.invalid kullanılır: o adrese e-posta gelmez.')
        }
      />
      <Button className="w-full" onClick={() => void useUI.getState().fillAlias()}>
        {tx('Kayıt formunu takma kimlikle doldur')}
      </Button>
      <p className="text-xs text-ink-dim">{tx('Takma kimlik, takma e-posta ve yeni bir parola yazar.')}{' '}{tx('Sahte kimlik, ad, adres ve telefon kutularını uydurma bilgilerle doldurur.')}</p>
    </div>
  );
}
