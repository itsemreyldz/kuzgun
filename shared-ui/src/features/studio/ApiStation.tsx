// Write one HTTP request, send it, read the answer.

import { useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { useUI } from '../../store';
import { Button, inputClass } from '../../components/ui';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

type Answer = Awaited<ReturnType<typeof bridge.studioRequest>>;

/** `Name: value` lines. */
export const headerLines = (text: string): [string, string][] =>
  text
    .split('\n')
    .map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()] as [string, string])
    .filter(([name], i) => name && text.split('\n')[i]!.includes(':'));

export const pretty = (body: string) => {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};

export default function ApiStation() {
  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('');
  const [headers, setHeaders] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);

  const send = async () => {
    setBusy(true);
    setAnswer(null);
    try {
      setAnswer(await bridge.studioRequest({ method, url: url.trim(), headers: headerLines(headers), body: method === 'GET' || method === 'HEAD' ? '' : body }));
    } catch (e) {
      const err = toCmdError(e);
      useUI.getState().showToast(errorText(err.code, err.message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (url.trim() && !busy) void send();
      }}
    >
      <div className="flex gap-2">
        <select aria-label={tx('Yöntem')} value={method} onChange={(e) => setMethod(e.target.value)} className={`${inputClass} w-32`}>
          {METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input aria-label={tx('İstek adresi')} placeholder="https://api.example.com/v1" value={url} onChange={(e) => setUrl(e.target.value)} className={`${inputClass} flex-1 font-mono`} />
        <Button type="submit" variant="primary" disabled={busy || !url.trim()}>
          {tx('Gönder')}
        </Button>
      </div>
      <textarea aria-label={tx('Başlıklar')} placeholder={tx('Her satıra bir başlık: Ad: değer')} value={headers} onChange={(e) => setHeaders(e.target.value)} className={`${inputClass} h-20 py-2 font-mono`} />
      {method !== 'GET' && method !== 'HEAD' && <textarea aria-label={tx('Gövde')} placeholder={tx('Gövde')} value={body} onChange={(e) => setBody(e.target.value)} className={`${inputClass} h-32 py-2 font-mono`} />}
      <p className="text-xs text-ink-dim">{tx('Çerez gönderilmez, yönlendirme izlenmez.')}</p>
      {answer && (
        <div data-testid="api-answer" className="space-y-1">
          <p className="telemetry">{`${answer.status} · ${answer.millis} ms`}</p>
          <details>
            <summary className="cursor-pointer text-xs text-ink-dim">{tx('Yanıt başlıkları')}</summary>
            <pre className="overflow-auto text-xs">{answer.headers.map(([n, v]) => `${n}: ${v}`).join('\n')}</pre>
          </details>
          <pre className="max-h-[50vh] overflow-auto rounded-md border border-line p-3 text-xs whitespace-pre-wrap">{pretty(answer.body)}</pre>
          {answer.truncated && <p className="text-xs text-warn">{tx('Yanıt 2 MB’de kesildi.')}</p>}
        </div>
      )}
    </form>
  );
}
