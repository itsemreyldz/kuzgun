// Cuts the recorded scenes into the four promo videos with FFmpeg: captions, title and end cards,
// a vertical layout for the reel. The videos are silent: nothing in them needs sound, and no music
// of unclear origin is used.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FFMPEG } from './capture.mjs';

const GREEN = '0x10B981';
const BG = '0x09090B';
const FPS = 60;

/** Seconds in a recorded clip (FFmpeg prints the duration when asked to open it). */
function seconds(file) {
  try {
    execFileSync(FFMPEG, ['-hide_banner', '-i', file], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  } catch (e) {
    const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(e.stderr));
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  throw new Error(`cannot read ${file}`);
}

/** Wrap a caption for the narrow layout. */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

/** The four videos: what is shown, for how long, with which caption. `len` and `speed` are of the clip. */
const S = (clip, from, len, speed, caption, zoom) => ({ kind: 'clip', clip, from, len, speed, caption, zoom });
const CARD = (kind, duration) => ({ kind, duration });

const MODEL = 'Örnek model yanıtı: gerçek bir yapay zekâ modeli değil, uygulamayı denemek için yerel bir sunucu';

export const VIDEOS = [
  {
    file: 'kuzgun-v2-hero-trailer.mp4',
    layout: 'wide',
    parts: [
      CARD('title', 3.5),
      S('unlock', 0, 6.5, 1.5, 'Ana parolayla açılan şifreli kasa'),
      S('browse', 0, 4.5, 1, 'Sayfa açılırken izleyiciler daha ağa çıkmadan durur'),
      S('xray', 0, 5.8, 1, 'X-Ray: engellenen her isteği tek tek görün'),
      S('shield', 0, 6.4, 1, 'Siteye özel Kalkan ve sekme kapanınca otomatik silme'),
      S('split', 0, 9.6, 2, 'Yan yana iki sayfa'),
      S('palette', 0, 3.5, 1, 'Ctrl K: her şey tek yerde'),
      S('canvas', 0, 10.2, 1.6, 'Çalışma tuvali: canlı sayfa ve notlar bir arada'),
      S('agent', 0, 17.8, 1.8, 'Otonom ajan okur; basmadan önce her seferinde sorar (örnek model)'),
      S('fingerprint', 3.2, 5.4, 1.3, 'Kasa yalnız parmak iziyle açılır; PIN kabul edilmez'),
      CARD('end', 4),
    ],
  },
  {
    file: 'kuzgun-v2-vertical-reel.mp4',
    layout: 'tall',
    parts: [
      CARD('title', 2),
      S('browse', 2.4, 3.6, 1.2, 'Daha açılırken izleyiciler durur', [560, 0, 1280]),
      S('xray', 0, 5.8, 1.3, 'Engellenen altı isteğin hepsi listede', [960, 60, 960]),
      S('shield', 0, 6.4, 1.5, 'Çıkınca site verisi silinir', [0, 80, 960]),
      S('agent', 0, 17.8, 2.5, 'Ajan basmadan önce sorar (örnek model)', [960, 60, 960]),
      S('canvas', 0, 10.2, 2, 'Tuvalde canlı sayfa ve not', [0, 50, 1100]),
      CARD('end', 3),
    ],
  },
  {
    file: 'kuzgun-v2-ai-canvas-demo.mp4',
    layout: 'wide',
    parts: [
      CARD('title-ai', 2.5),
      S('palette', 0, 4.7, 1.3, 'Ctrl K ile bir araç bulun'),
      S('canvas', 0, 10.4, 1.2, 'Çalışma tuvali: canlı sayfa kartı ve not kartı'),
      S('agent', 0, 17.8, 1.5, 'Otonom ajan: okur, sorar, siz izin verince basar (örnek model)'),
      CARD('end', 3),
    ],
  },
  {
    file: 'kuzgun-v2-privacy-biometric.mp4',
    layout: 'wide',
    parts: [
      CARD('title-privacy', 2),
      S('browse', 0, 4.3, 1.2, 'İzleyici ve reklam istekleri sayfa açılırken durur'),
      S('xray', 0, 5.8, 1.4, 'X-Ray: ne engellendi, hangi türde'),
      S('shield', 0, 6.4, 1.2, 'Auto-Shred: sekme kapanınca çerez ve yerel veri silinir'),
      S('fingerprint', 2, 6.7, 1, 'Biyometrik kasa: parmak izi şart, Windows PIN’i kabul edilmez'),
      CARD('end', 3),
    ],
  },
];

/** [file name, scene, second]: the screens shown on the site and in the README. */
export const STILLS = [
  ['kalkan', 'shield', 3.2],
  ['xray', 'xray', 3.6],
  ['ajan', 'agent', 16.4],
  ['tuval', 'canvas', 9.2],
  ['biyometrik-kasa', 'fingerprint', 6.2],
  ['yan-yana', 'split', 6],
];

export async function cutAll({ root, raw }) {
  const work = join(raw, 'work');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  for (const f of ['segoeui.ttf', 'segoeuib.ttf']) copyFileSync(join('C:/Windows/Fonts', f), join(work, f));
  copyFileSync(join(root, 'desktop-client', 'src-tauri', 'icons', 'icon.png'), join(work, 'emblem.png'));

  const run = (args) => {
    try {
      execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: raw, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) {
      throw new Error(`ffmpeg failed: ${String(e.stderr).slice(0, 1200)}`);
    }
  };
  const encode = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an'];
  const text = (name, content) => {
    writeFileSync(join(work, name), content, 'utf8');
    return `work/${name}`;
  };
  const draw = (file, { size, color = 'white', x = '(w-text_w)/2', y, bold = false, spacing = 12 }) =>
    `drawtext=fontfile=work/${bold ? 'segoeuib' : 'segoeui'}.ttf:textfile=${file}:fontcolor=${color}:fontsize=${size}:x=${x}:y=${y}:line_spacing=${spacing}`;

  /** A title or end card, 1920x1080 or 1080x1920. */
  const card = (part, index, tall) => {
    const [w, h] = tall ? [1080, 1920] : [1920, 1080];
    const out = `work/seg-${index}.mp4`;
    const kinds = {
      title: ['KUZGUN 2.0', 'Kasası sizde kalan tarayıcı', 'The browser whose vault stays with you'],
      'title-ai': ['Yapay zekâ, ajan ve tuval', 'Hepsi cihazınızda; sizin onayınızla', 'KUZGUN 2.0'],
      'title-privacy': ['Gizlilik ve biyometrik kasa', 'Kalkan, otomatik silme, yalnız parmak izi', 'KUZGUN 2.0'],
      end: ['KUZGUN 2.0', 'Sıfır sunucu · Sıfır telemetri · Sıfır iz', 'Windows ve Android'],
    }[part.kind];
    const t1 = text(`card-${index}-1.txt`, tall ? wrap(kinds[0], 16) : kinds[0]);
    const t2 = text(`card-${index}-2.txt`, tall ? (kinds[1].includes(' · ') ? kinds[1].replaceAll(' · ', '\n') : wrap(kinds[1], 28)) : kinds[1]);
    const t3 = text(`card-${index}-3.txt`, kinds[2]);
    const base = tall ? 760 : 470;
    const filter = [
      `[1:v]scale=${tall ? 260 : 220}:-1[e]`,
      `[0:v][e]overlay=(W-w)/2:${tall ? 470 : 190}[b]`,
      `[b]${draw(t1, { size: tall ? 96 : 104, y: base, bold: true })},${draw(t2, { size: tall ? 48 : 46, y: base + (tall ? 230 : 170), color: GREEN })},${draw(t3, { size: 34, y: base + (tall ? 520 : 270), color: '0x9CA3AF' })},fade=t=in:st=0:d=0.3,fade=t=out:st=${part.duration - 0.3}:d=0.3[v]`,
    ].join(';');
    run(['-f', 'lavfi', '-i', `color=c=${BG}:s=${w}x${h}:r=${FPS}:d=${part.duration}`, '-i', 'work/emblem.png', '-filter_complex', filter, '-map', '[v]', '-t', String(part.duration), ...encode, out]);
    return out;
  };

  /** A recorded scene with its caption. */
  const clip = (part, index, tall) => {
    const file = join(raw, `${part.clip}.mkv`);
    const have = seconds(file);
    const from = Math.min(part.from, Math.max(0, have - 1));
    const len = Math.min(part.len, have - from - 0.05);
    const duration = len / part.speed;
    const out = `work/seg-${index}.mp4`;
    const cap = text(`cap-${index}.txt`, tall ? wrap(part.caption, 20) : part.caption);
    const trim = `trim=start=${from}:duration=${len},setpts=(PTS-STARTPTS)/${part.speed},fps=${FPS}`;
    const fades = `fade=t=in:st=0:d=0.25,fade=t=out:st=${Math.max(0, duration - 0.25).toFixed(3)}:d=0.25`;
    let filter;
    if (!tall) {
      filter =
        `[0:v]${trim},drawbox=x=0:y=ih-124:w=iw:h=124:color=${BG}@0.88:t=fill,drawbox=x=0:y=ih-124:w=iw:h=3:color=${GREEN}:t=fill,` +
        `${draw(cap, { size: 46, y: 'h-124+(124-text_h)/2', bold: true })},${fades}[v]`;
    } else {
      const [x, y, w] = part.zoom ?? [0, 0, 1920];
      const h = Math.round((w * 9) / 16);
      filter =
        `[0:v]${trim},crop=${w}:${h}:${x}:${Math.min(y, 1080 - h)},scale=1080:608:flags=lanczos[f];` +
        `color=c=${BG}:s=1080x1920:r=${FPS},` +
        `drawbox=x=0:y=0:w=1080:h=8:color=${GREEN}:t=fill[b];[b][f]overlay=0:520:shortest=1[c];` +
        `[c]${draw(text(`brand-${index}.txt`, 'KUZGUN 2.0'), { size: 56, y: 250, bold: true })},` +
        `${draw(cap, { size: 66, y: 1230, bold: true, spacing: 16 })},` +
        `${draw(text(`tag-${index}.txt`, 'Kasası sizde kalan tarayıcı'), { size: 36, y: 1740, color: GREEN })},${fades}[v]`;
    }
    run(['-i', `${part.clip}.mkv`, '-filter_complex', filter, '-map', '[v]', '-t', duration.toFixed(3), ...encode, out]);
    return { out, duration };
  };

  const finished = [];
  for (const video of VIDEOS) {
    const tall = video.layout === 'tall';
    const segments = [];
    let total = 0;
    video.parts.forEach((part, i) => {
      const index = `${video.file.replace(/\W+/g, '-')}-${i}`;
      if (part.kind === 'clip') {
        const made = clip(part, index, tall);
        segments.push(made.out);
        total += made.duration;
      } else {
        segments.push(card(part, index, tall));
        total += part.duration;
      }
    });
    const list = text(`${video.file}.txt`, segments.map((s) => `file '${s.replace('work/', '')}'`).join('\n'));
    const out = join(root, 'assets', 'videos', video.file);
    mkdirSync(join(root, 'assets', 'videos'), { recursive: true });
    run(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an', '-movflags', '+faststart', out]);
    console.log(`${video.file}: ${total.toFixed(1)} s`);
    finished.push({ video, out });
  }

  // Still frames for the site and the README, taken from the recorded scenes.
  const shots = join(root, 'website', 'assets', 'shots');
  mkdirSync(shots, { recursive: true });
  for (const [name, clipName, at] of STILLS) {
    run(['-ss', String(at), '-i', `${clipName}.mkv`, '-frames:v', '1', '-compression_level', '9', join(shots, `${name}.png`)]);
  }

  // The same files go beside the website's pages, with a still frame for each (the video's poster).
  const site = join(root, 'website', 'assets', 'videos');
  mkdirSync(site, { recursive: true });
  for (const { video, out } of finished) {
    copyFileSync(out, join(site, video.file));
    const poster = join(site, video.file.replace(/\.mp4$/, '.jpg'));
    run(['-ss', video.layout === 'tall' ? '10' : '12', '-i', out, '-frames:v', '1', '-q:v', '3', poster]);
  }
  if (!existsSync(join(root, 'assets', 'videos'))) throw new Error('no videos written');
}
