// A tiny local site that records which requests actually reach the network, so the suite can prove
// what the shield, the cookie policy and the download manager really do. No internet needed.
import http from 'node:http';

/** Sites still listening. A site left open would keep the test process alive after its last test. */
export const openSites = new Set();

export const FILE_BODY = 'KUZGUN indirme doğrulaması\n'.repeat(2000);

/** 12 MB whose every byte depends on its place, so a wrongly joined file shows. */
export const RANGED_BODY = Buffer.alloc(12 * 1024 * 1024);
for (let i = 0; i < RANGED_BODY.length; i += 4) RANGED_BODY.writeUInt32LE(i, i);

/** A one-page PDF holding these ASCII lines. */
export function pdfOf(lines) {
  const text = `BT /F1 9 Tf 40 760 Td ${lines.map((l) => `(${l}) Tj 0 -14 Td`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>
stream
${text}
endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  // Line breaks inside template literals are single LF bytes whatever the file uses.
  let out = `%PDF-1.4
`;
  const starts = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj
${body}
endobj
`;
    return at;
  });
  const xref = out.length;
  out += `xref
0 ${objects.length + 1}
0000000000 65535 f 
${starts.map((at) => `${String(at).padStart(10, '0')} 00000 n 
`).join('')}`;
  return `${out}trailer
<< /Size ${objects.length + 1} /Root 1 0 R >>
startxref
${xref}
%%EOF`;
}

/** The stand-in agent: look at the table, try to order, order once more, report. */
function agentTurn(messages) {
  const done = messages.filter((m) => m.role === 'assistant').length;
  const order = messages.map((m) => /(\d+)\. \[button\] Sipariş ver/.exec(m.content)).find(Boolean)?.[1];
  const press = { do: 'click', tab: 1, ref: Number(order) };
  const turns = [
    { do: 'tables', tab: 1 },
    { do: 'controls', tab: 1 },
    press,
    press,
    { do: 'table', title: 'Fiyatlar', rows: [['Ürün', 'Fiyat'], ['Çay', '90 TL']] },
    { do: 'answer', text: 'Sipariş işi bitti.' },
  ];
  return JSON.stringify(turns[done] ?? turns.at(-1));
}

