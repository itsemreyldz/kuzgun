import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { pairingLinkIn, readQr } from './qrScan';

/** A frame the way a camera hands it over: RGBA, with a quiet zone around the symbol. */
function frameOf(text: string, scale = 6, invert = false): { data: Uint8ClampedArray; width: number; height: number } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const side = (qr.modules.size + 8) * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const mx = Math.floor(x / scale) - 4;
      const my = Math.floor(y / scale) - 4;
      const dark = mx >= 0 && my >= 0 && mx < qr.modules.size && my < qr.modules.size && qr.modules.get(mx, my) === 1;
      const v = dark !== invert ? 0 : 255;
      data.set([v, v, v, 255], (y * side + x) * 4);
    }
  }
  return { data, width: side, height: side };
}

describe('reading a QR code from a camera frame', () => {
  const link = 'kuzgun-sync://192.168.1.20:51234#7K3M9QX2WV8RTB4HD5NA';

  it('returns the text of the symbol', () => {
    expect(readQr(frameOf(link))).toBe(link);
  });

  it('returns null for a frame without a symbol', () => {
    const blank = { data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 };
    expect(readQr(blank)).toBeNull();
  });

  it('does not read a light-on-dark symbol: only what KUZGUN itself draws is accepted', () => {
    expect(readQr(frameOf(link, 6, true))).toBeNull();
  });
});

describe('the pairing link inside what was scanned', () => {
  it('accepts a KUZGUN sync link on this network', () => {
    expect(pairingLinkIn('kuzgun-sync://192.168.1.20:51234#7K3M9QX2WV8RTB4HD5NA')).toBe('kuzgun-sync://192.168.1.20:51234#7K3M9QX2WV8RTB4HD5NA');
  });

  it('ignores spaces around it', () => {
    expect(pairingLinkIn('  kuzgun-sync://10.0.0.5:4000#ABCD  \n')).toBe('kuzgun-sync://10.0.0.5:4000#ABCD');
  });

  it.each(['https://example.com/', 'kuzgun-mesh://192.168.1.20:5000#ABCD', 'kuzgun-sync://192.168.1.20:5000', 'javascript:alert(1)', ''])(
    'refuses %j: any other code is not a pairing link',
    (text) => {
      expect(pairingLinkIn(text)).toBeNull();
    },
  );
});
