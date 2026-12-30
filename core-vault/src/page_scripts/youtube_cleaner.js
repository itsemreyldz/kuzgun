(function kuzgunYoutube(cfg) {
  'use strict';
  const host = location.hostname;
  const isYoutube = /(^|\.)youtube(-nocookie)?\.com$/.test(host) || (cfg.youtube_hosts || []).includes(host);
  if (!isYoutube || (cfg.skip || []).some((s) => host === s || host.endsWith('.' + s))) return;

  // YouTube keeps the player waiting after a skipped ad, at times for seconds. That is its to decide; what stands on the
  // screen meanwhile is not the ad's last picture. The mark is ours, the class is YouTube's: when either goes, everything
  // is as YouTube draws it. The card some ads end with stays: its button answers only to the person.
  const OVER = '.html5-video-player.ad-showing[data-kz-skipped]:not(.ytp-ad-display-override)';
  const inside = (...names) => names.map((name) => OVER + ' ' + name).join();

  // Ad slots, promoted cards and promo banners.
  const css = [
    'ytd-ad-slot-renderer', 'ytd-in-feed-ad-layout-renderer', 'ytd-banner-promo-renderer', 'ytd-statement-banner-renderer',
    'ytd-promoted-sparkles-web-renderer', 'ytd-promoted-video-renderer', 'ytd-display-ad-renderer', 'ytd-companion-slot-renderer',
    'ytd-player-legacy-desktop-watch-ads-renderer', '#masthead-ad', '#player-ads', '.ytp-ad-overlay-container',
    '.ytp-ad-image-overlay', '.ytp-paid-content-overlay', 'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
  ].map((s) => s + '{display:none !important}').join('')
    + inside('video', '.ytp-large-play-button', '.ytp-cued-thumbnail-overlay') + '{visibility:hidden !important}'
    // For three seconds at most: a player that hangs in an ad must not be left without its buttons.
    + inside('.video-ads', '.ytp-chrome-top', '.ytp-chrome-bottom', '.ytp-gradient-top', '.ytp-gradient-bottom',
      '.ytp-caption-window-container', '.ytp-cards-button', '.ytp-cards-teaser') + '{animation:kz-skipped 3s}'
    + inside('.ytp-skip-ad-button', '.ytp-ad-skip-button', '.ytp-ad-skip-button-modern') + '{visibility:visible}'
    // Said only when it takes longer than a moment.
    + OVER + '::after{content:' + JSON.stringify('Reklam atlandı. Videoyu YouTube başlatacak.') + ';position:absolute;inset:0;'
    + 'display:grid;place-items:center;padding:24px;text-align:center;color:#fff;font:500 15px/1.4 "Segoe UI",sans-serif;'
    + 'pointer-events:none;visibility:hidden;animation:kz-said 0s .8s forwards}'
    + '@keyframes kz-skipped{from,to{visibility:hidden}}@keyframes kz-said{to{visibility:visible}}';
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
  const watched = new WeakSet();

  const look = (player, video) => {
    if (!player.classList.contains('ad-showing')) {
      player.removeAttribute('data-kz-skipped');
      if (muted.has(video)) {
        video.muted = muted.get(video);
        muted.delete(video);
      }
      return;
    }
    if (!muted.has(video)) muted.set(video, video.muted);
    if (!video.muted) video.muted = true;
    const length = video.duration;
    const known = Number.isFinite(length) && length > 0;
    const left = known ? length - video.currentTime : 0;
    // Once is enough: every jump makes an event of its own, and answering each with another jump would never end.
    // To just before the end, so that the ad ends by itself: sent to the very end, YouTube noticed only after ten seconds.
    if (left > 0.25) video.currentTime = length - 0.1;
    // One that plays on although it was sent to its end is shown: a black player would say nothing.
    player.toggleAttribute('data-kz-skipped', known && length - video.currentTime <= 0.25);
    for (const button of player.querySelectorAll(SKIP)) button.click();
  };

  // Media events fire only while something plays, so an idle page costs nothing.
  const check = (event) => {
    const video = event.target;
    if (!video || video.tagName !== 'VIDEO') return;
    const player = video.closest('.html5-video-player');
    if (!player) return;
    if (!watched.has(player)) {
      watched.add(player);
      // An ad comes and goes with a class. Waiting for the next media event would show its first pictures,
      // and leave the film without sound for its first quarter of a second.
      new MutationObserver((changes) => {
        const now = player.classList.contains('ad-showing');
        if (!changes.some((c) => /(^| )ad-showing( |$)/.test(c.oldValue || '') !== now)) return;
        const own = player.querySelector('video');
        if (own) look(player, own);
      }).observe(player, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    }
    look(player, video);
  };
  for (const type of ['loadedmetadata', 'durationchange', 'playing', 'timeupdate']) {
    document.addEventListener(type, check, true);
  }
})
