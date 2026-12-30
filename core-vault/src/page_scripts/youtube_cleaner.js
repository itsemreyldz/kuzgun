(function kuzgunYoutube(cfg) {
  'use strict';
  const host = location.hostname;
  const isYoutube = /(^|\.)youtube(-nocookie)?\.com$/.test(host) || (cfg.youtube_hosts || []).includes(host);
  if (!isYoutube || (cfg.skip || []).some((s) => host === s || host.endsWith('.' + s))) return;

  // Ad slots, promoted cards and promo banners.
  const css = [
    'ytd-ad-slot-renderer', 'ytd-in-feed-ad-layout-renderer', 'ytd-banner-promo-renderer', 'ytd-statement-banner-renderer',
    'ytd-promoted-sparkles-web-renderer', 'ytd-promoted-video-renderer', 'ytd-display-ad-renderer', 'ytd-companion-slot-renderer',
    'ytd-player-legacy-desktop-watch-ads-renderer', '#masthead-ad', '#player-ads', '.ytp-ad-overlay-container',
    '.ytp-ad-image-overlay', '.ytp-paid-content-overlay', 'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
  ].map((s) => s + '{display:none !important}').join('');
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch (_) {
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement)?.appendChild(style);
  }

  // The player is YouTube's. An ad is neither wound to its end nor skipped for the person: YouTube took such an ad for one
  // that had been watched, and then held the film back for seconds or waited for a press on its own card. All that happens
  // here is that an ad is not heard, and only once the person has used the page: before that the engine lets a video go on
  // by itself on condition that nobody unmutes it, and would stop the film when its sound comes back.
  const muted = new WeakMap();
  const watched = new WeakSet();

  const look = (player, video) => {
    if (!player.classList.contains('ad-showing')) {
      if (muted.has(video)) {
        video.muted = muted.get(video);
        muted.delete(video);
      }
      return;
    }
    // Once per ad: whoever turns its sound on again wants to hear it.
    if (muted.has(video) || !navigator.userActivation?.hasBeenActive) return;
    muted.set(video, video.muted);
    video.muted = true;
  };

  // Media events fire only while something plays, so an idle page costs nothing.
  const check = (event) => {
    const video = event.target;
    if (!video || video.tagName !== 'VIDEO') return;
    const player = video.closest('.html5-video-player');
    if (!player) return;
    if (!watched.has(player)) {
      watched.add(player);
      // An ad comes and goes with a class. Waiting for the next media event would leave the film without sound at first.
      new MutationObserver((changes) => {
        const now = player.classList.contains('ad-showing');
        if (!changes.some((c) => /(^| )ad-showing( |$)/.test(c.oldValue || '') !== now)) return;
        const own = player.querySelector('video');
        if (own) look(player, own);
      }).observe(player, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    }
    look(player, video);
  };
  for (const type of ['loadedmetadata', 'playing']) document.addEventListener(type, check, true);
})
