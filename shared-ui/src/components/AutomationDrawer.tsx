// Watched values ("tell me when this changes") and macros (open a set of pages).

import { tx, mark } from '../lib/lang';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { WatchTarget, Watcher } from '../lib/types';
import { hostOf } from '../lib/url';
import { Button, Drawer, Field, IconButton, inputClass, Switch } from './ui';
import { TrashIcon } from './icons';

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

const INTERVALS: [number, string][] = [
  [15, mark('15 dakikada bir')],
  [60, mark('Saatte bir')],
  [360, mark('6 saatte bir')],
  [1440, mark('Günde bir')],
];

const heading = 'telemetry px-4 pt-4 pb-1 text-ink-faint';
const row = 'border-b border-line px-4 py-2';

function WatchForm({ target, onDone }: { target: WatchTarget; onDone: () => void }) {
  const [label, setLabel] = useState(target.title);
  const [every, setEvery] = useState(60);
  const [onlyDrop, setOnlyDrop] = useState(false);
  const [webhook, setWebhook] = useState('');
  const intervalId = useId();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bridge.watchersAdd({ url: target.url, selector: target.selector, value: target.value, label, every_min: every, only_drop: onlyDrop, webhook });
      say(tx('Takip başladı. Değişiklik olursa bildirim gelir.'));
      onDone();
    } catch (err) {
      complain(err);
    }
  };

  return (
    <form onSubmit={save} className="space-y-2 border-b border-line p-4">
      <p className="text-[13px]">
        {tx('Şu anki değer:')}{' '}<strong>{target.value}</strong>
      </p>
      <Field label={tx('Takip adı')} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} data-autofocus />
      <label htmlFor={intervalId} className="block text-[13px] font-medium">
        {tx('Ne sıklıkla bakılsın?')}
      </label>
      <select id={intervalId} className={inputClass} value={every} onChange={(e) => setEvery(Number(e.target.value))}>
        {INTERVALS.map(([minutes, text]) => (
          <option key={minutes} value={minutes}>
            {tx(text)}
          </option>
        ))}
      </select>
      <Switch label={tx('Yalnız fiyat düşünce haber ver')} checked={onlyDrop} onChange={setOnlyDrop} />
      <Field
        label={tx('Kendi otomasyonunuzun adresi (isteğe bağlı, yalnız yerel ağ)')}
        placeholder={tx('http://192.168.1.10:8123/…')}
        value={webhook}
        onChange={(e) => setWebhook(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onDone}>
          {tx('Vazgeç')}
        </Button>
        <Button type="submit" variant="primary">
          {tx('Takibi başlat')}
        </Button>
      </div>
    </form>
  );
}

function Watchers() {
  const tab = useUI(activeTab);
  const [list, setList] = useState<Watcher[]>([]);
  const [target, setTarget] = useState<WatchTarget | null>(null);
  const reload = useCallback(() => void bridge.watchersList().then(setList, complain), []);
  useEffect(reload, [reload]);

  return (
    <section aria-label={tx('Değişim gözcüsü')}>
      <h3 className={heading}>{tx('DEĞİŞİM GÖZCÜSÜ')}</h3>
      {target ? (
        <WatchForm
          target={target}
          onDone={() => {
            setTarget(null);
            reload();
          }}
        />
      ) : (
        <div className="px-4 pb-2">
          <p className="mb-2 text-xs text-ink-dim">{tx('Sayfada fiyatı, stok yazısını veya bir sayıyı fareyle seçin, sonra aşağıdaki düğmeye basın.')}</p>
          <Button disabled={!tab?.url?.startsWith('http')} onClick={() => void bridge.watchTarget(tab!.id).then(setTarget, complain)}>
            {tx('Seçili değeri takip et')}
          </Button>
        </div>
      )}
      <ul aria-label={tx('Takip edilenler')}>
        {list.map((w) => (
          <li key={w.id} className={row}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer truncate text-left text-[13px] font-medium underline-offset-2 hover:underline"
                onClick={() => useUI.getState().newTab({ url: w.url })}
              >
                {w.label}
              </button>
              <Button variant="quiet" aria-label={tx('{0} değerini şimdi denetle', w.label)} onClick={() => void bridge.watchersCheck(w.id).then(setList, complain)}>
                {tx('Şimdi bak')}
              </Button>
              <IconButton label={tx('{0} takibini bırak', w.label)} onClick={() => void bridge.watchersRemove(w.id).then(reload, complain)}>
                <TrashIcon width={13} height={13} />
              </IconButton>
            </div>
            <p className="text-xs text-ink-dim">
              {w.previous && w.changed_ms ? (
                <>
                  <span className="rounded-sm bg-ghost/15 px-1 line-through">{w.previous}</span> →{' '}
                </>
              ) : null}
              <span className={w.previous && w.changed_ms ? 'rounded-sm bg-accent/15 px-1 text-ink' : 'text-ink'}>{w.value}</span> • {hostOf(w.url)}
            </p>
          </li>
        ))}
      </ul>
      <p className="px-4 pt-1 text-xs text-ink-faint">
        {tx('KUZGUN açık ve kasa kilitsizken, çerezleriniz olmadan bakılır. Fiyatı sonradan yükleyen sitelerde çalışmaz.')}
      </p>
    </section>
  );
}

