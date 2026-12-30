// Draws KUZGUN's own wallpapers as SVG: node scripts/wallpapers.mjs
// Everything here is drawn by this file (no photograph, no outside picture), so a picture is a few KB,
// sharp on every screen. Licence: that of the project. The choices show ready-made small copies (small/*.webp): drawing
// every whole picture for a row of thumbnails held the settings up for a third of a second.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { draw as shoot } from './brand.mjs';

const OUT = fileURLToPath(new URL('../shared-ui/src/assets/wallpapers/', import.meta.url));
const W = 2560;
const H = 1600;
const n = (v) => Number(v.toFixed(1));

/** The same numbers every time: a picture must not change because it was drawn again. */
function dice(seed) {
  let s = seed >>> 0;
  return (low = 0, high = 1) => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    const t = Math.imul(s ^ (s >>> 13), 3266489917) >>> 0;
    return low + (((t ^ (t >>> 16)) >>> 0) / 4294967296) * (high - low);
  };
}

/** A smooth curve through points (Catmull-Rom as Béziers). */
function curve(points) {
  let d = `M${n(points[0][0])} ${n(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, e] = [points[i - 1] ?? points[i], points[i], points[i + 1], points[i + 2] ?? points[i + 1]];
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return d;
}
const filled = (points, base = H) => `${curve(points)}V${base}H${n(points[0][0])}Z`;

/** A skyline: `rough` is its height, `teeth` how many turns it takes. */
function ridge(seed, y, rough, teeth, sharp = 0.5) {
  const roll = dice(seed);
  const points = [];
  for (let i = 0; i <= teeth; i++) {
    const x = -80 + ((W + 160) * i) / teeth;
    points.push([x, y - (i % 2 ? roll(0.45, 1) : roll(0, 0.35)) * rough - Math.sin(i * 0.9 + seed) * rough * (1 - sharp) * 0.4]);
  }
  if (sharp < 0.88) return filled(points);
  // Rock breaks instead of flowing: straight faces, with a shoulder on the way.
  const broken = points.flatMap(([x, py], i) => (i ? [[(x + points[i - 1][0]) / 2 + roll(-40, 40), (py + points[i - 1][1]) / 2 + roll(-0.12, 0.12) * rough], [x, py]] : [[x, py]]));
  return `M${broken.map(([x, py]) => `${n(x)} ${n(py)}`).join('L')}V${H}H${n(broken[0][0])}Z`;
}
const wave = (y, height, length, phase) => filled(Array.from({ length: Math.ceil(W / (length / 4)) + 3 }, (_, i) => [-length / 4 + (i * length) / 4, y + Math.sin(((i + phase) * Math.PI) / 2) * height]));

const linear = (id, stops, [x1, y1, x2, y2] = [0, 0, 0, 1]) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('')}</linearGradient>`;
const radial = (id, stops) => `<radialGradient id="${id}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
/** Soft light without a filter: a radial gradient that fades to nothing. */
const glow = (id, cx, cy, rx, ry = rx, turn = 0) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${id})"${turn ? ` transform="rotate(${turn} ${cx} ${cy})"` : ''}/>`;
const fading = (id, colour, strength = 1) => radial(id, [[0, colour, strength], [0.45, colour, strength * 0.42], [1, colour, 0]]);
const full = (fill) => `<path d="M0 0H${W}V${H}H0Z" fill="${fill}"/>`;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>\n`;

/** The Lycian coast: haze, headlands, a still bay, and a limestone cliff with the pointed doors cut into it. */
function lykia(c) {
  const roll = dice(11);
  const glints = Array.from({ length: 46 }, () => {
    const y = roll(980, 1520);
    const near = (y - 960) / 600;
    const x = 980 + roll(-1, 1) * (180 + near * 620);
    return `<path d="M${n(x)} ${n(y)}h${n(40 + near * roll(60, 260))}" stroke-width="${n(1.5 + near * 4)}" opacity="${n(roll(0.15, 0.6))}"/>`;
  }).join('');
  const cliff = filled([[1570, 1250], [1640, 1090], [1720, 905], [1800, 860], [1880, 690], [1990, 640], [2080, 470], [2220, 420], [2340, 300], [2480, 268], [2680, 180]], 1240);
  const lit = filled([[1905, 1250], [1985, 1060], [2050, 850], [2110, 700], [2210, 560], [2330, 470], [2440, 380], [2680, 300]], 1240);
  // A door: a pointed arch over a frame, the way the tombs of Myra and Telmessos stand in the rock.
  const door = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 120V44C0 20 20 8 27 -14C34 8 54 20 54 44V120Z" fill="${c.door}" opacity=".55"/><path d="M12 120V50C12 32 24 24 27 10C30 24 54 32 54 50V120Z" fill="${c.door}"/></g>`;
  return svg(
    linear('s', c.sky) + linear('w', c.sea) + fading('g', c.sun, c.sunStrength) + linear('r', [[0, c.rockTop], [1, c.rockFoot]]) + linear('l', [[0, c.litTop], [1, c.litFoot]], [0, 0, 1, 1]) + linear('m', c.mist),
    full('url(#s)') + glow('g', 980, 900, 1250, 760) + `<circle cx="980" cy="${c.discY}" r="${c.discR}" fill="${c.disc}"/>` +
      `<path d="${ridge(3, 905, 210, 11, 0.7)}" fill="${c.far}"/><path d="${ridge(8, 935, 150, 9, 0.6)}" fill="${c.mid}"/>` +
      `<path d="${filled([[-80, 770], [120, 742], [300, 800], [430, 846], [560, 900], [700, 938], [860, 962]], 970)}" fill="${c.near}"/>` +
      `<path d="M0 958H${W}V${H}H0Z" fill="url(#w)"/><path d="M0 900H${W}V1040H0Z" fill="url(#m)"/>` +
      `<g fill="none" stroke="${c.glint}" stroke-linecap="round">${glints}</g>` +
      `<path d="${cliff}" fill="url(#r)"/><path d="${lit}" fill="url(#l)"/>` +
      door(2150, 760, 0.9) + door(2262, 742, 1.05) + door(2392, 716, 1.15) + door(2242, 612, 0.72) + door(2338, 588, 0.78) +
      `<path d="${filled([[1560, 1262], [1700, 1206], [1880, 1186], [2060, 1202], [2240, 1168], [2440, 1186], [2680, 1150]], 1262)}" fill="${c.foot}"/>` +
      `<path d="${wave(1268, 9, 760, 1)}" fill="${c.shallow}" opacity=".5"/><path d="${wave(1396, 14, 980, 2.4)}" fill="${c.shallow}" opacity=".34"/><path d="${wave(1520, 18, 1240, 0.3)}" fill="${c.deep}" opacity=".3"/>`,
  );
}

