// Named sessions and the last few that were kept by themselves: save, look inside, open what is wanted.

import { useEffect, useId, useState, type FormEvent } from 'react';
import { ChevronDownIcon, LayersIcon } from '../../components/icons';
import { Button, Drawer, Empty, inputClass } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { locale, tx } from '../../lib/lang';
import { SPACES, savedSpace } from '../../lib/spaces';
import { shortUrl } from '../../lib/telemetry';
import type { CapsuleCard, CapsuleVersion } from '../../lib/types';
import { useUI } from '../../store';
import { sessionOf, wholeSession } from '../../store/model';

const when = (ms: number) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

/** What is open now, as a version to keep. Private tabs are not in it. */
export function snapshot(everywhere: boolean): CapsuleVersion {
  const s = useUI.getState();
  const mine = s.tabs.filter((t) => !t.isPrivate && t.url);
  const at = (id: string | null) => mine.findIndex((t) => t.id === id);
  const tabs = everywhere ? wholeSession(s) : sessionOf(s.tabs).map((t) => (s.space === 'daily' ? t : { ...t, space: s.space }));
  const [left, right] = [at(s.split.left), at(s.split.right)];
  return { saved_ms: 0, tabs, active: Math.max(0, at(s.activeTabId)), split: s.split.enabled && left >= 0 && right >= 0 ? { left, right } : null };
}

export default function SessionsDrawer() {
  const [cards, setCards] = useState<CapsuleCard[] | null>(null);
  const [name, setName] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const store = useUI.getState();
  const nothing = useUI((s) => (everywhere ? wholeSession(s) : sessionOf(s.tabs)).length === 0);

  useEffect(() => {
    let alive = true;
    void bridge.capsulesList().then((c) => alive && setCards(c), complain);
    return () => {
      alive = false;
    };
  }, []);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const called = name.trim();
    if (!called) return;
    void bridge.capsuleSave(called, snapshot(everywhere)).then((c) => {
      setCards(c);
      setName('');
      store.showToast(tx('“{0}” kaydedildi.', called));
    }, complain);
  };
  const remove = (id: string) => void bridge.capsuleRemove(id).then(setCards, complain);
  const again = cards?.some((c) => !c.automatic && c.name === name.trim());
  const list = (automatic: boolean) => cards?.filter((c) => c.automatic === automatic) ?? [];
  const row = (card: CapsuleCard) => <Saved key={card.id} card={card} open={open === card.id} onToggle={() => setOpen(open === card.id ? null : card.id)} onRemove={() => remove(card.id)} />;

  return (
    <Drawer title={tx('Kayıtlı oturumlar')} icon={<LayersIcon width={16} height={16} />} onClose={() => store.setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-testid="sessions">
        <form onSubmit={save} className="space-y-2 border-b border-line pb-3">
          <div className="flex gap-2">
            <input data-autofocus aria-label={tx('Oturum adı')} placeholder={tx('Oturum adı')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} min-w-0 flex-1`} />
            <Button type="submit" variant="primary" disabled={!name.trim() || nothing}>
              {again ? tx('Yeni sürüm kaydet') : tx('Kaydet')}
            </Button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-dim">
            <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
            {tx('Bütün çalışma alanları')}
          </label>
          <p className="text-xs text-ink-dim">{tx('Adres, başlık, sıra ve düzen saklanır. Gizli sekmeler, form yazıları ve parolalar saklanmaz.')}</p>
        </form>
        {cards?.length === 0 && (
          <Empty icon={<LayersIcon width={24} height={24} />} title={tx('Kayıtlı oturum yok')}>
            {tx('Açık sekmelerinize bir ad verip kaydedin; sonra tamamını veya seçtiklerinizi geri açın.')}
          </Empty>
        )}
        {list(false).length > 0 && <ul className="divide-y divide-line">{list(false).map(row)}</ul>}
        {list(true).length > 0 && (
          <section aria-label={tx('Önceki oturumlar')} className="mt-4">
            <h3 className="kz-list-heading text-ink-dim">{tx('Önceki oturumlar')}</h3>
            <p className="mt-0.5 text-xs text-ink-dim">{tx('Geçmiş kaydı açıkken son on oturum saklanır; geçmişi temizleyince silinir.')}</p>
            <ul className="divide-y divide-line">{list(true).map(row)}</ul>
          </section>
        )}
      </div>
    </Drawer>
  );
}

function Saved({ card, open, onToggle, onRemove }: { card: CapsuleCard; open: boolean; onToggle: () => void; onRemove: () => void }) {
  const id = useId();
  const [index, setIndex] = useState(0);
  const [version, setVersion] = useState<CapsuleVersion | null>(null);
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [sure, setSure] = useState(false);
  const newest = card.versions[0];
  const title = card.name || when(newest?.[0] ?? 0);

  useEffect(() => {
    if (!open) return setVersion(null);
    let alive = true;
    setLeft(new Set());
    void bridge.capsuleOpen(card.id, index).then((v) => alive && setVersion(v), complain);
    return () => {
      alive = false;
    };
  }, [open, card.id, index, newest?.[0]]);

  const start = () => {
    if (!version) return;
    // Places move when some tabs are left out.
    const places = version.tabs.map((_, i) => i).filter((i) => !left.has(i));
    const [a, b] = version.split ? [places.indexOf(version.split.left), places.indexOf(version.split.right)] : [-1, -1];
    const s = useUI.getState();
    s.setPanel(null);
    s.openSaved(places.map((i) => version.tabs[i]!), Math.max(0, places.indexOf(version.active)), a >= 0 && b >= 0 ? { left: a, right: b } : null);
  };
  const count = version ? version.tabs.length - left.size : 0;

  return (
    <li className="py-1">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-1 text-left text-[13px] hover:bg-wash/[0.05]">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          {card.name && newest && <span className="block truncate text-xs text-ink-dim">{when(newest[0])}</span>}
        </span>
        <span className="shrink-0 text-xs text-ink-dim">{tx('{0} sekme', newest?.[1] ?? 0)}</span>
        <ChevronDownIcon width={14} height={14} className={open ? 'rotate-180' : ''} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="space-y-2 px-1 pb-2">
        {card.versions.length > 1 && (
          <select aria-label={tx('Sürüm')} value={index} onChange={(e) => setIndex(Number(e.target.value))} className={inputClass}>
            {card.versions.map(([ms, tabs], i) => (
              <option key={ms} value={i}>
                {when(ms)} · {tx('{0} sekme', tabs)}
              </option>
            ))}
          </select>
        )}
        {version && (
          <ul className="max-h-60 overflow-y-auto">
            {version.tabs.map((t, i) => (
              <li key={i}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-wash/[0.05]" title={t.url}>
                  <input
                    type="checkbox"
                    checked={!left.has(i)}
                    onChange={() =>
                      setLeft((before) => {
                        const next = new Set(before);
                        if (!next.delete(i)) next.add(i);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{t.title || shortUrl(t.url)}</span>
                  {savedSpace(t) !== 'daily' && <span className="shrink-0 text-xs text-ink-dim">{SPACES.find((s) => s.id === savedSpace(t))?.label}</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          {sure ? (
            <>
              <Button variant="quiet" onClick={() => setSure(false)}>
                {tx('Vazgeç')}
              </Button>
              <Button variant="danger" onClick={onRemove}>
                {tx('Evet, sil')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="quiet" onClick={() => setSure(true)}>
                {tx('Sil')}
              </Button>
              <Button variant="primary" disabled={count === 0} onClick={start}>
                {tx('{0} sekmeyi aç', count)}
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