function Macros() {
  const macros = useUI((s) => s.vault?.data.macros ?? []);
  const tabs = useUI((s) => s.tabs);
  const [name, setName] = useState('');
  const [split, setSplit] = useState(false);
  const [screen, setScreen] = useState('');
  const [screens, setScreens] = useState(1);
  const screenId = useId();
  useEffect(() => {
    void bridge.windowScreens().then(setScreens, () => {});
  }, []);
  const urls = tabs.filter((t) => !t.isPrivate && t.url?.startsWith('http')).map((t) => t.url!);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const vault = await bridge.macroSave({ name, urls, split, screen });
      useUI.setState({ vault });
      setName('');
      say(tx('Makro kaydedildi.'));
    } catch (err) {
      complain(err);
    }
  };

  return (
    <section aria-label={tx('Makrolar')}>
      <h3 className={heading}>{tx('MAKROLAR')}</h3>
      <ul>
        {macros.map((m, i) => (
          <li key={m.name} className={`${row} flex items-center gap-2`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{m.name}</span>
              <span className="block text-xs text-ink-faint">
                {tx('{0} sayfa', m.urls.length)}{m.split ? tx(' • yan yana') : ''}
                {i < 9 ? tx(' • Alt+Shift+{0}', i + 1) : ''}
              </span>
            </span>
            <Button aria-label={tx('{0} makrosunu çalıştır', m.name)} onClick={() => useUI.getState().runMacro(i)}>
              {tx('Aç')}
            </Button>
            <IconButton label={tx('{0} makrosunu sil', m.name)} onClick={() => void bridge.macroRemove(m.name).then((vault) => useUI.setState({ vault }), complain)}>
              <TrashIcon width={13} height={13} />
            </IconButton>
          </li>
        ))}
      </ul>
      <form onSubmit={save} className="space-y-2 px-4 pt-2 pb-4">
        <Field label={tx('Açık {0} sayfayı makro olarak kaydet', urls.length)} placeholder={tx('Makro adı, örneğin Sabah')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <Switch label={tx('İlk iki sayfayı yan yana göster')} checked={split} onChange={setSplit} />
        <label htmlFor={screenId} className="block text-[13px] font-medium">
          {tx('Pencere nereye açılsın?')}
        </label>
        <select id={screenId} className={inputClass} value={screen} onChange={(e) => setScreen(e.target.value)}>
          <option value="">{tx('Olduğu yerde kalsın')}</option>
          {Array.from({ length: screens }, (_, i) => (
            <option key={i} value={String(i)}>
              {i + 1}{tx('. ekranı kaplasın')}
            </option>
          ))}
          {screens > 1 && <option value="all">{tx('Bütün ekranlara yayılsın')}</option>}
        </select>
        <Button type="submit" variant="primary" disabled={!name.trim() || urls.length === 0}>
          {tx('Makroyu kaydet')}
        </Button>
      </form>
    </section>
  );
}

export default function AutomationDrawer() {
  return (
    <Drawer title={tx('Takip ve makrolar')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Watchers />
        <Macros />
      </div>
    </Drawer>
  );
}
