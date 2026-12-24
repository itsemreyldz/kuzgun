// A release server on this computer, with keys made for this run: what `latest.json` and the packages behind it do when
// they are right, late, cut off, damaged or signed by somebody else. The real keys and the real server take no part.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import http from 'node:http';

/** BLAKE3 of a whole buffer, as the manifest names its packages. */
export function blake3(data) {
  const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const ORDER = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
  const [START, END, PARENT, ROOT] = [1, 2, 4, 8];
  const compress = (cv, words, counter, length, flags) => {
    const v = Int32Array.from([...cv, ...IV.slice(0, 4), counter, Math.floor(counter / 2 ** 32), length, flags]);
    let m = words;
    const turn = (n, by) => (n >>> by) | (n << (32 - by));
    const g = (a, b, c, d, x, y) => {
      v[a] = v[a] + v[b] + x;
      v[d] = turn(v[d] ^ v[a], 16);
      v[c] = v[c] + v[d];
      v[b] = turn(v[b] ^ v[c], 12);
      v[a] = v[a] + v[b] + y;
      v[d] = turn(v[d] ^ v[a], 8);
      v[c] = v[c] + v[d];
      v[b] = turn(v[b] ^ v[c], 7);
    };
    for (let round = 0; round < 7; round++) {
      g(0, 4, 8, 12, m[0], m[1]);
      g(1, 5, 9, 13, m[2], m[3]);
      g(2, 6, 10, 14, m[4], m[5]);
      g(3, 7, 11, 15, m[6], m[7]);
      g(0, 5, 10, 15, m[8], m[9]);
      g(1, 6, 11, 12, m[10], m[11]);
      g(2, 7, 8, 13, m[12], m[13]);
      g(3, 4, 9, 14, m[14], m[15]);
      m = ORDER.map((i) => m[i]);
    }
    return Array.from({ length: 8 }, (_, i) => v[i] ^ v[i + 8]);
  };
  const wordsOf = (bytes) => {
    const block = Buffer.alloc(64);
    bytes.copy(block);
    return Array.from({ length: 16 }, (_, i) => block.readInt32LE(i * 4));
  };
  const chunk = (bytes, index, root) => {
    let cv = IV;
    const blocks = Math.max(1, Math.ceil(bytes.length / 64));
    for (let i = 0; i < blocks; i++) {
      const part = bytes.subarray(i * 64, i * 64 + 64);
      const last = i === blocks - 1;
      cv = compress(cv, wordsOf(part), index, part.length, (i === 0 ? START : 0) | (last ? END | (root ? ROOT : 0) : 0));
    }
    return cv;
  };
  const tree = (from, to, root) => {
    if (to - from <= 1024) return chunk(data.subarray(from, to), from / 1024, root);
    const left = 1024 * 2 ** Math.floor(Math.log2(Math.ceil((to - from) / 1024) - 1));
    return compress(IV, [...tree(from, from + left, false), ...tree(from + left, to, false)], 0, 64, PARENT | (root ? ROOT : 0));
  };
  const out = Buffer.alloc(32);
  tree(0, data.length, true).forEach((word, i) => out.writeInt32LE(word, i * 4));
  return out.toString('hex');
}

const b64 = (x) => Buffer.from(x).toString('base64');
const rawKey = (key) => key.export({ format: 'der', type: 'spki' }).subarray(-32);

/** A key pair in the form of the package signatures (minisign, as Tauri writes them). */
function packageKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const id = randomBytes(8);
  return {
    pub: b64(`untrusted comment: test key\n${b64(Buffer.concat([Buffer.from('Ed'), id, rawKey(publicKey)]))}\n`),
    sign(data) {
      const signature = sign(null, createHash('blake2b512').update(data).digest(), privateKey);
      const comment = 'timestamp:1\tfile:test.exe';
      const whole = sign(null, Buffer.concat([signature, Buffer.from(comment)]), privateKey);
      return b64(`untrusted comment: test signature\n${b64(Buffer.concat([Buffer.from('ED'), id, signature]))}\ntrusted comment: ${comment}\n${b64(whole)}\n`);
    },
  };
}

/**
 * `plan` may be changed at any time:
 * `version`, `notes`, `beta` (a version only that channel offers), `status` (answer with this code), `forge` ('manifest' or
 * 'package': signed with a key KUZGUN does not know), `damage` (bytes that are not what was signed), `cut` (end after this
 * share), `slow` (milliseconds between pieces).
 */
export async function startReleases(plan = {}) {
  const manifestKey = generateKeyPairSync('ed25519');
  const stranger = generateKeyPairSync('ed25519');
  const packages = packageKey();
  const strangers = packageKey();
  const body = randomBytes(3 * 1024 * 1024);
  const hash = blake3(body);
  const seen = [];
  const manifest = (version) =>
    JSON.stringify({
      version,
      notes: plan.notes ?? '',
      pub_date: '2026-12-24T09:00:00Z',
      platforms: { 'windows-x86_64': { url: `${base}/package.exe`, signature: (plan.forge === 'package' ? strangers : packages).sign(body), blake3: hash, size: body.length } },
    });
  const server = http.createServer(async (req, res) => {
    seen.push(req.url);
    if (plan.status) return res.writeHead(plan.status).end('no');
    const [, channel, file] = req.url.split('/');
    if (file?.startsWith('latest.json')) {
      const text = manifest((channel === 'beta' && plan.beta) || plan.version);
      if (file === 'latest.json') return res.writeHead(200, { 'content-type': 'application/json' }).end(text);
      return res.end(b64(sign(null, Buffer.from(text), (plan.forge === 'manifest' ? stranger : manifestKey).privateKey)));
    }
    if (channel !== 'package.exe') return res.writeHead(404).end();
    const sent = plan.damage ? Buffer.concat([body.subarray(0, -1), Buffer.from([body.at(-1) ^ 1])]) : body;
    res.writeHead(200, { 'content-length': sent.length });
    const step = 128 * 1024;
    for (let at = 0; at < sent.length && !res.destroyed; at += step) {
      if (plan.cut && at >= sent.length * plan.cut) return res.destroy();
      res.write(sent.subarray(at, at + step));
      if (plan.slow) await new Promise((go) => setTimeout(go, plan.slow));
    }
    res.end();
  });
  await new Promise((up) => server.listen(0, '127.0.0.1', up));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    plan,
    size: body.length,
    /** How often the package was asked for. */
    fetched: () => seen.filter((u) => u === '/package.exe').length,
    env: { KUZGUN_E2E_UPDATE_SERVER: base, KUZGUN_E2E_UPDATE_KEY: rawKey(manifestKey.publicKey).toString('base64'), KUZGUN_E2E_UPDATE_SIGNER: packages.pub },
    close: () => (server.closeAllConnections(), new Promise((down) => server.close(down))),
  };
}
