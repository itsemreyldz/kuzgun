/* KUZGUN fingerprint guard — injected at document-start in every frame.
 * Adds session-stable noise to canvas / WebGL / audio readbacks, masks WebGL vendor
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

  // ---- the hardware profile chosen by the user (null: defaults, per-session noise) ----
  const PROFILE = /*__KZ_PROFILE__*/null;
  // Drawn by KUZGUN once per start (0: not given, so drawn for this page).
  const SESSION = /*__KZ_SESSION__*/0;
  let seed = SESSION >>> 0;
  if (!seed) {
    seed = 0x9e3779b9;
    try {
      seed = crypto.getRandomValues(new Uint32Array(1))[0] || seed;
    } catch (_) { /* keep default seed */ }
  }
  // A chosen profile keeps its hardware story; the noise still changes with the run.
  if (PROFILE) seed = Math.imul(seed ^ (PROFILE.seed >>> 0), 0x01000193) >>> 0;
  // Different per site, so noise cannot link visits across sites.
  for (const c of String(location.hostname)) seed = Math.imul(seed ^ c.charCodeAt(0), 0x01000193) >>> 0;
  // The same position always gets the same noise: reading twice gives the same answer.
  const noise = (i) => {
    let t = Math.imul((seed + i) | 0, 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d);
    return ((t ^ (t >>> 13)) >>> 0) / 4294967296;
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
  const perturbBytes = (d) => {
    for (let i = 0; i < d.length; i += 4 * 97) {
      d[i] ^= noise(i) < 0.5 ? 0 : 1; // flip the red LSB on sparse pixels
    }
  };
  const perturb = (img) => {
    perturbBytes(img.data);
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

  // ---- off-screen canvas (workers are out of reach of page scripts) ----
  const offProto = window.OffscreenCanvas && OffscreenCanvas.prototype;
  const offCtx = window.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype;
  const origOffData = offCtx && offCtx.getImageData;
  patch(offCtx, 'getImageData', (orig) => function getImageData(...a) {
    report('canvas.getImageData');
    return perturb(orig.apply(this, a));
  });
  patch(offProto, 'convertToBlob', (orig) => function convertToBlob(...a) {
    report('canvas.convertToBlob');
    let source = this;
    try {
      const copy = new OffscreenCanvas(this.width, this.height);
      const c = copy.getContext('2d');
      c.drawImage(this, 0, 0);
      c.putImageData(perturb(origOffData.call(c, 0, 0, copy.width, copy.height)), 0, 0);
      source = copy;
    } catch (_) { /* tainted or empty: as it is */ }
    return orig.apply(source, a);
  });

  // ---- WebGL vendor / renderer masking ----
  const UNMASKED_VENDOR = 0x9245;
  const UNMASKED_RENDERER = 0x9246;
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = window[name] && window[name].prototype;
    patch(proto, 'getParameter', (orig) => function getParameter(p) {
      if (p === UNMASKED_VENDOR) { report('webgl.vendor'); return PROFILE ? PROFILE.vendor : 'Google Inc.'; }
      if (p === UNMASKED_RENDERER) { report('webgl.renderer'); return PROFILE ? PROFILE.renderer : 'ANGLE (Generic Renderer)'; }
      return orig.call(this, p);
    });
    patch(proto, 'readPixels', (orig) => function readPixels(...a) {
      orig.apply(this, a);
      const out = a[6];
      // Byte buffers only: the lowest bit of a float or packed value is not "a hair".
      if (out instanceof Uint8Array || out instanceof Uint8ClampedArray) {
        report('webgl.readPixels');
        perturbBytes(out.subarray(a[7] || 0));
      }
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
      for (let i = 0; i < data.length; i += 100) data[i] += (noise(i) - 0.5) * 1e-7;
    }
    return data;
  });
  const anProto = window.AnalyserNode && AnalyserNode.prototype;
  patch(anProto, 'getFloatFrequencyData', (orig) => function getFloatFrequencyData(arr) {
    orig.call(this, arr);
    report('audio.getFloatFrequencyData');
    for (let i = 0; i < arr.length; i += 7) arr[i] += (noise(i) - 0.5) * 1e-4;
  });

  // ---- fonts: probing by canvas text width ----
  // A hair of noise per font family, so "is this font installed" gives no stable answer.
  for (const proto of [ctx2d, offCtx]) {
    patch(proto, 'measureText', (orig) => function measureText(text) {
      const metrics = orig.call(this, text);
      report('font.measureText');
      let h = 0;
      for (const c of String(this.font)) h = (h * 31 + c.charCodeAt(0)) | 0;
      try {
        Object.defineProperty(metrics, 'width', { value: metrics.width + (noise(h) - 0.5) * 0.02 });
      } catch (_) { /* keep the real width */ }
      return metrics;
    });
  }

  // ---- typing rhythm: key events carry only a coarse time ----
  const stamp = window.Event && Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp');
  if (stamp && stamp.get && window.KeyboardEvent) {
    const getter = function () {
      const value = stamp.get.call(this);
      return this instanceof KeyboardEvent ? Math.floor(value / 100) * 100 : value;
    };
    nativeSrc.set(getter, origToString.call(stamp.get));
    Object.defineProperty(Event.prototype, 'timeStamp', { ...stamp, get: getter });
  }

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
  spoof('hardwareConcurrency', PROFILE ? PROFILE.cores : 4);
  spoof('deviceMemory', PROFILE ? PROFILE.memory : 8);

  // ---- screen: only ever a size the window actually fits on ----
  const screenProto = PROFILE && window.Screen && Screen.prototype;
  if (screenProto) {
    const [w, h] = PROFILE.screen;
    const fits = () => w >= Math.max(window.innerWidth, window.outerWidth) && h >= Math.max(window.innerHeight, window.outerHeight);
    for (const [name, value] of [['width', w], ['availWidth', w], ['height', h], ['availHeight', h - 40]]) {
      const desc = Object.getOwnPropertyDescriptor(screenProto, name);
      if (!desc || !desc.get) continue;
      const getter = function () { return fits() ? value : desc.get.call(this); };
      nativeSrc.set(getter, origToString.call(desc.get));
      Object.defineProperty(screenProto, name, { ...desc, get: getter });
    }
  }
})();
