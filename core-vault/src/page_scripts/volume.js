(function kuzgunVolume() {
  'use strict';
  // Per-tab loudness. The engine can only mute a whole tab, so a level between 0 and 100 %
  // scales the page's own media volume: the page keeps seeing the value it set itself.
  // Above 100 % (up to 300 %) the element is routed through a gain node instead, because an
  // element's own volume cannot go past 1.
  if (window.__kzVolume) return;
  const proto = HTMLMediaElement.prototype;
  const volume = Object.getOwnPropertyDescriptor(proto, 'volume');
  const play = proto.play;
  const own = new WeakMap();
  const known = new Set();
  const MOST = 3;
  const routes = new WeakMap(); // element -> its gain node; an element can be taken over only once
  let card = null;
  let factor = 1;

  // Taking an element over turns it silent if its media comes from another site without
  // permission headers, so only media that can be read is ever routed.
  const readable = (el) => {
    if (el.srcObject) return true;
    const src = el.currentSrc || el.src || '';
    if (!src) return false;
    if (el.crossOrigin !== null) return true;
    try {
      const url = new URL(src, location.href);
      return url.protocol === 'blob:' || url.origin === location.origin;
    } catch (e) {
      return false;
    }
  };
  const sound = () => {
    if (card) return card;
    const Card = window.AudioContext || window.webkitAudioContext;
    if (!Card) return null;
    card = new Card();
    return card;
  };
  /** The gain node of an element, once it has one; null when it must stay as it is for now. */
  const route = (el) => {
    const had = routes.get(el);
    if (had) return had;
    if (!readable(el)) return null;
    const c = sound();
    if (!c) return null;
    if (c.state !== 'running') {
      // A card that is not running would turn the element silent: wait until it is.
      Promise.resolve(c.resume()).then(() => (c.state === 'running' ? every() : undefined), () => {});
      return null;
    }
    try {
      const gain = c.createGain();
      c.createMediaElementSource(el).connect(gain);
      gain.connect(c.destination);
      routes.set(el, gain);
      return gain;
    } catch (e) {
      return null; // another script already took this element over
    }
  };

  const wanted = (el) => (own.has(el) ? own.get(el) : volume.get.call(el));
  const apply = (el) => {
    const value = wanted(el);
    own.set(el, value);
    known.add(el);
    const gain = factor > 1 || routes.has(el) ? route(el) : null;
    if (gain) {
      volume.set.call(el, value); // the page's own level; the gain does the rest
      gain.gain.value = factor;
    } else {
      volume.set.call(el, value * Math.min(1, factor));
    }
  };
  const every = () => {
    // Those on the page and those never added to it, each once.
    for (const el of new Set([...document.querySelectorAll('video, audio'), ...known])) apply(el);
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
    factor = Math.min(MOST, Math.max(0, Number(next) || 0));
    every();
    tellFrames();
  };
  window.addEventListener('message', (e) => {
    if (!e.data || typeof e.data !== 'object' || !('kuzgunVolume' in e.data || 'kuzgunVolumeAsk' in e.data)) return;
    // This one is ours, and this listener is the first: a page that waits for an answer from its frame gets only that.
    e.stopImmediatePropagation();
    if (typeof e.data.kuzgunVolume === 'number' && e.source === window.parent && window.parent !== window) set(e.data.kuzgunVolume);
    else if (e.data.kuzgunVolumeAsk === true && factor !== 1 && e.source) e.source.postMessage({ kuzgunVolume: factor }, '*');
  });
  document.addEventListener('play', (e) => {
    if (factor !== 1 && e.target instanceof HTMLMediaElement) apply(e.target);
  }, true);
  if (window.parent !== window) window.parent.postMessage({ kuzgunVolumeAsk: true }, '*');
  Object.defineProperty(window, '__kzVolume', { value: set });
})
