// Topics to look into while away, and the reports that came of it.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import type { Report, Topic } from '../../lib/types';
import { useUI } from '../../store';
import { Button, inputClass, Switch } from '../../components/ui';
import { newId } from '../canvas/model';
import { complain } from './AgentTab';

const blank = (): Topic => ({ id: newId(), name: '', question: '', sources: [], enabled: true, last_run_ms: 0 });

function ReportCard({ report, remove }: { report: Report; remove: () => void }) {
  const open = (url: string) => useUI.getState().newTab({ url });
  return (
    <article className="border-t border-line pt-2">
      <h3 className="text-[13px] font-semibold">
        {report.name} <span className="font-normal text-ink-dim">{new Date(report.made_ms).toLocaleString()}</span>
      </h3>
      <p className="mt-1 text-[13px] whitespace-pre-wrap">{report.text}</p>
      <p className="telemetry mt-2 text-ink-dim">{tx('KAYNAKLAR')}</p>
      <ol className="text-xs">
        {report.sources.map((s, i) => (
          <li key={s.url}>
            [{i + 1}]{' '}
            <button type="button" className="cursor-pointer text-left text-accent underline" onClick={() => open(s.url)}>
              {s.title}
            </button>
          </li>
        ))}
      </ol>
      <Button variant="quiet" onClick={remove}>
        {tx('Raporu sil')}
      </Button>
    </article>
  );
}

export default function ResearchTab() {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [editing, setEditing] = useState<Topic | null>(null);
  const [sources, setSources] = useState('');
  const [running, setRunning] = useState('');

  const reload = () =>
    bridge.researchList().then((desk) => {
      setTopics(desk.topics);
      setReports(desk.reports);
      void bridge.researchSeen().catch(complain);
    }, complain);

  useEffect(() => {
    void reload();
    const listening = bridge.onResearch(() => void reload());
    return () => void listening.then((stop) => stop());
  }, []);

  const edit = (topic: Topic) => {
    setEditing(topic);
    setSources(topic.sources.join('\n'));
  };
  const save = (topic: Topic) => bridge.researchSave(topic).then(() => (setEditing(null), reload()), complain);
  const run = async (id: string) => {
    setRunning(id);
    try {
      await bridge.researchRun(id);
      await reload();
    } catch (e) {
      complain(e);
    } finally {
      setRunning('');
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pt-3 pb-4">
      <p className="text-xs text-ink-dim">
        {tx('KUZGUN açık ve bilgisayar boştayken, verdiğiniz adresleri günde bir okur.')} {tx('Raporu yerel modeliniz yazar.')}
      </p>
      <ul aria-label={tx('Konular')} className="space-y-1">
        {topics.map((t) => (
          <li key={t.id} className="rounded-md border border-line p-2">
            <Switch label={t.name} description={t.question} checked={t.enabled} onChange={(enabled) => void save({ ...t, enabled })} />
            <Button disabled={!!running} onClick={() => void run(t.id)}>
              {running === t.id ? tx('Okunuyor…') : tx('Şimdi araştır')}
            </Button>
            <Button variant="quiet" onClick={() => edit(t)}>
              {tx('Düzenle')}
            </Button>
          </li>
        ))}
      </ul>

      {editing ? (
        <form
          className="space-y-2 rounded-md border border-line p-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ ...editing, sources: sources.split('\n') });
          }}
        >
          <input aria-label={tx('Konunun adı')} placeholder={tx('Konunun adı')} value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={inputClass} />
          <textarea aria-label={tx('Soru')} placeholder={tx('Soru')} value={editing.question} maxLength={1000} onChange={(e) => setEditing({ ...editing, question: e.target.value })} className={`${inputClass} h-16 py-2`} />
          <textarea aria-label={tx('Kaynak adresleri')} placeholder={tx('Her satıra bir sayfa veya haber akışı (en çok 5)')} value={sources} onChange={(e) => setSources(e.target.value)} className={`${inputClass} h-24 py-2 font-mono`} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary">
              {tx('Kaydet')}
            </Button>
            <Button onClick={() => setEditing(null)}>{tx('Vazgeç')}</Button>
            {topics.some((t) => t.id === editing.id) && (
              <Button onClick={() => void bridge.researchRemove(editing.id).then(() => (setEditing(null), reload()), complain)}>{tx('Sil')}</Button>
            )}
          </div>
        </form>
      ) : (
        <Button onClick={() => edit(blank())}>{tx('Konu ekle')}</Button>
      )}

      {reports.map((r) => (
        <ReportCard key={r.id} report={r} remove={() => void bridge.researchReportRemove(r.id).then(reload, complain)} />
      ))}
    </div>
  );
}