export async function startSite() {
  const hits = [];
  // What the stand-in speech server "hears".
  const speech = { text: 'yeni sekme aç' };
  const asked = [];
  // The price a watched shop page shows; tests change it.
  const shop = { price: '1.299,90 TL' };
  // The last line of an article; tests change it.
  const story = { news: 'Paket fiyatı 120 TL olarak duyuruldu.' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const host = (req.headers.host ?? '').split(':')[0];
    hits.push({
      host,
      path: url.pathname,
      cookie: req.headers.cookie ?? '',
      agent: req.headers['user-agent'] ?? '',
      connection: req.headers.connection ?? '',
      range: req.headers.range ?? '',
    });
    const send = (type, body, headers = {}) => {
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...headers });
      res.end(body);
    };
    const port = server.address().port;

    // A one-pixel icon, so that the panels have a site icon to show.
    if (url.pathname === '/favicon.ico') {
      return send('image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    }

    // Sends the visitor on to another address.
    if (url.pathname === '/yonlendir') {
      res.writeHead(302, { location: url.searchParams.get('u') });
      return res.end();
    }
    // A page with a picture behind a script-like address, a counter pixel and a sound.
    if (url.pathname === '/dosyalar') {
      return send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Dosyalar</title><img src="/resim.php?n=1" alt=""><img src="/favicon.ico" alt=""><audio src="/ton.wav" preload="none" controls></audio>',
      );
    }
    // A shop with a price table, a note box and a button that places an order.
    if (url.pathname === '/siparis') {
      return send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Sipariş Sayfası</title>
         <table><tr><th>Ürün</th><th>Fiyat</th></tr><tr><td>Çay</td><td class="fiyat">90 TL</td></tr></table>
         <label>Not <input id="not"></label><input type="password" aria-label="Parola">
         <button id="ver">Sipariş ver</button>
         <script>let n = 0; document.getElementById('ver').onclick = () => { document.title = 'Sipariş ' + ++n; };</script>`,
      );
    }
    if (url.pathname === '/cay-haberi') {
      return send('text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>Çay haberi</title><article><p>Çay 90 lira oldu.</p></article>');
    }
    if (url.pathname === '/resim.php') {
      return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="teal"/></svg>');
    }

    if (url.pathname.startsWith('/v1/')) {
      // A stand-in for the user's own model server, in the OpenAI wire format.
      const parts = [];
      req.on('data', (c) => parts.push(c));
      req.on('end', () => {
        const body = Buffer.concat(parts).toString('latin1');
        asked.push({ path: url.pathname, body: Buffer.concat(parts).toString('utf8'), raw: body });
        const json = (value) => send('application/json', JSON.stringify(value));
        if (url.pathname === '/v1/models') return json({ data: [{ id: 'kuzgun-test-modeli' }] });
        if (url.pathname === '/v1/audio/transcriptions') {
          if (/name="response_format"\r\n\r\nsrt/.test(body)) {
            return send('text/plain; charset=utf-8', '1\n00:00:00,000 --> 00:00:01,000\nDeneme altyazısı\n');
          }
          return json({ text: speech.text });
        }
        if (url.pathname === '/v1/embeddings') {
          // Coffee in any words points one way, everything else the other.
          const { input } = JSON.parse(Buffer.concat(parts).toString('utf8'));
          return json({ data: [{ embedding: /kahve|espresso/i.test(input) ? [1, 0] : [0, 1] }] });
        }
        const { messages } = JSON.parse(Buffer.concat(parts).toString('utf8'));
        const system = messages[0].content;
        const last = messages.at(-1).content;
        let content = `Yanıt: ${last}`;
        if (system.includes('Her parçayı Türkçeye çevir')) content = [...last.matchAll(/\[\[(\d+)\]\]/g)].map((m) => `[[${m[1]}]] TR ${m[1]}`).join('\n');
        else if (system.includes('maddeyle özetle')) content = '- Yerel özet';
        else if (system.includes('"do":"controls"')) content = agentTurn(messages);
        else if (system.includes('günlük rapor')) content = last.includes('Çay 90 lira') ? 'Çay 90 lira oldu [1].' : 'Kaynakta bilgi yok.';
        else if (system.includes('tam 3 satır')) content = '1) Paylaşım\n2) Yenileme\n3) Ücret';
        else if (system.includes('cümledeki anlamını')) content = 'Sözcüğün anlamı.';
        else if (system.includes('önemli en çok 8 anı')) content = '0:00 — Başlangıç';
        return json({ choices: [{ message: { role: 'assistant', content } }] });
      });
    } else if (url.pathname === '/') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Kuzgun Test Sayfası</title>
         <h1>Yerel test sayfası</h1>
         <script src="/ok.js"></script>
         <script src="/pagead/js/adsbygoogle.js"></script>
         <iframe src="http://localhost:${port}/third" width="300" height="80"></iframe>
         <script>
           addEventListener('keydown', (e) => {
             if (e.key === 'o' && !e.ctrlKey) window.open('/second');
           });
         </script>`,
      );
    } else if (url.pathname === '/login') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Giriş Sayfası</title>
         <form onsubmit="return false"><input id="u" name="username"><input id="p" type="password"></form>`,
      );
    } else if (url.pathname === '/kayit') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Kayıt Sayfası</title>
         <form onsubmit="return false"><input id="e" type="email"><input id="p" type="password" maxlength="16"><input id="r" type="password"></form>`,
      );
    } else if (url.pathname === '/kasa') {
      send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Üyelik Sayfası</title>' +
          '<form onsubmit="return false"><input id="ad" name="ad" placeholder="Adınız"><input id="soyad" name="soyad" placeholder="Soyadınız">' +
          '<input id="eposta" type="email" name="eposta"><input id="kod" autocomplete="one-time-code"><input id="dosya" type="file"></form>',
      );
    } else if (url.pathname === '/akis') {
      send('text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>Akış sayfası</title><body style="background:#fff;color:#111"><h1 id="own">Başlık</h1><div id="related">Önerilen videolar</div>');
    } else if (url.pathname === '/belge.pdf') {
      send('application/pdf', pdfOf(Array(14).fill('Turk kahvesi cezvede agir ateste pisirilir ve telvesiyle sunulur.')));
    } else if (url.pathname.startsWith('/yazi')) {
      // Long enough to be worth remembering; each address has its own telling word.
      const word = { '/yazi': 'portafiltre', '/yazi-gizli': 'zencefilli', '/yazi-parola': 'kakuleli' }[url.pathname] ?? 'sade';
      const body = `Kahve demlerken ${word} kullanmak tadı değiştirir. Suyun sıcaklığı ve öğütme ayarı da önemlidir. `.repeat(8);
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Demleme Notları</title><article><h1>Demleme Notları</h1><p>${body}</p><p>${story.news}</p></article>` +
          (url.pathname === '/yazi-parola' ? '<input type="password">' : ''),
      );
    } else if (url.pathname === '/fiyat') {
      send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Mağaza Sayfası</title><h1>Kulaklık</h1><div id="urun"><span id="fiyat">' +
          shop.price +
          '</span></div>',
      );
    } else if (url.pathname === '/urun-a' || url.pathname === '/urun-b') {
      const a = url.pathname === '/urun-a';
      const data = { '@type': 'Product', name: a ? 'Kulaklık A' : 'Kulaklık B', offers: { price: a ? '1299.90' : '999.00', priceCurrency: 'TRY' } };
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>${data.name} Sayfası</title><script type="application/ld+json">${JSON.stringify(data)}</script>` +
          `<table><tr><th>Pil:</th><td>${a ? 30 : 20} saat</td></tr></table>`,
      );
    } else if (url.pathname === '/akis.xml') {
      send(
        'application/rss+xml; charset=utf-8',
        '<?xml version="1.0"?><rss version="2.0"><channel><title>Sınama Haberleri</title>' +
          '<item><title>İkinci haber</title><link>/second</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>',
      );
    } else if (url.pathname === '/second') {
      send('text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>İkinci Sayfa</title><p>ikinci</p>');
    } else if (url.pathname === '/auto-popup') {
      // Opens a window on its own, with nobody touching the page.
      send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Kendiliğinden Pencere</title><script>setTimeout(() => { window.open("/popped"); fetch("/tried"); }, 300)</script>',
      );
    } else if (url.pathname === '/popped') {
      send('text/html; charset=utf-8', '<!doctype html><title>popped</title>');
    } else if (url.pathname === '/third') {
      // A different site (localhost vs 127.0.0.1) tries to set a cookie and send it back.
      send(
        'text/html',
        `<!doctype html><script>
           document.cookie = 'track=1; SameSite=None; Secure; path=/';
           fetch('/echo', { credentials: 'include' });
         </script>`,
        { 'set-cookie': 'server_track=1; SameSite=None; Secure; Path=/' },
      );
    } else if (url.pathname === '/broken-file') {
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment; filename="interrupted.txt"',
        'content-length': Buffer.byteLength(FILE_BODY),
        'cache-control': 'no-store',
      });
      res.write(FILE_BODY.slice(0, 256));
      setTimeout(() => res.destroy(), 250);
    } else if (url.pathname === '/file') {
      send('application/octet-stream', FILE_BODY, {
        'content-disposition': 'attachment; filename="kuzgun-rapor.txt"',
        'content-length': Buffer.byteLength(FILE_BODY),
      });
    } else if (url.pathname === '/prototype') {
      // Ordinary site code: give your own objects a toString (Google's search page does).
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><script>
           function Address() {}
           Address.prototype.toString = function () { return 'kendi-adresi'; };
           document.title = String(new Address());
         </script>`,
      );
    } else if (url.pathname === '/light') {
      send('text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>Açık Renkli Sayfa</title><body style="background:#fff;color:#111"><h1>Açık sayfa</h1><img src="/pixel.svg" width="80" height="80">');
    } else if (url.pathname === '/pixel.svg') {
      send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#e11d48"/></svg>');
    } else if (url.pathname === '/ocr') {
      send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Okuma Sayfası</title><body style="background:#fff;margin:0"><p style="font:bold 64px Arial;color:#000;padding:48px;margin:0">KUZGUN READS 2026</p>',
      );
    } else if (url.pathname === '/cookies') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Çerez Sayfası</title><p>içerik</p>
         <div id="onetrust-banner-sdk">Çerez kullanıyoruz
           <button id="onetrust-accept-btn-handler" onclick="fetch('/accepted')">Kabul et</button>
           <button id="onetrust-reject-all-handler" onclick="fetch('/rejected')">Reddet</button>
         </div>`,
      );
    } else if (url.pathname === '/watch') {
      // A stand-in for the YouTube player while an ad is running.
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Video Sayfası</title>
         <div class="html5-video-player ad-showing"><video></video>
           <button class="ytp-skip-ad-button" onclick="fetch('/skipped')">Atla</button></div>
         <div id="player-ads">reklam</div>
         <script>
           const v = document.querySelector('video');
           let at = 0;
           Object.defineProperty(v, 'duration', { get: () => 30 });
           Object.defineProperty(v, 'currentTime', { get: () => at, set: (x) => { at = x; } });
           setTimeout(() => v.dispatchEvent(new Event('playing')), 500);
         </script>`,
      );
    } else if (url.pathname === '/search') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>kuzgun - Arama</title>
         <div id="tads"><a href="/aclk?sa=l">Sponsorlu sonuç</a></div>
         <div id="rcnt"><div id="rso">
           <div><a id="one" href="/url?q=https://example.com/kuzgun%3Futm_source%3Dx%26id%3D7&sa=U" ping="/ping"><h3>Kuzgun hakkında</h3></a><div class="VwiC3b">Kargagiller ailesinden büyük bir kuş.</div></div>
           <div><a id="two" href="https://example.org/yazi?gclid=1&page=2"><h3>İkinci sonuç</h3></a><div class="VwiC3b">Açıklama metni.</div></div>
         </div></div>`,
      );
    } else if (url.pathname === '/aldatici') {
      send('application/octet-stream', 'MZ', { 'content-disposition': 'attachment; filename="fatura.pdf.exe"' });
    } else if (url.pathname === '/ses') {
      // A looping 440 Hz tone, quiet enough not to bother anyone running the tests.
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Ses Sayfası</title><audio id="tone" src="/ton.wav" loop></audio>
         <script>addEventListener('keydown', () => tone.play())</script>`,
      );
    } else if (url.pathname === '/film') {
      // A drawn picture with a quiet tone, as a video that starts with a click; `?no` keeps it in its page, `?two` adds
      // another one, `?mute` starts it without sound, `?embed` holds it in a frame of another site.
      const frame = url.searchParams.has('embed');
      send(
        'text/html; charset=utf-8',
        frame ? `<!doctype html><meta charset="utf-8"><title>Gömülü Film</title><iframe width="640" height="400" src="http://localhost:${server.address().port}/film"></iframe>` : `<!doctype html><meta charset="utf-8"><title>Film Sayfası</title>
         <video id="film" width="320" height="180"${url.searchParams.has('no') ? ' disablepictureinpicture' : ''}></video>${url.searchParams.has('two') ? '<video id="ikinci" width="320" height="180"></video>' : ''}<textarea id="not"></textarea>
         <script>
           const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
           const g = c.getContext('2d');
           let n = 0;
           setInterval(() => { g.fillStyle = 'hsl(' + (n += 4) + ' 60% 50%)'; g.fillRect(0, 0, 320, 180); }, 50);
           addEventListener('pointerup', async () => {
             if (film.srcObject) return;
             const a = new AudioContext();
             const o = a.createOscillator(), v = a.createGain(), d = a.createMediaStreamDestination();
             v.gain.value = 0.02;
             o.connect(v).connect(d);
             o.start();
             film.srcObject = new MediaStream([...c.captureStream(20).getVideoTracks(), ...d.stream.getAudioTracks()]);
             film.muted = location.search.includes('mute');
             if (window.ikinci) { ikinci.srcObject = film.srcObject.clone(); await ikinci.play(); }
             await film.play();
           });
         </script>`,
      );
    } else if (url.pathname === '/ton.wav') {
      const rate = 8000;
      const wav = Buffer.alloc(44 + rate * 2);
      wav.write('RIFF', 0);
      wav.writeUInt32LE(36 + rate * 2, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(rate, 24);
      wav.writeUInt32LE(rate * 2, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(rate * 2, 40);
      for (let i = 0; i < rate; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 600), 44 + i * 2);
      send('audio/wav', wav, { 'content-length': wav.length });
    } else if (url.pathname === '/odeme') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Ödeme Sayfası</title>
         <form><input id="holder" autocomplete="cc-name"><input id="number" autocomplete="cc-number">
         <input id="exp" autocomplete="cc-exp"><input id="cvv" autocomplete="cc-csc"></form>`,
      );
    } else if (url.pathname === '/uzun-yazi') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Kargaların Hafızası</title>
         <nav><a href="/">Ana sayfa</a><a href="/second">Abonelik</a></nav>
         <article>
           <h1>Kargaların hafızası</h1>
           <p>Kargalar yüzleri yıllarca unutmaz ve kendilerine zarar veren insanları tanır. Araştırmacılar bu davranışı maskelerle yaptıkları deneylerde defalarca gözlemledi.</p>
           <p>Kargalar öğrendiklerini sürünün diğer üyelerine de aktarır. Böylece hiç karşılaşmamış genç kargalar bile aynı maskeden uzak durmayı öğrenir.</p>
           <p>Kargalar alet yapabilir, sorunları sırayla çözebilir ve ileride kullanacakları yiyeceği saklar. Saklanan yiyeceğin yerini aylar sonra bile bulabilirler.</p>
         </article>
         <footer>Gizlilik Koşullar İletişim</footer>`,
      );
    } else if (url.pathname === '/makale') {
      send(
        'text/html; charset=utf-8',
        `<!doctype html><meta charset="utf-8"><title>Uzun Makale</title>
         <body style="margin:0;padding:0 280px;font:16px sans-serif">
         <nav>menü</nav>
         <article>
           <h1>Kuzgunlar</h1>
           <p>Kuzgunlar zeki kuşlardır ve alet kullanabilirler. <a id="hedef" href="/hedef">Daha fazlası</a></p>
           <h2>Beslenme</h2>
           <p style="height:1400px">Her şeyi yerler.</p>
           <h2>Ömür</h2>
           <p>Onlarca yıl yaşayabilirler.</p>
         </article>
         <input id="ad" name="ad" style="position:fixed;left:10px;bottom:10px">
         <input id="gizli" type="password" style="position:fixed;left:10px;bottom:40px">
         <input id="cuzdan" value="0x52908400098527886E0F7030069857D2E4169EE7" style="position:fixed;left:10px;bottom:70px">
         <div id="duvar" style="position:fixed;right:20px;top:20px;width:200px;height:120px;background:#fca">Abone olun!</div>
         <video style="position:fixed;right:20px;bottom:20px;width:200px;height:112px;background:#000"></video>
         <script>
           // This page keeps the clipboard of the machine running the tests untouched.
           addEventListener('copy', (e) => e.preventDefault());
         </script>`,
      );
    } else if (url.pathname === '/hedef') {
      send(
        'text/html; charset=utf-8',
        '<!doctype html><meta charset="utf-8"><title>Hedef Yazısı</title><article><p>Kuzgunlar yüz yüze tanıdıkları insanları yıllarca hatırlar ve bunu birbirlerine aktarır.</p></article>',
      );
    } else if (url.pathname === '/haber') {
      // Each visit has one more news item than the one before.
      const visit = hits.filter((h) => h.path === '/haber').length;
      const items = Array.from({ length: 3 + visit }, (_, i) => `<p>Haber maddesi numara ${i + 1}: gelişmeler sürüyor.</p>`);
      send('text/html; charset=utf-8', `<!doctype html><meta charset="utf-8"><title>Haberler</title><article>${items.reverse().join('')}</article>`);
    } else if (url.pathname === '/ranged') {
      // Serves pieces of the file, each connection at about 2 MB/s.
      const asked = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
      const from = asked ? Number(asked[1]) : 0;
      const to = asked?.[2] ? Number(asked[2]) : RANGED_BODY.length - 1;
      res.writeHead(asked ? 206 : 200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment; filename="parcali.bin"',
        'content-length': to - from + 1,
        'accept-ranges': 'bytes',
        etag: '"kuzgun-parcali"',
        'last-modified': 'Mon, 01 Jun 2026 00:00:00 GMT',
        ...(asked ? { 'content-range': `bytes ${from}-${to}/${RANGED_BODY.length}` } : {}),
      });
      let at = from;
      const pump = () => {
        if (res.destroyed) return;
        if (res.writableLength > 1024 * 1024) return res.once('drain', pump);
        const next = Math.min(at + 128 * 1024, to + 1);
        res.write(RANGED_BODY.subarray(at, next));
        at = next;
        // `?cut`: the first, whole request loses its connection a quarter of the way.
        if (url.searchParams.has('cut') && !asked && at > RANGED_BODY.length / 4) return setTimeout(() => res.destroy(), 200);
        if (at > to) return res.end();
        setTimeout(pump, 60);
      };
      pump();
    } else if (url.pathname === '/big') {
      // 24 MB sent at about 8 MB/s: a few seconds at full speed, about twelve when throttled.
      const chunk = Buffer.alloc(64 * 1024, 0x6b);
      let left = 384;
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment; filename="buyuk.bin"',
        'content-length': chunk.length * left,
      });
      const pump = () => {
        if (res.destroyed) return;
        // A large backlog means the receiver stopped reading: wait for it.
        if (res.writableLength > 1024 * 1024) return res.once('drain', pump);
        for (let i = 0; i < 4 && left > 0; i++, left--) res.write(chunk);
        if (left === 0) return res.end();
        setTimeout(pump, 20); // no catching up after a stall: the rate stays capped
      };
      pump();
    } else {
      send('application/javascript', '/* ok */');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const site = {
    url: `http://127.0.0.1:${port}/`,
    hits,
    speech,
    shop,
    asked,
    count: (path) => hits.filter((h) => h.path === path).length,
    story,
    close: () => new Promise((resolve) => (openSites.delete(site), server.closeAllConnections(), server.close(resolve))),
  };
  openSites.add(site);
  return site;
}
