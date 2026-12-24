// Every shared component in every state it has, in any theme. Not part of the application:
// `node scripts/component-catalogue.mjs <file>` makes one page of it that opens without a server.
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import * as icons from '../src/components/icons';
import { Monogram } from '../src/components/Monogram';
import { Button, Empty, Field, IconButton, inputClass, Kbd, Switch } from '../src/components/ui';
import { ToolIcon } from '../src/features/draw/ToolIcon';
import type { DarkPreset, LightPreset, Theme } from '../src/lib/types';
import { applyTheme, DEFAULT_THEME } from '../src/lib/theme';
import { looksOf } from '../src/lib/themes';
import '../src/index.css';

const check = 'h-4 w-4 accent-[var(--kz-accent)]';

const Part = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <section className="border-t border-line py-7">
    <h2 className="kz-section-title text-base font-semibold">{title}</h2>
    {note && <p className="mt-1 max-w-[68ch] text-[13px] text-ink-dim">{note}</p>}
    <div className="mt-4">{children}</div>
  </section>
);
const Row = ({ children }: { children: ReactNode }) => <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-4">{children}</div>;
/** `show` holds a state that otherwise needs a pointer or the keyboard. */
const State = ({ name, show, children }: { name: string; show?: string; children: ReactNode }) => (
  <div data-hold={show} className="flex flex-col items-start gap-1.5">
    {children}
    <span className="text-xs text-ink-dim">{name}</span>
  </div>
);
const HELD: [string, string | undefined][] = [['normal', undefined], ['üzerinde', 'hover'], ['basılı', 'active'], ['odakta', 'focus-visible']];

function Buttons() {
  return (
    <Part title="Düğmeler" note="Bir yüzeyde en fazla bir ana düğme. Tehlikeli eylem yalnız geri alınamayan işte kullanılır.">
      {(['primary', 'secondary', 'quiet', 'danger'] as const).map((variant, i) => (
        <Row key={variant}>
          <span className="w-20 text-[13px]">{['Ana', 'İkincil', 'Sessiz', 'Tehlikeli'][i]}</span>
          {HELD.map(([name, show]) => <State key={name} name={name} show={show}><Button variant={variant}>Kaydet</Button></State>)}
          <State name="devre dışı"><Button variant={variant} disabled>Kaydet</Button></State>
          <State name="çalışıyor"><Button variant={variant} disabled aria-busy="true"><icons.RefreshIcon width={14} height={14} />Kaydediliyor…</Button></State>
        </Row>
      ))}
      <Row>
        <span className="w-20 text-[13px]">İkonlu</span>
        {HELD.map(([name, show]) => <State key={name} name={name} show={show}><IconButton label="Yer imi"><icons.StarIcon width={17} height={17} /></IconButton></State>)}
        <State name="seçili"><IconButton label="Yer imi" pressed><icons.StarIcon width={17} height={17} /></IconButton></State>
        <State name="devre dışı"><IconButton label="Yer imi" disabled><icons.StarIcon width={17} height={17} /></IconButton></State>
      </Row>
    </Part>
  );
}

function Inputs() {
  const [on, setOn] = useState(true);
  return (
    <Part title="Giriş alanları" note="Etiket her zaman görünür. Hata, alanın altında ne yapılacağını söyler.">
      <div className="grid max-w-4xl grid-cols-3 gap-5">
        <Field label="Boş" placeholder="ornek.com" />
        <Field label="Dolu" defaultValue="Araştırma" hint="İpucu burada durur." />
        <div data-hold="focus-visible focus"><Field label="Odakta" defaultValue="Araştırma" /></div>
        <Field label="Hatalı" defaultValue="a" error="En az 12 karakter yazın." />
        <Field label="Salt okunur" defaultValue="C:\Belgeler" readOnly />
        <Field label="Devre dışı" defaultValue="Kapalı" disabled />
        <Field label="Parola" type="password" defaultValue="parola-ornek" />
        <Field label="Arama" type="search" defaultValue="likya" />
        <Field label="Sayı" type="number" defaultValue={15} />
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">Seçim kutusu<select className={inputClass}><option>15 dakika</option><option>1 saat</option></select></label>
        <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-medium">Çok satır<textarea rows={2} className={`${inputClass} py-2 font-normal`} defaultValue="Birden çok satır yazılabilir." /></label>
      </div>
      <div className="mt-6 max-w-xl">
        <Switch checked={on} onChange={setOn} label="Anahtar" description="Açıklaması olan bir ayar. Tıklayınca hemen uygulanır." />
        <Switch checked={false} onChange={() => {}} label="Kapalı anahtar" />
        <Switch checked onChange={() => {}} label="Değiştirilemeyen anahtar" disabled />
      </div>
      <Row>
        <State name="onay kutusu"><input type="checkbox" className={check} aria-label="Boş" /></State>
        <State name="seçili"><input type="checkbox" className={check} aria-label="Seçili" defaultChecked /></State>
        <State name="devre dışı"><input type="checkbox" className={check} aria-label="Kapalı" disabled /></State>
        <State name="radyo"><input type="radio" name="r" className={check} aria-label="Bir" /></State>
        <State name="seçili"><input type="radio" name="r" className={check} aria-label="İki" defaultChecked /></State>
        <State name="kaydırıcı"><input type="range" className="w-40 accent-[var(--kz-accent)]" aria-label="Ses" defaultValue={60} /></State>
        <State name="renk"><input type="color" className="h-7 w-10 cursor-pointer rounded border border-line bg-transparent p-0" aria-label="Renk" defaultValue="#345fe5" /></State>
        <State name="renk örnekleri"><span className="flex gap-2">{['#e5484d', '#30a46c', '#3e63dd'].map((c, i) => <button key={c} type="button" aria-label={c} aria-pressed={i === 1} className="kz-colour" style={{ backgroundColor: c }} />)}</span></State>
      </Row>
    </Part>
  );
}