/** One calm line of light over layers of rock, and a single mark on it. */
function horizon(c) {
  const rock = [[1010, 120, 5, 41, 0.35], [1130, 150, 4, 17, 0.4], [1270, 170, 5, 29, 0.45], [1430, 180, 4, 7, 0.5]];
  return svg(
    linear('s', c.sky) + fading('g', c.glow, c.strength) + linear('h', [[0, c.line, 0], [0.32, c.line, 0.55], [0.62, c.line, 1], [0.86, c.line, 0.4], [1, c.line, 0]], [0, 0, 1, 0]) + fading('m', c.mark, 0.9),
    full('url(#s)') + glow('g', 1560, 905, 1500, 420) + `<path d="M0 904H${W}V907H0Z" fill="url(#h)"/>` + glow('m', 1560, 905, 150, 34) + `<circle cx="1560" cy="905" r="6" fill="${c.mark}"/>` +
      rock.map(([y, rough, teeth, seed, sharp], i) => `<path d="${ridge(seed, y, rough, teeth, sharp)}" fill="${c.rock[i]}"/>`).join(''),
  );
}

const pictures = {
  'lykia-day': () => lykia({
    sky: [[0, '#CFE6EC'], [0.34, '#E9F2F0'], [0.6, '#FBF5EA']], sea: [[0, '#A9DDDC'], [0.3, '#5FC1C8'], [0.68, '#2A93AE'], [1, '#1C6F94']], mist: [[0, '#FBF5EA', 0], [0.42, '#FBF7EF', 0.75], [1, '#CDEBE8', 0]],
    sun: '#FFF6DF', sunStrength: 0.95, disc: '#FFFDF6', discR: 54, discY: 400, far: '#D5E3E4', mid: '#BBD3D6', near: '#93B8BE', glint: '#FFFFFF',
    rockTop: '#F4EEE1', rockFoot: '#C9C3B3', litTop: '#FFFCF4', litFoot: '#E4DCCB', door: '#CFC6B2', foot: '#D9D1BF', shallow: '#BFEBE5', deep: '#0F5C80',
  }),
  'lykia-dusk': () => lykia({
    sky: [[0, '#0B1A33'], [0.32, '#1D3A5C'], [0.5, '#5A6684'], [0.6, '#C99A86']], sea: [[0, '#8A7F8F'], [0.22, '#33587A'], [0.6, '#123A5A'], [1, '#081E36']], mist: [[0, '#D9A48A', 0], [0.42, '#D8A58F', 0.5], [1, '#43617F', 0]],
    sun: '#F2B48C', sunStrength: 0.62, disc: '#FCE6CC', discR: 44, discY: 842, far: '#4B5C7B', mid: '#334A6A', near: '#1E3554', glint: '#F7D3B4',
    rockTop: '#3A4A66', rockFoot: '#101F37', litTop: '#6C6B80', litFoot: '#22334F', door: '#1B2A45', foot: '#0C1A2F', shallow: '#4E7E97', deep: '#04101F',
  }),
  'horizon-day': () => horizon({
    sky: [[0, '#D9DDF3'], [0.34, '#E6E0F4'], [0.565, '#F8E9EC'], [0.6, '#EDE2F1'], [1, '#CFCBE6']], glow: '#FFF3E6', strength: 0.95, line: '#FFFFFF', mark: '#FFFFFF', rock: ['#C9C3E2', '#B1ABD2', '#9791BF', '#7D78AA'],
  }),
  'horizon-dusk': () => horizon({
    sky: [[0, '#090E1F'], [0.3, '#131A36'], [0.5, '#2C2D57'], [0.565, '#6A5B8C'], [0.6, '#3A3560'], [1, '#12162C']], glow: '#C9A7D8', strength: 0.5, line: '#F3DCEB', mark: '#FFF6F0', rock: ['#2A2B52', '#1F2243', '#161A35', '#0E1226'],
  }),
  minimal: () => svg(linear('a', [[0, '#DDE4F3'], [1, '#B9C6E4']]) + fading('b', '#FFFFFF', 0.85), full('url(#a)') + glow('b', 700, 380, 1300, 900) + `<circle cx="1830" cy="980" r="430" fill="#8FA4D6" opacity=".34"/><path d="${filled([[-80, 1330], [700, 1270], [1500, 1360], [2640, 1230]])}" fill="#8397CB" opacity=".38"/>`),
  abstract: () => {
    const roll = dice(5);
    const tones = ['#5B4BB7', '#7E63D1', '#A488E4', '#D0A9E8', '#F0C7DB', '#F6DCD6'];
    return svg(linear('a', [[0, '#2A2461'], [1, '#6B58C4']], [0, 0, 1, 1]) + fading('b', '#F8C9D8', 0.7), full('url(#a)') + tones.map((t, i) => `<path d="${filled([[-80, 420 + i * 200], [500, 300 + i * 215 + roll(-60, 60)], [1150, 620 + i * 170 + roll(-70, 70)], [1800, 350 + i * 205 + roll(-60, 60)], [2640, 560 + i * 165]])}" fill="${t}" opacity="${0.5 + i * 0.07}"/>`).join('') + glow('b', 1950, 380, 900, 700));
  },
  glass: () => {
    const pane = (x, y, w, h, turn, i) => `<g transform="rotate(${turn} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="90" fill="url(#p${i % 2})"/><rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="88" fill="none" stroke="#FFFFFF" stroke-opacity=".5" stroke-width="3"/></g>`;
    return svg(linear('a', [[0, '#C7DDF2'], [0.5, '#8FB6E0'], [1, '#5F8CC8']], [0, 0, 1, 1]) + linear('p0', [[0, '#FFFFFF', 0.62], [1, '#FFFFFF', 0.08]], [0, 0, 1, 1]) + linear('p1', [[0, '#DDF3FF', 0.5], [1, '#3D6DB5', 0.12]], [0, 0, 1, 1]) + fading('b', '#FFFFFF', 0.8), full('url(#a)') + glow('b', 520, 300, 1000, 800) + pane(300, 520, 820, 1180, -18, 0) + pane(880, 250, 860, 1300, -18, 1) + pane(1500, 60, 820, 1240, -18, 0));
  },
  pastel: () => svg(fading('a', '#FFC9D6', 0.95) + fading('b', '#C9DBFF', 0.95) + fading('c', '#FFE7BE', 0.95) + fading('d', '#D3F0DD', 0.9), full('#FBF1F1') + glow('a', 420, 330, 1250, 950) + glow('b', 2150, 420, 1300, 1000) + glow('c', 700, 1450, 1200, 850) + glow('d', 2100, 1500, 1150, 850)),
  aurora: () => {
    const roll = dice(21);
    const stars = Array.from({ length: 90 }, () => `<circle cx="${n(roll(0, W))}" cy="${n(roll(0, 820))}" r="${n(roll(0.8, 2.4))}" opacity="${n(roll(0.2, 0.9))}"/>`).join('');
    return svg(linear('a', [[0, '#071425'], [0.62, '#0D3040'], [1, '#0B2230']]) + fading('b', '#4BE3B0', 0.62) + fading('c', '#5AA9F0', 0.5) + fading('d', '#A57BEA', 0.45), full('url(#a)') + `<g fill="#EAF6FF">${stars}</g>` + glow('b', 900, 640, 1250, 260, -14) + glow('c', 1650, 470, 1150, 230, -10) + glow('d', 2050, 260, 900, 200, -16) + glow('b', 420, 860, 760, 170, -8) + `<path d="${ridge(4, 1330, 260, 13, 0.75)}" fill="#0A2230"/><path d="${ridge(9, 1480, 200, 10, 0.7)}" fill="#061721"/>`);
  },
  ocean: () => svg(linear('a', [[0, '#8ED0E4'], [0.25, '#2F86B4'], [0.65, '#0E4A7C'], [1, '#062747']]) + fading('b', '#E6FBFF', 0.75), full('url(#a)') + glow('b', 1300, -40, 1500, 620) + [0, 1, 2, 3, 4, 5].map((i) => `<path d="${wave(420 + i * 205, 34 + i * 7, 900 + i * 170, i * 1.3)}" fill="${['#5DB5D4', '#3A97C2', '#2279AB', '#155F92', '#0C4776', '#073257'][i]}" opacity=".5"/>`).join('')),
  mountain: () => svg(linear('a', [[0, '#AFC2E4'], [0.55, '#E3E6F1'], [0.8, '#F6EDE9']]) + fading('b', '#FFF4E8', 0.95), full('url(#a)') + glow('b', 760, 720, 1100, 700) + [['#C3CDE3', 960, 420, 9, 2], ['#9FAED0', 1120, 400, 8, 13], ['#7587B4', 1290, 370, 9, 6], ['#4D6091', 1450, 330, 8, 17], ['#2E3F6B', 1600, 270, 10, 23]].map(([f, y, r, t, s]) => `<path d="${ridge(s, y, r, t * 2 + 1, 0.9)}" fill="${f}"/>`).join('')),
  landscape: () => svg(linear('a', [[0, '#BFDCE6'], [0.5, '#F3EFD9']]) + fading('b', '#FFF6D0', 0.95), full('url(#a)') + glow('b', 1750, 640, 1100, 640) + [['#C6D3B4', 860, 90, 5, 3], ['#A9BE8E', 990, 130, 4, 8], ['#86A36B', 1140, 150, 5, 12], ['#66874F', 1310, 150, 4, 5], ['#476A3A', 1480, 150, 5, 19]].map(([f, y, r, t, s]) => `<path d="${ridge(s, y, r, t, 0.1)}" fill="${f}"/>`).join('')),
  mono: () => svg(linear('a', [[0, '#F1F2F3'], [1, '#CBCDD1']]), full('url(#a)') + [0, 1, 2, 3, 4].map((i) => `<path d="${filled([[-80, 700 + i * 180], [620, 560 + i * 190], [1350, 860 + i * 150], [2050, 640 + i * 185], [2640, 760 + i * 165]])}" fill="${['#D8DADD', '#C2C5C9', '#A6A9AF', '#85888F', '#62656C'][i]}" opacity=".62"/>`).join('')),
  night: () => {
    const roll = dice(77);
    const stars = Array.from({ length: 190 }, () => `<circle cx="${n(roll(0, W))}" cy="${n(roll(0, 1250))}" r="${n(roll(0.7, 2.7))}" opacity="${n(roll(0.15, 0.95))}"/>`).join('');
    return svg(linear('a', [[0, '#070A18'], [0.6, '#141A38'], [1, '#28305C']]) + fading('b', '#6C74C8', 0.42) + fading('c', '#C98BB8', 0.26), full('url(#a)') + glow('b', 1500, 620, 1500, 330, -24) + glow('c', 1050, 860, 1000, 210, -24) + `<g fill="#F2F4FF">${stars}</g><path d="${ridge(31, 1500, 180, 12, 0.6)}" fill="#05070F"/>`);
  },
  metal: () => svg(linear('a', [[0, '#3C3F44'], [0.28, '#8B8F96'], [0.42, '#C9CCD1'], [0.56, '#7A7E85'], [1, '#2B2D31']], [0, 0, 1, 1]) + linear('b', [[0, '#FFFFFF', 0], [0.5, '#FFFFFF', 0.42], [1, '#FFFFFF', 0]], [0, 0, 1, 0]), full('url(#a)') + [0, 1, 2, 3, 4, 5].map((i) => `<path d="${curve([[-80, 260 + i * 230], [640, 140 + i * 240], [1400, 420 + i * 215], [2640, 180 + i * 235]])}" fill="none" stroke="url(#b)" stroke-width="${3 + (i % 3) * 3}"/>`).join('')),
  wave: () => svg(linear('a', [[0, '#EAF7F9'], [1, '#C9E8EE']]) + fading('b', '#FFFFFF', 0.9), full('url(#a)') + glow('b', 1900, 260, 1200, 700) + [0, 1, 2, 3, 4].map((i) => `<path d="${wave(760 + i * 185, 74 - i * 7, 1700 - i * 130, i * 0.8)}" fill="${['#C0E4EC', '#9BD3E0', '#74BFD2', '#4FA6C0', '#3189A8'][i]}" opacity=".6"/>`).join('')),
};

mkdirSync(OUT, { recursive: true });
for (const [name, draw] of Object.entries(pictures)) writeFileSync(`${OUT}${name}.svg`, draw());

const [w, h] = [288, 180];
const names = Object.keys(pictures);
const sheet = names.map((name, i) => `<img src="data:image/svg+xml;base64,${Buffer.from(pictures[name]()).toString('base64')}" style="position:absolute;left:0;top:${i * h}px;width:${w}px;height:${h}px">`).join('');
const small = await shoot(`<body style="margin:0">${sheet}`, w, names.length * h, names.map((_, i) => ({ x: 0, y: i * h, width: w, height: h })));
mkdirSync(`${OUT}small`, { recursive: true });
names.forEach((name, i) => writeFileSync(`${OUT}small/${name}.webp`, small[i]));
console.log(`${names.length} wallpapers, small copies ${Math.round(small.reduce((n, b) => n + b.length, 0) / 1024)} KB`);
