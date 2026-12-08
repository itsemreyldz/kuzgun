import { tx, mark, locale } from '../lib/lang';
import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { DECOY_TITLES } from '../i18n';

// Ghost Mode cover story: an ordinary, light-themed news / weather reader.
// The articles are deliberately evergreen explainers (no claims about current
// events) and the weather page never invents readings – it shows the real
// date and a loading state, which is what an offline weather tab looks like.

const ARTICLES = [
  {
    get title() {
    return tx('Evde su tasarrufu için 10 pratik öneri');
  },
    get body() {
    return tx('Dişlerinizi fırçalarken musluğu kapatmak, bulaşık makinesini tam dolu çalıştırmak ve damlayan muslukları onarmak, yıl boyunca yüzlerce litre suyu korur.');
  },
    get tag() {
    return tx('Yaşam');
  },
  },
  {
    get title() {
    return tx('Uykunuzu düzene sokmanın sade yolları');
  },
    get body() {
    return tx('Her gün aynı saatte uyanmak, akşam geç saatlerde ekran ışığını azaltmak ve yatak odasını serin tutmak uyku kalitesini belirgin biçimde artırabilir.');
  },
    get tag() {
    return tx('Sağlık');
  },
  },
  {
    get title() {
    return tx('Küçük bahçelerde yetişen kolay sebzeler');
  },
    get body() {
    return tx('Marul, roka, fesleğen ve cherry domates; saksıda da rahatça yetişir. Güneş alan bir balkon ve düzenli sulama çoğu zaman yeterlidir.');
  },
    get tag() {
    return tx('Bahçe');
  },
  },
  {
    get title() {
    return tx('Pil ömrünü uzatmak için telefon alışkanlıkları');
  },
    get body() {
    return tx('Şarjı sürekli yüzde yüze çıkarmamak, aşırı sıcaktan kaçınmak ve kullanılmayan uygulamaları kapatmak pilin yıllar içindeki yıpranmasını yavaşlatır.');
  },
    get tag() {
    return tx('Teknoloji');
  },
  },
  {
    get title() {
    return tx('Yürüyüş rotası seçerken dikkat edilecekler');
  },
    get body() {
    return tx('Hava koşullarını önceden kontrol edin, yeterli su alın ve rahat bir ayakkabı giyin. Rotanızı bir yakınınızla paylaşmak her zaman iyi bir fikirdir.');
  },
    get tag() {
    return tx('Seyahat');
  },
  },
];

const CITIES = [mark('İstanbul'), mark('Ankara'), mark('İzmir'), mark('Bursa'), mark('Antalya'), mark('Trabzon')];

export function GhostDecoy() {
  const kind = useUI((s) => s.vault?.data.settings.ghost_decoy ?? 'news');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const date = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="h-full overflow-y-auto bg-[#f6f5f2] text-[#1c1917]" data-testid="ghost-decoy">
      <header className="border-b border-stone-300 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <span className="font-serif text-2xl font-bold tracking-tight">{DECOY_TITLES[kind]}</span>
          <span className="text-sm text-stone-600">{date}</span>
        </div>
      </header>

      {kind === 'news' ? (
        <main className="mx-auto max-w-4xl space-y-1 px-4 py-6">
          <h1 className="sr-only">{tx('Günün haberleri')}</h1>
          {ARTICLES.map((a) => (
            <article key={a.title} className="border-b border-stone-300 py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-red-800">{a.tag}</p>
              <h2 className="mt-1 font-serif text-xl font-bold leading-snug">{a.title}</h2>
              <p className="mt-1 text-stone-700">{a.body}</p>
            </article>
          ))}
        </main>
      ) : (
        <main className="mx-auto max-w-4xl px-4 py-6">
          <h1 className="font-serif text-2xl font-bold">{tx('Şehir seçin')}</h1>
          <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CITIES.map((c) => (
              <li key={c} className="rounded-lg border border-stone-300 bg-white px-4 py-3">
                <span className="font-medium">{tx(c)}</span>
                <span className="mt-1 block text-sm text-stone-600">{tx('Tahmin yükleniyor…')}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-stone-600">{tx('Veriler alınamıyorsa bağlantınızı kontrol edip sayfayı yenileyin.')}</p>
        </main>
      )}

      <footer className="mx-auto max-w-4xl px-4 pb-8 pt-2 text-xs text-stone-500">{tx('© {0} Tüm hakları saklıdır.', now.getFullYear())}</footer>
    </div>
  );
}
