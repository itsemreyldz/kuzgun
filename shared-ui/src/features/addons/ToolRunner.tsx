// One installed tool: its boxes, a button, and what it answered.

import { useState, type FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import type { SdkField, SdkMeta } from './sdkTypes';
import { useWebTab } from './state';

const BOX = 'w-full rounded border border-line bg-surface px-2 py-1.5 text-sm text-ink';

function Box({ field, value, onChange }: { field: SdkField; value: string; onChange: (v: string) => void }) {
  if (field.kind === 'choice' || field.kind === 'long') {
    return (
      <label className="flex flex-col gap-1 text-xs text-ink-dim">
        {field.label}
        {field.kind === 'long' ? (
          <textarea className={BOX} rows={5} value={value} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <select className={BOX} value={value} onChange={(e) => onChange(e.target.value)}>
            {field.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        )}
      </label>
    );
  }
  return <Field label={field.label} inputMode={field.kind === 'number' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function ToolRunner({ tool }: { tool: SdkMeta }) {
  const tab = useWebTab();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(tool.fields.map((f) => [f.id, f.value || (f.kind === 'choice' ? (f.options[0] ?? '') : '')])),
  );
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsPage = tool.reads.includes('page');

  const run = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setAnswer(await bridge.sdkRun(tool.id, values, needsPage ? (tab?.id ?? null) : null));
    } catch (err) {
      const failed = toCmdError(err);
      setAnswer(null);
      setError(failed.code === 'tool_error' ? tx('Araç hata verdi: {0}', failed.message) : errorText(failed.code, failed.message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={run} className="space-y-2" aria-label={tool.name}>
      {tool.fields.map((field) => (
        <Box key={field.id} field={field} value={values[field.id] ?? ''} onChange={(v) => setValues({ ...values, [field.id]: v })} />
      ))}
      {needsPage && <p className="text-xs text-ink-dim">{tab ? tx('Bu araç açık sayfanın yazısını okur.') : tx('Önce bir web sayfası açın.')}</p>}
      <Button type="submit" variant="primary" className="w-full" disabled={busy || (needsPage && !tab)}>
        {tx('Çalıştır')}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      )}
      {answer !== null && (
        <>
          <pre data-testid="tool-answer" className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-line p-2 font-mono text-xs">
            {answer}
          </pre>
          <Button onClick={() => void navigator.clipboard.writeText(answer).then(() => useUI.getState().showToast(tx('Kopyalandı.')))}>{tx('Kopyala')}</Button>
        </>
      )}
    </form>
  );
}
