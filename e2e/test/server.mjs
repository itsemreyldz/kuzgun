// A tiny local site that records which requests actually reach the network, so the suite can prove
// what the shield, the cookie policy and the download manager really do. No internet needed.
import http from 'node:http';

export const FILE_BODY = 'KUZGUN indirme doğrulaması\n'.repeat(2000);

export async function startSite() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const host = (req.headers.host ?? '').split(':')[0];
    hits.push({ host, path: url.pathname, cookie: req.headers.cookie ?? '' });
    const send = (type, body, headers = {}) => {
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...headers });
      res.end(body);
    };
    const port = server.address().port;

    if (url.pathname === '/') {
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
    } else if (url.pathname === '/file') {
      send('application/octet-stream', FILE_BODY, {
        'content-disposition': 'attachment; filename="kuzgun-rapor.txt"',
        'content-length': Buffer.byteLength(FILE_BODY),
      });
    } else {
      send('application/javascript', '/* ok */');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}/`,
    hits,
    count: (path) => hits.filter((h) => h.path === path).length,
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))),
  };
}
