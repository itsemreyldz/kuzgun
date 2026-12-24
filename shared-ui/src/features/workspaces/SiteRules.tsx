// Which sites always open in one work space or account container.

import { useState, type FormEvent } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton, inputClass } from '../../components/ui';
import { CONTAINERS, containerOf } from '../../lib/containers';
import { tx } from '../../lib/lang';
import { hostKey } from '../../lib/site';
import { hostFrom } from '../../lib/siteRules';
import { SPACES } from '../../lib/spaces';
import type { SiteRule, Tab } from '../../lib/types';
import { useUI } from '../../store';

const KEPT = CONTAINERS.filter((c) => c.id !== 'temp');
const save = (site_rules: SiteRule[]) => {
  const s = useUI.getState();
  return s.vault ? s.saveSettings({ ...s.vault.data.settings, site_rules }) : Promise.resolve(false);
};

/** "Always open this site here", from a tab: the space on screen, and the tab's own account if it has one. */
export function toggleRule(tab: Tab): void {
  const s = useUI.getState();
  const rules = s.vault?.data.settings.site_rules ?? [];
  const host = hostKey(tab.url);
  if (!host || tab.isPrivate) return;
  const others = rules.filter((r) => r.host !== host);
  const had = rules.some((r) => r.host === host && !r.exempt);
  const next = had ? others : [...others, { host, subdomains: false, space: s.space, container: tab.container && tab.container !== 'temp' ? tab.container : '', exempt: false }];
  void save(next).then((ok) => ok && s.showToast(had ? tx('{0} için kural kaldırıldı.', host) : tx('{0} artık hep burada açılır.', host), { label: tx('Geri al'), run: () => void save(rules) }));
}

/** Where a rule sends its site, in words. */
export function placeOf(rule: SiteRule): string {
  if (rule.exempt) return tx('Kuralların dışında');
  const space = SPACES.find((s) => s.id === rule.space)?.label;
  const account = containerOf(rule.container)?.label;
  return [space, account && tx('{0} hesabı', account)].filter(Boolean).join(' · ');
}

export function SiteRules() {
  const rules = useUI((s) => s.vault?.data.settings.site_rules);
  const [site, setSite] = useState('');
  const [subdomains, setSubdomains] = useState(false);
  const [place, setPlace] = useState('space:work');
  const [error, setError] = useState('');
  if (!rules) return null;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const host = hostFrom(site);
    if (!host) return setError(tx('Bir site adresi yazın, örneğin banka.com.tr'));
    setError('');
    const [kind, id = ''] = place.split(':');
    const rule: SiteRule = { host, subdomains, space: kind === 'space' ? id : '', container: kind === 'account' ? id : '', exempt: kind === 'exempt' };
    if (await save([...rules.filter((r) => r.host !== host), rule])) setSite('');
  };

  return (
    <div className="py-2">
      <p className="text-xs leading-relaxed text-ink-dim">
        {tx('Kurallı site, istek çıkmadan doğru yerde açılır. En uzun adres önce gelir; gizli sekmeler hiç taşınmaz.')}
      </p>
      {rules.length > 0 && (
        <ul className="mt-2 divide-y divide-line" aria-label={tx('Site kuralları')}>
          {rules.map((rule) => (
            <li key={rule.host} className="flex min-h-10 items-center gap-3 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-medium" title={rule.host}>
                {rule.host}
                {rule.subdomains && <span className="ml-2 text-xs font-normal text-ink-dim">{tx('alt adresleriyle')}</span>}
              </span>
              <span className="min-w-0 truncate text-ink-dim">{placeOf(rule)}</span>
              <IconButton label={tx('{0} kuralını kaldır', rule.host)} onClick={() => void save(rules.filter((r) => r !== rule))}>
                <CloseIcon width={14} height={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void add(e)} className="mt-3 flex flex-wrap items-center gap-2" aria-label={tx('Kural ekle')}>
        <input aria-label={tx('Site')} placeholder="banka.com.tr" value={site} onChange={(e) => setSite(e.target.value)} spellCheck={false} aria-invalid={!!error || undefined} aria-describedby={error ? 'rule-error' : undefined} className={`${inputClass} !w-48`} />
        <select aria-label={tx('Nerede açılsın')} value={place} onChange={(e) => setPlace(e.target.value)} className={`${inputClass} !w-52`}>
          <optgroup label={tx('Çalışma alanı')}>
            {SPACES.map((s) => (
              <option key={s.id} value={`space:${s.id}`}>
                {s.label}
              </option>
            ))}
          </optgroup>
          <optgroup label={tx('Ayrı hesap')}>
            {KEPT.map((c) => (
              <option key={c.id} value={`account:${c.id}`}>
                {tx('{0} hesabı', c.label)}
              </option>
            ))}
          </optgroup>
          <option value="exempt">{tx('Kuralların dışında')}</option>
        </select>
        <label className="flex cursor-pointer items-center gap-1.5 text-[13px] text-ink-dim">
          <input type="checkbox" checked={subdomains} onChange={(e) => setSubdomains(e.target.checked)} />
          {tx('Alt adresleriyle')}
        </label>
        <Button type="submit">{tx('Kural ekle')}</Button>
      </form>
      {error && (
        <p id="rule-error" role="alert" className="mt-1.5 text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
