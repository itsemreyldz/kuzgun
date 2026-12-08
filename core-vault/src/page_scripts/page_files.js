// Pictures, sounds and videos the document points at. Evaluated by the shell
// when the user asks; the answer is treated as the page's word, not as fact.
(() => {
  const seen = new Set();
  const out = [];
  const add = (kind, address, width, height) => {
    if (!address || out.length >= 300) return;
    let url;
    try {
      url = new URL(address, document.baseURI);
    } catch {
      return;
    }
    // `data:` and `blob:` exist only inside the page.
    if (!/^https?:$/.test(url.protocol) || seen.has(url.href)) return;
    seen.add(url.href);
    out.push({ kind, url: url.href, width: width || 0, height: height || 0 });
  };
  for (const img of document.images) {
    // Counters and spacers are not pictures anybody wants.
    if (img.naturalWidth && img.naturalWidth < 32 && img.naturalHeight < 32) continue;
    add('image', img.currentSrc || img.src, img.naturalWidth, img.naturalHeight);
  }
  for (const player of document.querySelectorAll('video, audio')) {
    const kind = player.tagName === 'AUDIO' ? 'audio' : 'video';
    add(kind, player.currentSrc || player.getAttribute('src'), player.videoWidth, player.videoHeight);
    for (const source of player.querySelectorAll('source')) add(kind, source.getAttribute('src'));
    if (player.poster) add('image', player.poster);
  }
  return out;
})()
