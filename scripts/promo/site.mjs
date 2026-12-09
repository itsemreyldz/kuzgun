// A small site on this computer for the demo clips: original pages, so no real site or brand appears.
// The news page asks for the usual trackers; the Shield really refuses those requests.
import { createReadStream, existsSync } from 'node:fs';
import http from 'node:http';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const fonts = join(root, 'website', 'assets', 'fonts');

const BASE = `
  @font-face { font-family: Inter; src: url(/fonts/inter-latin-wght-normal.woff2); font-weight: 100 900; }
  @font-face { font-family: Inter; src: url(/fonts/inter-latin-ext-wght-normal.woff2); font-weight: 100 900; unicode-range: U+0100-02AF, U+1E00-1EFF; }
  body { margin: 0; font: 17px/1.65 Inter, system-ui, sans-serif; color: #1c1917; background: #faf9f6; }
  main { max-width: 760px; margin: 0 auto; padding: 56px 32px 96px; }
  h1 { font-size: 40px; line-height: 1.15; margin: 8px 0 12px; letter-spacing: -0.02em; }
  .tag { font-size: 12px; font-weight: 700; letter-spacing: 0.12em; color: #991b1b; text-transform: uppercase; }
  .lead { font-size: 20px; color: #57534e; }
  nav { display: flex; gap: 24px; padding: 18px 32px; border-bottom: 1px solid #e7e5e4; font-weight: 600; }
`;

const page = (title, body, extra = '') =>
  `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${title}</title><style>${BASE}${extra}</style>${body}`;

const NEWS = page(
  'Kuzgun Haber — Alet kullanan kuşlar',
  `<nav><span>Kuzgun Haber</span><span>Bilim</span><span>Doğa</span><span>Teknoloji</span></nav>
   <main>
     <div class="tag">Bilim</div>
     <h1>Kuzgunlar sorunları sırayla çözüyor</h1>
     <p class="lead">Araştırmacılar, kuzgunların bir yiyeceğe ulaşmak için birkaç aleti doğru sırayla kullanabildiğini gösterdi.</p>
     <p>Deneylerde kuşlar, önce bir çubuğu alıp ikinci bir çubuğa ulaşmayı, sonra onunla ödülü çekmeyi öğrendi. Bu tür planlı davranış uzun süre yalnızca insan ve büyük maymunlara özgü sanılıyordu.</p>
     <p>Kuzgunlar ayrıca yiyeceğin yerini aylarca hatırlıyor, tanıdıkları yüzleri yıllar sonra bile ayırt ediyor ve bunu başka kuzgunlara aktarabiliyor.</p>
     <p>Bu sayfa her açıldığında izleyici ve reklam istekleri yapmaya çalışır; KUZGUN bunları ağa çıkmadan durdurur.</p>
   </main>
   <script src="https://www.google-analytics.com/analytics.js"></script>
   <script src="https://www.googletagmanager.com/gtm.js?id=GTM-DEMO"></script>
   <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
   <script src="https://static.hotjar.com/c/hotjar-1.js"></script>
   <img alt="" width="1" height="1" src="https://stats.g.doubleclick.net/pixel?demo=1">
   <img alt="" width="1" height="1" src="https://an.facebook.com/tr?id=1">
   <script>
     try { localStorage.setItem('demo', 'izleme-kaydi'); document.cookie = 'demo=1; path=/; max-age=3600'; } catch (e) {}
   </script>`,
);

const GUIDE = page(
  'Kuzgun Rehberi',
  `<nav><span>Rehber</span></nav>
   <main>
     <div class="tag">Doğa</div>
     <h1>Kuzgunları tanımak</h1>
     <p class="lead">Büyük, siyah ve çok meraklı kuşlar.</p>
     <p>Kuzgun, karga ailesinin en iri üyesidir. Kanatlarını açtığında bir metreyi aşar. Gür sesi ve kama biçimli kuyruğuyla uzaktan tanınır.</p>
     <p>Çiftler ömür boyu birliktedir; kayalıklara ve yüksek ağaçlara yuva yapar. Kışın büyük gruplar halinde dinlenirler.</p>
   </main>`,
);

const SHOP = page(
  'Sipariş Sayfası',
  `<nav><span>Çay Evi</span><span>Menü</span></nav>
   <main>
     <div class="tag">Sipariş</div>
     <h1>Çay Evi</h1>
     <table style="border-collapse: collapse; width: 100%; font-size: 18px">
       <tr><th style="text-align:left; padding: 10px; border-bottom: 2px solid #1c1917">Ürün</th><th style="text-align:left; padding: 10px; border-bottom: 2px solid #1c1917">Fiyat</th></tr>
       <tr><td style="padding: 10px">Çay</td><td class="fiyat" style="padding: 10px">90 TL</td></tr>
     </table>
     <p><label>Not <input id="not" style="font: inherit; padding: 8px"></label>
        <input type="password" aria-label="Parola" style="font: inherit; padding: 8px"></p>
     <p><button id="ver" style="font: inherit; font-weight: 700; padding: 12px 28px; background: #1c1917; color: #fff; border: 0; border-radius: 8px">Sipariş ver</button></p>
     <p id="durum" class="lead"></p>
   </main>
   <script>let n = 0; document.getElementById('ver').onclick = () => { document.title = 'Sipariş ' + ++n; document.getElementById('durum').textContent = n + '. sipariş alındı.'; };</script>`,
);

const PAGES = { '/': NEWS, '/rehber': GUIDE, '/siparis': SHOP };

/** Starts the site; `close()` stops it. Files under /fonts come from the website folder. */
export function startDemoSite() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/fonts/')) {
      const file = normalize(join(fonts, url.pathname.slice(7)));
      if (file.startsWith(fonts) && existsSync(file)) {
        res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'max-age=3600' });
        return createReadStream(file).pipe(res);
      }
    }
    const body = PAGES[url.pathname];
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body ?? page('Bulunamadı', '<main><h1>Bulunamadı</h1></main>'));
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ url: `http://localhost:${port}/`, port, close: () => server.close() });
    }),
  );
}
