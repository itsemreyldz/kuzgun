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

  const SKIP = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern';
  const muted = new WeakMap();

  // Media events fire only while something plays, so an idle page costs nothing.
  const check = (event) => {
    const video = event.target;
    if (!video || video.tagName !== 'VIDEO') return;
    const player = video.closest('.html5-video-player');
    if (!player) return;
    if (!player.classList.contains('ad-showing')) {
      if (muted.has(video)) {
        video.muted = muted.get(video);
        muted.delete(video);
      }
      return;
    }
    if (!muted.has(video)) muted.set(video, video.muted);
    video.muted = true;
    if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration;
    for (const button of player.querySelectorAll(SKIP)) button.click();
  };
  for (const type of ['loadedmetadata', 'durationchange', 'playing', 'timeupdate']) {
    document.addEventListener(type, check, true);
  }
})
