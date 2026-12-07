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

let body = '';
// UTF-16 code units, which is what \uN expects (N is a signed 16-bit number).
for (let i = 0; i < text.length; i++) {
  const code = text.charCodeAt(i);
  const char = text[i];
  if (char === '\n') body += '\\par\n';
  else if (char === '\\' || char === '{' || char === '}') body += `\\${char}`;
  else if (code < 128) body += char;
  else body += `\\u${code > 32767 ? code - 65536 : code}?`;
}

const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fmodern Consolas;}}\n\\f0\\fs16\n${body}}\n`;
writeFileSync(join(dir, 'EULA_TR_EN.rtf'), rtf, 'ascii');
