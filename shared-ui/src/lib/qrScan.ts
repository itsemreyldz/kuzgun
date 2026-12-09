// Reading a pairing QR code with the computer's camera. Decoding is plain script (jsQR): no
// browser barcode API is needed, and nothing leaves the window.

import jsQR from 'jsqr';

export interface Frame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** The text of the QR code in a camera frame; `null` when there is none. */
export function readQr(frame: Frame): string | null {
  // KUZGUN draws black on white whatever the theme, so inverted symbols are not tried (it also
  // makes a frame that is mostly dark cheap to refuse).
  return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

/** Device pairing link (`kuzgun-sync://ip:port#code`); a QR code that is anything else is not used. */
export function pairingLinkIn(text: string, scheme = 'kuzgun-sync://'): string | null {
  const link = text.trim();
  const rest = link.startsWith(scheme) ? link.slice(scheme.length) : '';
  return rest.includes('#') && !rest.startsWith('#') && !rest.endsWith('#') ? link : null;
}