function Choices() {
  const [part, setPart] = useState('Hafta');
  return (
    <Part title="Seçim ve gezinme">
      <Row>
        <State name="bölümler (tıklanabilir)">
          <div role="tablist" className="kz-segments">{['Gün', 'Hafta', 'Ay'].map((p) => <button key={p} type="button" role="tab" aria-selected={part === p} onClick={() => setPart(p)} className="kz-segment">{p}</button>)}</div>
        </State>
        <State name="kısayol etiketi"><span className="flex gap-1"><Kbd>Ctrl K</Kbd><Kbd>Alt Space</Kbd></span></State>
        <State name="bağlantı"><a href="#root" className="text-[13px] text-accent-ink underline underline-offset-2">Ayrıntıları göster</a></State>
        <State name="site harfi"><span className="flex gap-2">{['wikipedia.org', 'mgm.gov.tr', 'github.com'].map((s) => <Monogram key={s} site={{ url: `https://${s}/`, title: s }} className="h-8 w-8 rounded-lg text-sm" />)}</span></State>
        <State name="durum noktaları"><span className="flex items-center gap-4 text-[13px]"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-accent" />Açık</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-warn" />Dikkat</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-ghost" />Hata</span></span></State>
      </Row>
      <div className="grid max-w-4xl grid-cols-2 gap-6">
        <div>
          <p className="mb-1.5 text-xs text-ink-dim">menü</p>
          <div role="menu" aria-label="Örnek" className="glass w-60 rounded-lg p-1 shadow-2xl">
            {[['Yeni sekme', 'Ctrl+T', undefined], ['Yer imine ekle', 'Ctrl+D', 'hover'], ['Sayfayı çevir', '', undefined]].map(([name, key, show], i) => (
              <div key={name} data-hold={show as string | undefined}>
                <button type="button" role="menuitem" disabled={i === 2} className="kz-menu-row flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-wash/[0.08] disabled:cursor-default disabled:opacity-40">
                  <icons.StarIcon width={16} height={16} /><span className="flex-1">{name}</span><span className="text-xs text-ink-dim">{key}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs text-ink-dim">liste, tepsi içinde</p>
          <ul className="kz-tray rounded-xl px-3">
            {['Likya yolu notları', 'Hava durumu', 'Kitap listesi'].map((t, i) => <li key={t} className="flex min-h-10 items-center justify-between border-t border-line text-[13px] first:border-t-0"><span>{t}</span><span className="text-xs text-ink-dim tabular-nums">{`${i + 9}:20`}</span></li>)}
          </ul>
        </div>
      </div>
    </Part>
  );
}

function Feedback() {
  return (
    <Part title="Geri bildirim">
      <Row>
        <State name="belirli ilerleme"><progress max={100} value={62} aria-label="İndiriliyor" className="h-1.5 w-56" /></State>
        <State name="yükleme iskeleti"><span className="flex w-56 flex-col gap-2"><span className="kz-shimmer h-3 rounded" /><span className="kz-shimmer h-3 w-2/3 rounded" /></span></State>
        <State name="bildirim, geri alınabilir"><span role="status" className="flex h-[26px] items-center gap-3 rounded-lg border border-line-strong bg-raised px-3 text-xs">Yer imi silindi.<button type="button" className="cursor-pointer font-semibold text-accent-ink">Geri al</button></span></State>
      </Row>
      <div className="grid max-w-4xl grid-cols-2 gap-4 text-[13px]">
        <p className="kz-tray flex items-center gap-2 rounded-xl p-3"><icons.CheckIcon width={16} height={16} className="text-accent-ink" />Başarı: yedek oluşturuldu.</p>
        <p className="kz-tray flex items-center gap-2 rounded-xl p-3 text-warn"><icons.AlertIcon width={16} height={16} />Uyarı: bu belge imzalı.</p>
        <p className="kz-tray flex items-center gap-2 rounded-xl p-3 text-danger-ink"><icons.AlertIcon width={16} height={16} />Hata: dosya yazılamadı. Başka bir klasör seçin.</p>
        <div className="kz-tray rounded-xl p-3"><Empty icon={<icons.FolderIcon />} title="Henüz yer imi yok">Bir sayfadayken yıldıza basın.</Empty></div>
      </div>
      <div className="mt-6 max-w-md">
        <p className="mb-1.5 text-xs text-ink-dim">pencere</p>
        <div role="group" aria-label="Pencere örneği" className="glass kz-dialog rounded-xl p-5">
          <h3 className="text-lg font-semibold tracking-tight">Çizim kaydedilmedi</h3>
          <p className="mt-1 text-[13px] text-ink-dim">Kapatırsanız son değişiklikler kaybolur.</p>
          <div className="mt-4 flex justify-end gap-2"><Button variant="danger">Kaydetmeden kapat</Button><Button variant="primary">Çizime dön</Button></div>
        </div>
      </div>
    </Part>
  );
}

function Ground() {
  const swatch = (name: string, value: string) => <div key={name}><div className="h-14 rounded-xl border border-line" style={{ background: value }} /><p className="mt-1.5 text-xs text-ink-dim">{name}</p></div>;
  return (
    <>
      <Part title="Renk ve yüzey" note="Bileşenler yalnız bu adları bilir; her tema hepsine değer verir.">
        <div className="grid grid-cols-5 gap-4">
          {([['zemin', '--kz-bg'], ['yüzey', '--kz-surface'], ['yüksek yüzey', '--kz-raised'], ['metin', '--kz-ink'], ['ikincil metin', '--kz-ink-dim'], ['sönük metin', '--kz-faint'], ['vurgu', '--kz-accent'], ['vurgu üstü', '--kz-on-accent'], ['uyarı', '--color-warn'], ['tehlike', '--kz-ghost']] as const).map(([n, v]) => swatch(n, `var(${v})`))}
        </div>
      </Part>
      <Part title="Yazı">
        {([['Büyük başlık, 32', 'text-[2rem] font-semibold tracking-tight'], ['Başlık, 28', 'text-[1.75rem] font-semibold tracking-tight'], ['Bölüm, 18', 'text-lg font-semibold'], ['Gövde, 14: Kasa bu bilgisayarda şifreli durur.', 'text-sm'], ['Kontrol, 13', 'text-[13px] font-medium'], ['Açıklama, 12', 'text-xs text-ink-dim']] as const).map(([t, c]) => <p key={t} className={`mb-2 ${c}`}>{t}</p>)}
      </Part>
    </>
  );
}

const Icons = () => (
  <Part title="Simgeler" note="24 birimlik ızgara, 1,6 çizgi, yuvarlak uç.">
    <div className="flex flex-wrap gap-4 text-ink-dim">
      {Object.entries(icons).map(([name, Icon]) => <span key={name} title={name}><Icon /></span>)}
      {(['select', 'pen', 'marker', 'eraser', 'crop', 'curve', 'link', 'balloon', 'step', 'sticky', 'redact'] as const).map((n) => <span key={n} title={n}><ToolIcon name={n} /></span>)}
    </div>
  </Part>
);

function Catalogue() {
  const asked = new URLSearchParams(location.search);
  const [theme, setTheme] = useState<Theme>(() => ({ ...DEFAULT_THEME, mode: asked.get('mode') === 'dark' ? 'obsidian' : 'light' }));
  useEffect(() => applyTheme(theme), [theme]);
  const light = theme.mode === 'light';
  const looks = looksOf(light ? 'light' : 'dark', light ? theme.light_preset : theme.preset);
  return (
    <div className="h-full overflow-y-auto bg-obsidian text-ink">
      <div className="mx-auto max-w-6xl px-10 py-10">
        <header className="flex flex-wrap items-end justify-between gap-4 pb-8">
          <div>
            <h1 className="text-[2rem] font-semibold tracking-tight">Bileşenler</h1>
            <p className="mt-1 text-sm text-ink-dim">KUZGUN Lykia arayüzünün ortak parçaları, bütün hâlleriyle.</p>
          </div>
          <div className="flex items-center gap-3">
            <div role="group" aria-label="Kip" className="kz-segments">
              {([['light', 'Açık'], ['obsidian', 'Koyu']] as const).map(([m, n]) => <button key={m} type="button" aria-pressed={theme.mode === m} aria-selected={theme.mode === m} onClick={() => setTheme({ ...theme, mode: m })} className="kz-segment">{n}</button>)}
            </div>
            <select aria-label="Tema" className={`${inputClass} !w-44`} value={light ? theme.light_preset : theme.preset} onChange={(e) => setTheme(light ? { ...theme, light_preset: e.target.value as LightPreset } : { ...theme, preset: e.target.value as DarkPreset })}>
              {looks.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        </header>
        <Ground /><Buttons /><Inputs /><Choices /><Feedback /><Icons />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Catalogue />);
