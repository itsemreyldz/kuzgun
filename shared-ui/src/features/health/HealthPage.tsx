// `kuzgun://health`: what the browser is using right now, with a way to stop each part,
// and the error report. Measured only while this page is on screen.

import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { locale, mark, tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { recentFaults } from '../../lib/faults';
import { Button, inputClass, Switch } from '../../components/ui';
import { useUI } from '../../store';
import { isLive, visibleIds } from '../../store/model';
import { CATALOG } from '../addons/catalog';
import { stopFocus } from '../addons/focusSession';
import type { ExtensionInfo, Tab } from '../../lib/types';
import type { Health, HealthProcess } from './types';

const EVERY_MS = 3000;

const KINDS: Record<HealthProcess['kind'], string> = {
  shell: mark('KUZGUN çekirdeği'),
  browser: mark('Motor ana süreci'),
  renderer: mark('Arayüz ve eklenti süreçleri'),
  gpu: mark('Ekran kartı süreci'),
  utility: mark('Motor yardımcı süreçleri'),
  model: mark('Yerel model motoru'),
};

const AGENTS: Record<string, string> = {
  research: mark('Gece araştırmacısı'),
  watch: mark('Sayfa takibi'),
  mesh: mark('Cihaz köprüsü'),
  sync: mark('Eşitleme kapısı'),
  phone: mark('Telefona gönderme'),
  model: mark('Yerel model motoru'),
  proxy: mark('DNS ve bağlantı iyileştirme'),
};

const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

const size = (bytes: number) => `${(bytes / 1_048_576).toLocaleString(locale(), { maximumFractionDigits: 0 })} MiB`;
const percent = (value: number) => `%${value.toLocaleString(locale(), { maximumFractionDigits: 1 })}`;
const usage = (memory: number, cpu: number) => tx('{0} bellek, {1} işlemci', size(memory), percent(cpu));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="kz-tray rounded-2xl p-5">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ name, detail, action }: { name: string; detail: string; action?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
      <span className="min-w-0 flex-1 truncate text-[13px]">{name}</span>
      <span className="shrink-0 text-xs tabular-nums text-ink-dim">{detail}</span>
      {action}
    </li>
  );
}

function Tabs({ health }: { health: Health | null }) {
  const tabs = useUI((s) => s.tabs);
  const visible = useUI(useShallow(visibleIds));
  const early = useUI((s) => s.onBattery && !!s.vault?.data.settings.battery_saver && !!s.vault.data.settings.memory_saver);
  const pages = tabs.filter((t) => t.url);
  const state = (t: Tab) => {
    if (!isLive(t)) return tx('uyuyor');
    const process = health?.processes.find((p) => p.tabs.includes(t.id));
    if (!process) return t.suspended ? tx('donduruldu') : tx('ölçülüyor');
    const used = usage(process.memory, process.cpu);
    return process.tabs.length > 1 ? tx('{0} ({1} sekme ortak)', used, process.tabs.length) : used;
  };
  return (
    <Section title={tx('Sekmeler')}>
      {early && <p className="mb-2 text-xs text-ink-dim">{tx('Pildesiniz: arkadaki sekmeler en geç 10 dakikada uyur.')}</p>}
      {pages.length === 0 && <p className="text-xs text-ink-dim">{tx('Açık sayfa yok.')}</p>}
      <ul>
        {pages.map((t) => (
          <Row
            key={t.id}
            name={t.title}
            detail={state(t)}
            action={
              isLive(t) && !visible.includes(t.id) ? (
                <Button aria-label={tx('Uyut: {0}', t.title)} onClick={() => useUI.getState().sleepTab(t.id)}>
                  {tx('Uyut')}
                </Button>
              ) : null
            }
          />
        ))}
      </ul>
    </Section>
  );
}

function Engine({ health }: { health: Health | null }) {
  const rest = health?.processes.filter((p) => p.tabs.length === 0) ?? [];
  const kinds = Object.keys(KINDS) as HealthProcess['kind'][];
  return (
    <Section title={tx('Motor ve çekirdek')}>
      <ul>
        {kinds.map((kind) => {
          const own = rest.filter((p) => p.kind === kind);
          if (own.length === 0) return null;
          const sum = (of: (p: HealthProcess) => number) => own.reduce((total, p) => total + of(p), 0);
          return <Row key={kind} name={tx(KINDS[kind])} detail={usage(sum((p) => p.memory), sum((p) => p.cpu))} />;
        })}
      </ul>
    </Section>
  );
}

function Agents({ health, stopped }: { health: Health | null; stopped: () => void }) {
  return (
    <Section title={tx('Arka plan işleri')}>
      {health && health.agents.length === 0 && <p className="text-xs text-ink-dim">{tx('Şu an arka planda çalışan bir iş yok.')}</p>}
      <ul>
        {health?.agents.map((id) => (
          <Row
            key={id}
            name={tx(AGENTS[id] ?? id)}
            detail={id === 'proxy' ? tx('yeniden başlatınca kapanır') : tx('çalışıyor')}
            action={
              id === 'proxy' ? null : (
                <Button aria-label={tx('Durdur: {0}', tx(AGENTS[id] ?? id))} onClick={() => void bridge.healthStop(id).then(stopped, complain)}>
                  {tx('Durdur')}
                </Button>
              )
            }
          />
        ))}
      </ul>
    </Section>
  );
}

