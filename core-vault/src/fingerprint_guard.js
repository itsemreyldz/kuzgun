/* KUZGUN fingerprint guard — injected at document-start in every frame.
 * Adds session-stable noise to canvas / audio readbacks, masks WebGL vendor
 * strings and normalises navigator hardware hints. Every probe is reported to
 * X-Ray through window.__KUZGUN_FP__(api, href) and a `kuzgun:fingerprint`
 * CustomEvent. */
(() => {
  'use strict';
  if (window.__kuzgunFpGuard) return;
  try {
    Object.defineProperty(window, '__kuzgunFpGuard', { value: true });
  } catch (_) {
    return;
  }

  // ---- session-stable PRNG (mulberry32) so repeated reads stay consistent ----
  let state = 0x9e3779b9;
  try {
    state = crypto.getRandomValues(new Uint32Array(1))[0] || state;
  } catch (_) { /* keep default seed */ }
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---- reporting (max 50 reports per API per page to avoid event floods) ----
  const counts = Object.create(null);
  const report = (api) => {
    counts[api] = (counts[api] || 0) + 1;
    if (counts[api] > 50) return;
    try {
      if (typeof window.__KUZGUN_FP__ === 'function') {
        window.__KUZGUN_FP__(String(api), String(location.href));
      }
      window.dispatchEvent(new CustomEvent('kuzgun:fingerprint', { detail: { api: String(api) } }));
    } catch (_) { /* never break the page */ }
  };

  // ---- keep patched functions looking native ----
  const nativeSrc = new WeakMap();
  const origToString = Function.prototype.toString;
  const fakeToString = function toString() {
    return nativeSrc.has(this) ? nativeSrc.get(this) : origToString.call(this);
  };
  nativeSrc.set(fakeToString, origToString.call(origToString));
  Function.prototype.toString = fakeToString;

  const patch = (proto, name, make) => {
    if (!proto) return;
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || typeof desc.value !== 'function') return;
    const orig = desc.value;
    const wrapped = make(orig);
    nativeSrc.set(wrapped, origToString.call(orig));
    Object.defineProperty(proto, name, { ...desc, value: wrapped });
  };

  // ---- canvas ----
  const perturb = (img) => {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4 * 97) {
      d[i] ^= rand() < 0.5 ? 0 : 1; // flip the red LSB on sparse pixels
    }
    return img;
  };

  const ctx2d = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  const origGetImageData = ctx2d && ctx2d.getImageData;

  const noisyCopy = (canvas) => {
    try {
      if (!origGetImageData || !canvas.width || !canvas.height) return canvas;
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const c = copy.getContext('2d');
      if (!c) return canvas;
      c.drawImage(canvas, 0, 0);
      const img = origGetImageData.call(c, 0, 0, copy.width, copy.height);
      c.putImageData(perturb(img), 0, 0);
      return copy;
    } catch (_) {
      return canvas; // tainted or unsupported: fall back untouched
    }
  };

  const canvasProto = window.HTMLCanvasElement && HTMLCanvasElement.prototype;
  patch(canvasProto, 'toDataURL', (orig) => function toDataURL(...a) {
    report('canvas.toDataURL');
    return orig.apply(noisyCopy(this), a);
  });
  patch(canvasProto, 'toBlob', (orig) => function toBlob(...a) {
    report('canvas.toBlob');
    return orig.apply(noisyCopy(this), a);
  });
  patch(ctx2d, 'getImageData', (orig) => function getImageData(...a) {
    report('canvas.getImageData');
    return perturb(orig.apply(this, a));
  });

  // ---- WebGL vendor / renderer masking ----
  const UNMASKED_VENDOR = 0x9245;
  const UNMASKED_RENDERER = 0x9246;
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = window[name] && window[name].prototype;
    patch(proto, 'getParameter', (orig) => function getParameter(p) {
      if (p === UNMASKED_VENDOR) { report('webgl.vendor'); return 'Google Inc.'; }
      if (p === UNMASKED_RENDERER) { report('webgl.renderer'); return 'ANGLE (Generic Renderer)'; }
      return orig.call(this, p);
    });
  }

  // ---- audio ----
  const noisedBuffers = new WeakSet();
  const bufProto = window.AudioBuffer && AudioBuffer.prototype;
  patch(bufProto, 'getChannelData', (orig) => function getChannelData(ch) {
    const data = orig.call(this, ch);
    report('audio.getChannelData');
    if (!noisedBuffers.has(data)) {
      noisedBuffers.add(data);
      for (let i = 0; i < data.length; i += 100) data[i] += (rand() - 0.5) * 1e-7;
    }
    return data;
  });
  const anProto = window.AnalyserNode && AnalyserNode.prototype;
  patch(anProto, 'getFloatFrequencyData', (orig) => function getFloatFrequencyData(arr) {
    orig.call(this, arr);
    report('audio.getFloatFrequencyData');
    for (let i = 0; i < arr.length; i += 7) arr[i] += (rand() - 0.5) * 1e-4;
  });

  // ---- navigator hardware hints ----
  const navProto = window.Navigator && Navigator.prototype;
  const spoof = (name, value) => {
    if (!navProto) return;
    const desc = Object.getOwnPropertyDescriptor(navProto, name);
    if (!desc || !desc.get) return;
    const getter = function () { report('navigator.' + name); return value; };
    nativeSrc.set(getter, origToString.call(desc.get));
    Object.defineProperty(navProto, name, { ...desc, get: getter });
  };
  spoof('hardwareConcurrency', 4);
  spoof('deviceMemory', 8);
})();
