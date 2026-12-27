// The pages seen in the pictures of the website: written for them, served from this computer under reserved names
// (*.example), with KUZGUN's own drawings. No real site, person or account is in them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../test/helpers.mjs';

const HOSTS = {
  tr: { trail: 'yolnotlari.example', table: 'sofra.example', news: 'kiyipostasi.example', garden: 'balkonbahcesi.example' },
  en: { trail: 'trailnotes.example', table: 'tablenotes.example', news: 'coastpost.example', garden: 'balconygarden.example' },
};
const drawing = (name) => readFileSync(join(ROOT, '..', 'shared-ui', 'src', 'assets', 'wallpapers', `${name}.svg`));

const WORDS = {
  tr: {
    trail: { site: 'Yol Notları', title: 'Likya kıyısında üç gün', lead: 'Kayaköy’den Kabak’a, denizi hep sağda tutan bir yürüyüş. Kalabalık başlamadan, sabahın ilk saatinde yola çıktık.', nav: ['Rotalar', 'Haritalar', 'Hakkında'],
      parts: [['İlk gün: çam gölgesi', 'Patika köyün üst mahallesinden başlıyor ve kısa sürede çamların arasına giriyor. Su bulunan son yer iki saat sonra; mataraları burada doldurmak iyi olur.'], ['İkinci gün: koyların üstü', 'Yol yamaç boyunca iniyor, sonra yeniden yükseliyor. Öğle sıcağında gölge az, bu yüzden molayı erken verdik.'], ['Yanınıza alın', 'Üç litre su, ince bir yağmurluk, basılı harita ve hafif bir kahvaltılık.']], facts: [['Mesafe', '41 km'], ['Süre', '3 gün'], ['Mevsim', 'Nisan ve ekim']] },
    table: { site: 'Sofra Defteri', title: 'Kabak çiçeği dolması', lead: 'Sabah toplanan çiçekler, bol dereotu ve ince bir limon kabuğu.', nav: ['Zeytinyağlılar', 'Ekmekler', 'Mevsim'],
      parts: [['Malzemeler', 'Yirmi kabak çiçeği, bir su bardağı pirinç, iki soğan, bir demet dereotu, yarım limon ve iyi bir zeytinyağı.'], ['Hazırlanışı', 'Pirinci yıkayıp soğanla kısık ateşte çevirin. Çiçekleri yarısına kadar doldurun, uçlarını içe katlayın.'], ['Pişirme', 'Tencereye sıkıca dizin, üstüne bir tabak kapatın ve en kısık ateşte otuz beş dakika bekleyin.']], facts: [['Kişi', '4'], ['Hazırlık', '40 dk'], ['Pişirme', '35 dk']] },
    news: { site: 'Kıyı Postası', title: 'Deniz feneri kütüphane oluyor', lead: 'Uzun süredir boş duran fener evi, ilkbaharda okuma salonu olarak açılacak.', nav: ['Gündem', 'Kültür', 'Hava'],
      parts: [['Bin kitapla başlıyor', 'İlk raflar kasabalının bağışladığı kitaplarla dolacak. Üst katta denize bakan sekiz kişilik bir masa var.'], ['Fener yanmaya devam edecek', 'Işık düzeneğine dokunulmuyor; salon yalnız gündüz açık olacak.']], facts: [['Açılış', 'Nisan'], ['Kitap', '1.000'], ['Masa', '8 kişi']] },
    garden: { site: 'Balkon Bahçesi', title: 'Kışın balkonda ne yetişir?', lead: 'Soğuğa dayanan altı bitki ve onlara iyi gelen küçük alışkanlıklar.', nav: ['Takvim', 'Bitkiler', 'Sorular'],
      parts: [['Pazı ve maydanoz', 'İkisi de serin havayı sever. Toprak kuruyunca sabah saatinde az su yeter.'], ['Rüzgârı kesin', 'Saksıları duvar dibine alın, ince bir örtüyle kuzeyden gelen rüzgârı kesin.']], facts: [['Işık', '4 saat'], ['Sulama', 'Haftada 2'], ['Bitki', '6 tür']] },
  },
  en: {
    trail: { site: 'Trail Notes', title: 'Three days on the Lycian coast', lead: 'From Kayaköy to Kabak, with the sea always on our right. We set out in the first hour of the morning, before the crowds.', nav: ['Routes', 'Maps', 'About'],
      parts: [['Day one: pine shade', 'The path leaves from the top of the village and is soon among the pines. The last water is two hours on, so fill your bottles here.'], ['Day two: above the coves', 'The trail drops along the slope and climbs again. There is little shade at noon, so we rested early.'], ['What to bring', 'Three litres of water, a light raincoat, a printed map and something for breakfast.']], facts: [['Distance', '41 km'], ['Time', '3 days'], ['Season', 'April and October']] },
    table: { site: 'Table Notes', title: 'Stuffed courgette flowers', lead: 'Flowers picked in the morning, plenty of dill and a little lemon peel.', nav: ['Olive oil', 'Bread', 'In season'],
      parts: [['You need', 'Twenty courgette flowers, a cup of rice, two onions, a bunch of dill, half a lemon and good olive oil.'], ['Method', 'Rinse the rice and turn it with the onion over a low heat. Fill the flowers halfway and fold the tips in.'], ['Cooking', 'Pack them tightly in the pot, put a plate on top and leave for thirty-five minutes on the lowest heat.']], facts: [['Serves', '4'], ['Prepare', '40 min'], ['Cook', '35 min']] },
    news: { site: 'Coast Post', title: 'The lighthouse becomes a library', lead: 'The keeper’s house has stood empty for years. In spring it opens as a reading room.', nav: ['Today', 'Culture', 'Weather'],
      parts: [['A thousand books to begin with', 'The first shelves are filled with books given by the town. Upstairs there is a table for eight that looks out to sea.'], ['The light stays on', 'Nobody touches the lamp; the room is open in daylight only.']], facts: [['Opens', 'April'], ['Books', '1,000'], ['Table', '8 seats']] },
    garden: { site: 'Balcony Garden', title: 'What grows on a winter balcony?', lead: 'Six plants that take the cold, and the small habits that help them.', nav: ['Calendar', 'Plants', 'Questions'],
      parts: [['Chard and parsley', 'Both like cool air. A little water in the morning is enough once the soil is dry.'], ['Stop the wind', 'Move the pots against the wall and use a thin cover on the north side.']], facts: [['Light', '4 hours'], ['Water', 'Twice a week'], ['Plants', '6 kinds']] },
  },
};
const LOOK = { trail: ['lykia-day', '#0b6b86', '#7fd0e0'], table: ['pastel', '#8a4b12', '#e9b782'], news: ['ocean', '#2b50b8', '#9db8ff'], garden: ['landscape', '#2f6b3c', '#94d3a2'] };

