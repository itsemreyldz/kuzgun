// Builds the installer licence (RTF) from the UTF-8 text.
//
// Tauri would wrap the .txt in a Windows-1252 RTF byte for byte, which garbles
// Turkish letters and makes WiX reject the file. An ASCII RTF with \uN escapes
// reads correctly in both the NSIS and the MSI licence page.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri');
const text = readFileSync(join(dir, 'EULA_TR_EN.txt'), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

// UTF-16 code units, which is what \uN expects (N is a signed 16-bit number).
const escaped = (line) =>
  Array.from({ length: line.length }, (_, i) => {
    const code = line.charCodeAt(i);
    if (/[\\{}]/.test(line[i])) return `\\${line[i]}`;
    return code < 128 ? line[i] : `\\u${code > 32767 ? code - 65536 : code}?`;
  }).join('');

// The text file draws its headings with rules and wraps by hand; here headings are bold and Windows wraps.
const lines = text.split('\n');
const rule = (line) => /^=+$/.test(line ?? '');
let body = '';
lines.forEach((line, i) => {
  if (rule(line)) return;
  const heading = i === 0 || rule(lines[i - 1]) || /^\d+\. /.test(line);
  if (heading) body += `{\\b ${escaped(line.trim())}}\\par\n`;
  else if (!line.trim()) body += '\\par\n';
  else body += `${escaped(line.trim())}${lines[i + 1]?.trim() && !rule(lines[i + 1]) && i > 1 ? ' \n' : '\\par\n'}`;
});

// One line: Tauri puts this into an RTF of its own for the MSI and makes a paragraph of every line break in it.
const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss Segoe UI;}}\\pard\\sa0\\sl240\\slmult1\\f0\\fs18 ${body.replaceAll('\\par\n', '\\par ').replaceAll('\n', '')}}`;
writeFileSync(join(dir, 'EULA_TR_EN.rtf'), rtf, 'ascii');
