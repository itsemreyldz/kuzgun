// What the user writes for one site: plain focus, always dark, own CSS and JS.
// Part of the page tools panel, so the effect is visible beside it.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import type { SitePrefs } from '../../lib/types';
import { Button, inputClass, Switch } from '../../components/ui';

const area = `${inputClass} h-28 resize-y py-2 font-mono !text-xs`;

export default function RuleStudio({ url, prefs, save }: { url: string; prefs: SitePrefs; save: (patch: Partial<SitePrefs>) => Promise<void> }) {
  const [ready, setReady] = useState(false);
  const [css, setCss] = useState(prefs.css);
  const [js, setJs] = useState(prefs.js);
  const changed = css !== prefs.css || js !== prefs.js;

  // Another site, or a change made elsewhere: show what is stored.
  useEffect(() => {
    setCss(prefs.css);
    setJs(prefs.js);
  }, [prefs.host, prefs.css, prefs.js]);

  useEffect(() => {
    let current = true;
    void bridge.focusReady(url).then(
      (yes) => current && setReady(yes),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [url]);

  return (
    <>
      <h3 className="telemetry px-4 pt-4 pb-1 text-ink-faint">{tx('KURAL STÜDYOSU')}</h3>
      <div className="divide-y divide-line px-4">
        <Switch
          label={tx('Sade odak')}
          description={ready ? tx('Akışı, önerileri ve gündem kutularını gizler') : tx('Bu site için hazır odak kuralı yok')}
          checked={prefs.focus}
          disabled={!ready && !prefs.focus}
          onChange={(focus) => void save({ focus })}
        />
        <Switch label={tx('Her zaman koyu')} description={tx('Site her açılışta koyu çizilir')} checked={prefs.dark} onChange={(dark) => void save({ dark })} />
        <form
          className="flex flex-col gap-2 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ css, js });
          }}
        >
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            {tx('Kendi CSS’iniz')}
            <textarea value={css} onChange={(e) => setCss(e.target.value)} spellCheck={false} placeholder="header { display: none }" className={area} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            {tx('Kendi JavaScript’iniz')}
            <textarea value={js} onChange={(e) => setJs(e.target.value)} spellCheck={false} className={area} />
          </label>
          <p className="text-xs text-warn">
            {tx('Bu kod sitenin yetkisiyle çalışır: yazdığınız parolaları da görebilir. Ne yaptığını bilmediğiniz kodu yapıştırmayın.')}
          </p>
          <p className="text-xs text-ink-dim">{tx('Sayfa her yüklendiğinde bir kez çalışır; değişiklik sayfayı yenileyince görünür.')}</p>
          <Button type="submit" disabled={!changed}>
            {tx('Kuralları kaydet')}
          </Button>
        </form>
      </div>
    </>
  );
}