function Addons() {
  const on = useUI((s) => s.vault?.data.addons?.on);
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);
  useEffect(() => {
    void bridge.extensionsList().then((all) => setExtensions(all.items.filter((x) => x.enabled)), () => {});
  }, []);
  const builtIn = CATALOG.filter((a) => on?.includes(a.id));
  const off = (id: string) =>
    void bridge.addonsSet(id, false).then((data) => {
      useUI.setState((s) => (s.vault ? { vault: { ...s.vault, data: { ...s.vault.data, addons: data } } } : s));
      if (id === 'focus') void stopFocus().catch(complain);
    }, complain);
  const stop = (name: string, run: () => void) => (
    <Button aria-label={tx('Durdur: {0}', name)} onClick={run}>
      {tx('Durdur')}
    </Button>
  );
  return (
    <Section title={tx('Eklentiler')}>
      {builtIn.length + extensions.length === 0 && <p className="text-xs text-ink-dim">{tx('Açık eklenti yok.')}</p>}
      <ul>
        {builtIn.map((a) => (
          <Row key={a.id} name={tx(a.name)} detail={tx('yerleşik')} action={stop(tx(a.name), () => off(a.id))} />
        ))}
        {extensions.map((x) => (
          <Row
            key={x.id}
            name={x.name}
            detail={tx('tarayıcı eklentisi')}
            action={stop(x.name, () => void bridge.extensionsSetEnabled(x.id, false).then((all) => setExtensions(all.items.filter((e) => e.enabled)), complain))}
          />
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-faint">{tx('Motor eklenti başına ölçüm vermez: kullanımları sekmelerin ve motor süreçlerinin içindedir.')}</p>
    </Section>
  );
}

function Report() {
  const [text, setText] = useState('');
  const [steps, setSteps] = useState('');
  const [notes, setNotes] = useState<[boolean, number] | null>(null);
  const count = () => bridge.healthNotes().then(setNotes, complain);
  useEffect(() => void count(), []);
  return (
    <Section title={tx('Hata raporu')}>
      <p className="mb-2 text-xs text-ink-dim">{tx('Adres, ad, geçmiş ve kasa içeriği girmez. Hiçbir yere gönderilmez; okuyup siz paylaşırsınız.')}</p>
      {notes && (
        <Switch
          label={tx('Beklenmedik kapanmaları not et')}
          description={tx('Yalnız bu bilgisayarda, en çok 12 not: ne zaman, hangi sürümde, hangi parça durdu. Sayfa adı ve adresi yazılmaz.')}
          checked={notes[0]}
          onChange={(on) => void bridge.healthNotesKeep(on).then(count, complain)}
        />
      )}
      <label className="mt-1 mb-2 block text-[13px]">
        {tx('Ne yapınca oluyor? (isteğe bağlı)')}
        <textarea
          rows={3}
          maxLength={2000}
          className={`${inputClass} mt-1 !h-auto resize-y py-1.5`}
          value={steps}
          onChange={(e) => {
            setSteps(e.target.value);
            // What was read is no longer what would be saved.
            setText('');
          }}
        />
        <span className="mt-1 block text-xs text-ink-faint">{tx('Her adım bir satır. Adres, e-posta, uzun sayı ve tırnak içindeki yazılar rapordan çıkarılır.')}</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void bridge.healthReport(recentFaults(), steps).then(setText, complain)}>{tx('Raporu göster')}</Button>
        {text && (
          <Button
            variant="primary"
            onClick={() => void bridge.healthReportSave(recentFaults(), steps).then((path) => path && useUI.getState().showToast(tx('Rapor kaydedildi: {0}', path)), complain)}
          >
            {tx('Dosyaya kaydet')}
          </Button>
        )}
        {!!notes?.[1] && (
          <Button onClick={() => void bridge.healthNotesClear().then(() => (setText(''), count()), complain)}>{tx('Notları sil ({0})', notes[1])}</Button>
        )}
      </div>
      {text && (
        <pre data-testid="report" className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-ground p-3 font-mono text-xs">
          {text}
        </pre>
      )}
    </Section>
  );
}

export default function HealthPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      if (!document.hidden) {
        try {
          const next = await bridge.healthSnapshot();
          if (alive) setHealth(next);
        } catch (e) {
          complain(e);
          return;
        }
      }
      if (alive) timer = setTimeout(() => void look(), EVERY_MS);
    };
    void look();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [turn]);

  const total = (of: (p: HealthProcess) => number) => health?.processes.reduce((sum, p) => sum + of(p), 0) ?? 0;

  return (
    <main data-testid="health" className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <header>
          <h1 className="text-[1.75rem] font-semibold tracking-tight">{tx('Sistem Durumu')}</h1>
          <p data-testid="health-total" className="text-xs tabular-nums text-ink-dim">
            {health ? tx('Toplam: {0}', usage(total((p) => p.memory), total((p) => p.cpu))) : tx('ölçülüyor')}
          </p>
        </header>
        <Tabs health={health} />
        <Engine health={health} />
        <Agents health={health} stopped={() => setTurn((n) => n + 1)} />
        <Addons />
        <Report />
      </div>
    </main>
  );
}
