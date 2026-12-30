// Say what should be done; watch the steps; answer the questions; keep the result.

import { useEffect, useRef, useState } from 'react';
import { tx } from '../../lib/lang';
import { toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { useUI } from '../../store';
import { Button, inputClass } from '../../components/ui';
import { isPassing } from '../../lib/keeping';
import { addToBoard } from '../canvas/add';
import { runAgent, type Table } from './agent';
import ApprovalCard, { useApproval } from './ApprovalCard';
import { askModel, lookInto, openAndWait, readableTabs } from './hands';

const say = (message: string) => useUI.getState().showToast(message);
export const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

function Result({ table, passing }: { table: Table; passing: boolean }) {
  const keep = () => addToBoard('table', { title: table.title, rows: table.rows }).then((board) => say(tx('Tablo "{0}" panosuna eklendi.', board)), complain);
  const copy = () => useUI.getState().copyText(table.rows.map((r) => r.join('\t')).join('\n'), tx('Panoya kopyalandı.'));
  return (
    <div className="border-b border-line px-4 py-2">
      <p className="text-[13px] font-medium">{table.title}</p>
      <div className="max-h-56 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i} className="border-b border-line align-top">
                {row.map((cell, j) => (
                  <td key={j} className={`py-1 pr-2 ${i === 0 ? 'font-semibold' : ''}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex gap-2">
        {!passing && <Button onClick={() => void keep()}>{tx('Tuvale ekle')}</Button>}
        <Button onClick={() => void copy()}>{tx('Kopyala')}</Button>
      </div>
    </div>
  );
}

export default function AgentTab() {
  const [job, setJob] = useState('');
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [answer, setAnswer] = useState('');
  // Read from a private tab: the table may be copied, but nothing keeps it.
  const [passing, setPassing] = useState(false);
  const stop = useRef(false);
  const { pending, approve, refuse } = useApproval();

  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  const run = async () => {
    stop.current = false;
    setBusy(true);
    setSteps([]);
    setTables([]);
    setPassing(isPassing(useUI.getState()));
    setAnswer('');
    try {
      const text = await runAgent(job.trim(), readableTabs(), {
        ask: askModel,
        page: lookInto,
        open: openAndWait,
        approve,
        step: (line) => setSteps((all) => [...all, line]),
        table: (table) => setTables((all) => [...all, table]),
        stopped: () => stop.current,
      });
      setAnswer(text);
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-4">
      <form
        className="space-y-2 px-4 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (job.trim() && !busy) void run();
        }}
      >
        <label className="block text-[13px] font-medium">
          {tx('Ne yapılsın?')}
          <textarea
            value={job}
            onChange={(e) => setJob(e.target.value)}
            maxLength={2000}
            placeholder={tx('Açık sekmelerdeki fiyatları bir tabloda topla')}
            className={`${inputClass} mt-1 h-20 resize-y py-2`}
          />
        </label>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={busy || !job.trim()}>
            {tx('Başlat')}
          </Button>
          {busy && (
            <Button
              onClick={() => {
                stop.current = true;
                refuse();
              }}
            >
              {tx('Durdur')}
            </Button>
          )}
        </div>
        <p className="text-xs text-ink-dim">
          {tx('Yerel modelinizle çalışır. Okumak serbesttir; basmak, yazmak ve adres açmak her seferinde onayınızı ister.')}{' '}
          {tx('Parola ve kart kutularını göremez.')}
        </p>
      </form>

      {steps.length > 0 && (
        <ol aria-label={tx('Yapılanlar')} className="mt-3 list-decimal space-y-0.5 border-t border-line py-2 pr-4 pl-8 text-xs text-ink-dim">
          {steps.map((line, i) => (
            <li key={i} className="break-words">
              {line}
            </li>
          ))}
        </ol>
      )}
      {pending && <ApprovalCard request={pending.request} answer={pending.answer} />}
      {busy && !pending && <p role="status" className="px-4 py-2 text-xs text-ink-dim">{tx('Model düşünüyor…')}</p>}
      {answer && <p data-testid="agent-answer" className="border-t border-line px-4 py-3 text-[13px] whitespace-pre-wrap">{answer}</p>}
      {tables.map((table, i) => (
        <Result key={i} table={table} passing={passing} />
      ))}
    </div>
  );
}
