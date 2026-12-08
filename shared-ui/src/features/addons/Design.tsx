// The designer tool: the page's type and colours, and a picture to measure on.

import { lazy, Suspense, useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { Button } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { useWebTab } from './state';

const PictureTool = lazy(() => import('./PictureTool'));

interface Found {
  width: number;
  fonts: { key: string; uses: number }[];
  colors: { key: string; uses: number }[];
}

export default function Design() {
  const tab = useWebTab();
  const [found, setFound] = useState<Found | null>(null);
  const [picture, setPicture] = useState<{ png: string; width: number } | null>(null);
  useEffect(() => setFound(null), [tab?.url]);

  const read = async () => (await bridge.addonRead(tab!.id, 'design')) as Found;
  const shoot = async () => {
    const { width } = await read();
    await panes.whenShown();
    setPicture({ png: await bridge.paneScreenshot(tab!.id, false), width });
  };
  const copy = (text: string) => void useUI.getState().copyText(text, tx('Panoya kopyalandı.'));
  const list = (title: string, items: Found['fonts'], swatch: boolean) => (
    <section className="space-y-1">
      <h3 className="telemetry text-ink-faint">{title}</h3>
      <ul aria-label={title} className="space-y-0.5">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-2 text-xs">
            {swatch && <span aria-hidden className="h-4 w-4 shrink-0 rounded border border-line" style={{ background: item.key }} />}
            <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono hover:text-accent" onClick={() => copy(item.key)}>
              {item.key}
            </button>
            <span className="text-ink-faint">{item.uses}</span>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!tab} onClick={() => void read().then(setFound, complain)}>
          {tx('Yazı ve renkleri oku')}
        </Button>
        <Button disabled={!tab} onClick={() => void shoot().catch(complain)}>
          {tx('Görüntüde ölç ve renk al')}
        </Button>
      </div>
      {found && (
        <>
          {list(tx('YAZI TİPLERİ'), found.fonts, false)}
          {list(tx('RENKLER'), found.colors, true)}
        </>
      )}
      {picture && (
        <Suspense fallback={null}>
          <PictureTool png={picture.png} pageWidth={picture.width} onClose={() => setPicture(null)} />
        </Suspense>
      )}
    </div>
  );
}
