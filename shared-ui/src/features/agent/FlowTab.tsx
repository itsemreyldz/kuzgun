// Build a workflow by arranging steps (drag, or the arrows), keep it and run it.

import { useEffect, useRef, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import type { Step, StepKind, Workflow } from '../../lib/types';
import { Button, IconButton, inputClass } from '../../components/ui';
import { isPassing, NOT_KEPT } from '../../lib/keeping';
import { useUI } from '../../store';
import { addToBoard } from '../canvas/add';
import { newId } from '../canvas/model';
import { complain } from './AgentTab';
import ApprovalCard, { useApproval } from './ApprovalCard';
import { KINDS, MAX_STEPS, runFlow } from './flow';
import { askModel, lookInto, openAndWait, readableTabs, settle } from './hands';

const empty = (): Workflow => ({ id: newId(), name: '', steps: [] });
const move = (steps: Step[], from: number, to: number) => {
  const next = [...steps];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

function StepRow({ step, index, count, change, reorder, drop }: {
  step: Step;
  index: number;
  count: number;
  change: (patch: Partial<Step>) => void;
  reorder: (from: number, to: number) => void;
  drop: () => void;
}) {
  const info = KINDS.find((k) => k.kind === step.kind)!;
  const name = tx(info.name);
  return (
    <li
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', String(index))}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData('text/plain'));
        if (Number.isInteger(from) && from !== index) reorder(from, index);
      }}
      className="cursor-grab rounded-md border border-line p-2"
    >
      <div className="flex items-center gap-1">
        <span className="telemetry w-5 text-ink-dim">{index + 1}</span>
        <select aria-label={tx('{0}. adımın türü', index + 1)} value={step.kind} onChange={(e) => change({ kind: e.target.value as StepKind, value: '', extra: '' })} className={`${inputClass} min-w-0 flex-1`}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {tx(k.name)}
            </option>
          ))}
        </select>
        <IconButton label={tx('Yukarı taşı')} disabled={index === 0} onClick={() => reorder(index, index - 1)}>
          ↑
        </IconButton>
        <IconButton label={tx('Aşağı taşı')} disabled={index === count - 1} onClick={() => reorder(index, index + 1)}>
          ↓
        </IconButton>
        <IconButton label={tx('{0}. adımı sil: {1}', index + 1, name)} onClick={drop}>
          ×
        </IconButton>
      </div>
      {info.field && <input aria-label={tx(info.field)} placeholder={tx(info.field)} value={step.value} maxLength={2000} onChange={(e) => change({ value: e.target.value })} className={`${inputClass} mt-1`} />}
      {step.kind === 'fill' && <input aria-label={tx('Yazılacak metin')} placeholder={tx('Yazılacak metin')} value={step.extra} maxLength={2000} onChange={(e) => change({ extra: e.target.value })} className={`${inputClass} mt-1`} />}
    </li>
  );
}

export default function FlowTab() {
  const [saved, setSaved] = useState<Workflow[]>([]);
  const [flow, setFlow] = useState<Workflow>(empty);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const [result, setResult] = useState('');
  const stop = useRef(false);
  const { pending, approve, refuse } = useApproval();

  const reload = () => bridge.workflowsList().then(setSaved, complain);
  useEffect(() => {
    void reload();
    return () => {
      stop.current = true;
    };
  }, []);

  const steps = (next: Step[]) => setFlow((f) => ({ ...f, steps: next }));
  const save = () => bridge.workflowSave(flow).then(reload, complain);
  const remove = () => bridge.workflowRemove(flow.id).then(() => (setFlow(empty()), reload()), complain);

  const run = async () => {
    stop.current = false;
    setBusy(true);
    setDone([]);
    setResult('');
    // What was read from a private tab is written down by no step of the flow.
    const passing = isPassing(useUI.getState());
    try {
      const text = await runFlow(flow, readableTabs(), {
        ask: askModel,
        page: lookInto,
        open: openAndWait,
        settle: async (pane) => void (await settle(pane)),
        note: async (title, text) => {
          if (passing) throw new Error(tx(NOT_KEPT));
          await addToBoard('note', { title, text });
        },
        approve,
        step: (line) => setDone((all) => [...all, line]),
        stopped: () => stop.current,
      });
      setResult(text || tx('Akış bitti.'));
    } catch (e) {
      if (e instanceof Error) setResult(e.message);
      else complain(e);
    } finally {
      setBusy(false);
    }
  };

  const kept = saved.some((f) => f.id === flow.id);
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pt-3 pb-4">
      <select aria-label={tx('Kayıtlı akışlar')} value={kept ? flow.id : ''} onChange={(e) => setFlow(saved.find((f) => f.id === e.target.value) ?? empty())} className={inputClass}>
        <option value="">{tx('Yeni akış')}</option>
        {saved.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <input aria-label={tx('Akışın adı')} placeholder={tx('Akışın adı')} value={flow.name} maxLength={80} onChange={(e) => setFlow({ ...flow, name: e.target.value })} className={inputClass} />
      <ol aria-label={tx('Adımlar')} className="space-y-1">
        {flow.steps.map((step, i) => (
          <StepRow
            key={i}
            step={step}
            index={i}
            count={flow.steps.length}
            change={(patch) => steps(flow.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)))}
            reorder={(from, to) => steps(move(flow.steps, from, to))}
            drop={() => steps(flow.steps.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button disabled={flow.steps.length >= MAX_STEPS} onClick={() => steps([...flow.steps, { kind: 'read', value: '', extra: '' }])}>
          {tx('Adım ekle')}
        </Button>
        <Button disabled={!flow.name.trim() || !flow.steps.length} onClick={() => void save()}>
          {tx('Kaydet')}
        </Button>
        <Button variant="primary" disabled={busy || !flow.steps.length} onClick={() => void run()}>
          {tx('Çalıştır')}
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
        {kept && <Button onClick={() => void remove()}>{tx('Sil')}</Button>}
      </div>
      {done.length > 0 && (
        <ul aria-label={tx('Yapılanlar')} className="text-xs text-ink-dim">
          {done.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {pending && <ApprovalCard request={pending.request} answer={pending.answer} />}
      {result && <p data-testid="flow-result" className="border-t border-line pt-2 text-[13px] whitespace-pre-wrap">{result}</p>}
    </div>
  );
}
