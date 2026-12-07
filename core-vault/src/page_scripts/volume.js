(function kuzgunVolume() {
  'use strict';
  // Per-tab loudness. The engine can only mute a whole tab, so a level between 0 and 100 %
  // scales the page's own media volume: the page keeps seeing the value it set itself.
  if (window.__kzVolume) return;
  const proto = HTMLMediaElement.prototype;
  const volume = Object.getOwnPropertyDescriptor(proto, 'volume');
  const play = proto.play;
  const own = new WeakMap();
  const known = new Set();
  let factor = 1;

  const wanted = (el) => (own.has(el) ? own.get(el) : volume.get.call(el));
  const apply = (el) => {
    const value = wanted(el);
    own.set(el, value);
    known.add(el);
    volume.set.call(el, value * factor);
  };
  Object.defineProperty(proto, 'volume', {
    configurable: true,
    enumerable: true,
    get() {
      return wanted(this);
    },
    set(value) {
      volume.set.call(this, value); // the engine rejects out-of-range values as usual
      own.set(this, Number(value));
      if (factor !== 1) apply(this);
    },
  });
  // Also reaches players that are never added to the document.
  proto.play = function (...args) {
    if (factor !== 1) apply(this);
    return play.apply(this, args);
  };
  const tellFrames = () => {
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ kuzgunVolume: factor }, '*');
  };
  const set = (next) => {
    factor = Math.min(1, Math.max(0, Number(next) || 0));
    for (const el of document.querySelectorAll('video, audio')) apply(el);
    for (const el of known) apply(el);
    tellFrames();
  };
  window.addEventListener('message', (e) => {
    if (!e.data || typeof e.data !== 'object') return;
    if (typeof e.data.kuzgunVolume === 'number' && e.source === window.parent && window.parent !== window) set(e.data.kuzgunVolume);
    else if (e.data.kuzgunVolumeAsk === true && factor !== 1 && e.source) e.source.postMessage({ kuzgunVolume: factor }, '*');
  });
  document.addEventListener('play', (e) => {
    if (factor !== 1 && e.target instanceof HTMLMediaElement) apply(e.target);
  }, true);
  if (window.parent !== window) window.parent.postMessage({ kuzgunVolumeAsk: true }, '*');
  Object.defineProperty(window, '__kzVolume', { value: set });
})