// What a page full of trackers asks for. Shield stops these before anything leaves the computer.
const TRACKERS = ['https://www.google-analytics.com/analytics.js', 'https://www.googletagmanager.com/gtm.js', 'https://static.doubleclick.net/instream/ad_status.js', 'https://sb.scorecardresearch.com/beacon.js'];

/** A film of our own: a slow look along the drawing, painted here. */
const FILM = `<video muted autoplay playsinline style="width:100%;height:100%;object-fit:cover"></video><script>(async () => { const i = new Image(); i.src = '/film.svg'; await i.decode(); const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d'); let n = 0; const draw = () => { const k = i.width / i.height, h = 860; x.drawImage(i, -((n++ / 6) % 200), -110, h * k, h); requestAnimationFrame(draw); }; draw(); const v = document.querySelector('video'); v.srcObject = c.captureStream(30); await v.play(); })()</script>`;

function page(kind, lang, film) {
  const w = WORDS[lang][kind];
  const [, day, night] = LOOK[kind];
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${w.title}</title>
<style>:root{color-scheme:light dark;--a:light-dark(${day},${night})}*{box-sizing:border-box}body{margin:0;font:17px/1.65 "Segoe UI Variable Text","Segoe UI",sans-serif;background:light-dark(#fff,#1b1d21);color:light-dark(#1d2126,#e9ebef)}
header{display:flex;gap:28px;align-items:center;padding:18px 40px}header b{font-size:18px;margin-right:auto;color:var(--a)}header span{font-size:15px;color:light-dark(#535b66,#b0b6c0)}
figure{margin:0 40px;height:min(38vh,330px);border-radius:14px;overflow:hidden}img{width:100%;height:100%;object-fit:cover;object-position:50% 62%}
main{max-width:880px;margin:0 auto;padding:30px 40px 60px}h1{font:650 40px/1.15 "Segoe UI Variable Display","Segoe UI",sans-serif;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}p{margin:0 0 14px;max-width:66ch}.lead{font-size:20px;color:light-dark(#474f5a,#c0c6d0)}
dl{display:flex;gap:44px;margin:22px 0 26px;padding:0}dt{font-size:14px;color:light-dark(#5c6470,#a7aeb9)}dd{margin:0;font-weight:600;font-size:18px}h2{font-size:22px;margin:26px 0 6px}</style>
<header><b>${w.site}</b>${w.nav.map((n) => `<span>${n}</span>`).join('')}</header><figure>${film ? FILM : '<img alt="" src="/d.svg">'}</figure>
<main><h1>${w.title}</h1><p class="lead">${w.lead}</p><dl>${w.facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>${w.parts.map(([a, b]) => `<h2>${a}</h2><p>${b}</p>`).join('')}</main>
${kind === 'news' ? TRACKERS.map((u) => `<script async src="${u}"></script>`).join('') : ''}</html>`;
}

export const titleOf = (kind, lang) => WORDS[lang][kind].title;
export const addressOf = (kind, lang) => `https://${HOSTS[lang][kind]}/`;

/** The server and the switches that make one copy of KUZGUN find it. The certificate lives as long as the run. */
export async function startPages(lang) {
  const dir = mkdtempSync(join(tmpdir(), 'kz-pages-'));
  const names = Object.values(HOSTS[lang]);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', join(dir, 'k'), '-out', join(dir, 'c'), '-subj', '/CN=example', '-addext', `subjectAltName=${names.map((n) => `DNS:${n}`).join(',')}`], { stdio: 'pipe', env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } });
  const pair = { key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) };
  rmSync(dir, { recursive: true, force: true });
  const server = https.createServer(pair, (req, res) => {
    const kind = Object.keys(HOSTS[lang]).find((k) => HOSTS[lang][k] === (req.headers.host ?? '').split(':')[0]);
    if (!kind) return void res.writeHead(404).end();
    if (req.url === '/d.svg') return void res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(drawing(LOOK[kind][0]));
    if (req.url === '/film.svg') return void res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(drawing('lykia-dusk'));
    if (req.url !== '/' && req.url !== '/film') return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(kind, lang, req.url === '/film'));
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const { port } = server.address();
  return {
    switches: `--ignore-certificate-errors --host-resolver-rules="${names.map((n) => `MAP ${n}:443 127.0.0.1:${port}`).join(',')}"`,
    close: () => new Promise((done) => (server.close(done), server.closeAllConnections())),
  };
}
