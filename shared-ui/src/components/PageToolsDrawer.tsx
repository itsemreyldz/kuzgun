// Tools for the page in front of the user: reading aids, a clean PDF and what is
// remembered for this site. The panel sits beside the page, so every change is
// visible at once.

import { useEffect, useState } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import type { SitePrefs } from '../lib/types';
import { Button, Drawer, inputClass, Switch } from './ui';

const FONT_SIZES = [
  [0, 'Sitenin kendi boyutu'],
  [90, '%90'],
  [110, '%110'],
  [125, '%125'],
  [150, '%150'],
] as const;
const FONTS = [
  ['', 'Sitenin kendi yazısı'],
  ['sans', 'Sade'],
  ['serif', 'Kitap'],
  ['mono', 'Eşit aralıklı'],
] as const;
const SPEEDS = [
  [0, 'Oynatıcının ayarı'],
  [75, '0,75×'],
  [125, '1,25×'],
  [150, '1,5×'],
  [175, '1,75×'],
  [200, '2×'],
] as const;
const QUALITIES = [
  ['', 'Otomatik'],
  ['hd1080', '1080p'],
  ['hd720', '720p'],
  ['large', '480p'],
] as const;

export default function PageToolsDrawer() {
  const tab = useUI(activeTab);
  const modes = useUI((s) => (tab ? s.pageModes[tab.id] : undefined)) ?? {};
  const sites = useUI((s) => s.vault?.data.sites);
  const [prefs, setPrefs] = useState<SitePrefs | null>(null);
  const [term, setTerm] = useState('');
  const web = !!tab?.url && /^https?:/.test(tab.url) && !tab.error;
  const url = web ? tab.url : '';

  // Re-read after any change to the stored preferences (also from the right-click menu).
  useEffect(() => {
    setPrefs(null);
    if (!url) return;
    let current = true;
    void bridge.sitePrefs(url).then(
      (p) => current && setPrefs(p),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [url, sites]);

  const toast = (message: string) => useUI.setState({ toast: message });
  const report = (e: unknown) => toast(toCmdError(e).message);
  const mode = useUI.getState().setPageMode;

  const save = async (patch: Partial<SitePrefs>) => {
    if (!prefs) return;
    try {
      const vault = await bridge.sitePrefsSet(url, { ...prefs, ...patch });
      useUI.setState({ vault });
      setPrefs({ ...prefs, ...patch });
    } catch (e) {
      report(e);
    }
  };

  const savePdf = async () => {
    if (!tab) return;
    try {
      const path = await bridge.paneSavePdf(tab.id, tab.title);
      if (path) toast(`PDF kaydedildi: ${path}`);
    } catch (e) {
      report(e);
    }
  };

  const markSelection = async () => {
    if (!tab) return;
    try {
      const marked = await bridge.paneTool<boolean>(tab.id, 'markSelection');
      toast(marked ? 'Satır işaretlendi.' : 'Önce sayfada bir metin seçin.');
    } catch (e) {
      report(e);
    }
  };

  const select = <T extends string | number>(label: string, value: T, options: readonly (readonly [T, string])[], pick: (v: string) => void) => (
    <label className="flex min-h-11 items-center justify-between gap-3 text-[13px] font-medium">
      {label}
      <select value={value} onChange={(e) => pick(e.target.value)} className={`${inputClass} !w-44`}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  const group = 'divide-y divide-line px-4';
  const heading = 'telemetry px-4 pt-4 pb-1 text-ink-faint';
  return (
    <Drawer title="Sayfa araçları" onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {!web || !tab ? (
          <p className="px-4 pt-4 text-[13px] text-ink-dim">Bu araçlar açık bir web sayfasında çalışır.</p>
        ) : (
          <>
            <h3 className={heading}>OKUMA</h3>
            <div className={group}>
              <Switch label="İçindekiler" description="Sayfanın başlıklarını solda tıklanabilir liste yapar" checked={!!modes.contents} onChange={(v) => void mode('contents', v)} />
              <Switch label="Okuma perdesi" description="İmlecin durduğu paragraf aydınlık kalır" checked={!!modes.ruler} onChange={(v) => void mode('ruler', v)} />
              <Switch label="Sinema perdesi" description="Videonun dışındaki her yeri karartır" checked={!!modes.cinema} onChange={(v) => void mode('cinema', v)} />
              <Switch label="Kaydırma çizgileri" description="Başlıkların ve aramanın yerini sağ kenarda gösterir" checked={!!modes.radar} onChange={(v) => void mode('radar', v, term)} />
              <form
                className="flex items-center gap-2 py-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void mode('radar', true, term);
                }}
              >
                <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Sayfada ara" aria-label="Sayfada aranacak sözcük" className={inputClass} />
                <Button type="submit">Göster</Button>
              </form>
              <div className="flex min-h-11 items-center justify-between gap-2">
                <Button onClick={() => void markSelection()}>Seçili satırı işaretle</Button>
                <Button onClick={() => void savePdf()}>Temiz PDF kaydet</Button>
              </div>
            </div>

            <h3 className={heading}>BU SİTE İÇİN</h3>
            {tab.isPrivate ? (
              <p className="px-4 text-xs text-ink-dim">Gizli sekmede site tercihleri kaydedilmez.</p>
            ) : (
              prefs && (
                <>
                  <div className={group}>
                    {select('Yazı boyutu', prefs.font_scale, FONT_SIZES, (v) => void save({ font_scale: Number(v) }))}
                    {select('Yazı tipi', prefs.font, FONTS, (v) => void save({ font: v as SitePrefs['font'] }))}
                    {select('Video hızı', prefs.video_speed, SPEEDS, (v) => void save({ video_speed: Number(v) }))}
                    {select('Video kalitesi (YouTube)', prefs.video_quality, QUALITIES, (v) => void save({ video_quality: v }))}
                  </div>

                  <h3 className={heading}>GİZLENEN ÖĞELER</h3>
                  {prefs.hidden.length === 0 ? (
                    <p className="px-4 text-xs text-ink-dim">Sayfadaki bir kutuya sağ tıklayıp "Bu öğeyi kalıcı gizle" deyin.</p>
                  ) : (
                    <ul className={group}>
                      {prefs.hidden.map((selector, i) => (
                        <li key={selector} className="flex min-h-11 items-center justify-between gap-3">
                          <span className="min-w-0 truncate font-mono text-xs text-ink-dim" title={selector}>
                            {selector}
                          </span>
                          <Button aria-label={`${i + 1}. gizli öğeyi geri getir`} onClick={() => void save({ hidden: prefs.hidden.filter((s) => s !== selector) })}>
                            Geri getir
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
