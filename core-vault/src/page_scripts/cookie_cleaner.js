(function kuzgunCookies(cfg) {
  'use strict';
  // Rejects cookie banners, or hides them when there is no "reject" button. Never accepts.
  if (window.top !== window) return;
  const host = location.hostname;
  if ((cfg.skip || []).some((s) => host === s || host.endsWith('.' + s))) return;

  const BANNERS = [
    '#onetrust-banner-sdk', '#onetrust-consent-sdk', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay',
    '.qc-cmp2-container', '#didomi-host', '#usercentrics-root', '#truste-consent-track', '.trustarc-banner-container',
    '[id^="sp_message_container"]', '.cc-window.cc-banner', '#cookie-law-info-bar', '.cky-consent-container',
    '#cmplz-cookiebanner-container', '.osano-cm-window', '#iubenda-cs-banner', '.fc-consent-root', '#cookiescript_injected',
  ];
  const REJECT = [
    '#onetrust-reject-all-handler', '#CybotCookiebotDialogBodyButtonDecline', '#didomi-notice-disagree-button',
    '.cc-deny', '.cky-btn-reject', '.cmplz-btn.cmplz-deny', '.osano-cm-denyAll', '.iubenda-cs-reject-btn',
    '.fc-cta-do-not-consent', '#cookiescript_reject', '#W0wltc', 'button[aria-label="Reject all"]',
    'button[aria-label="Tümünü reddet"]',
  ];
  // Button captions, only trusted inside a box that talks about cookies.
  const CAPTION = /^(t[üu]m[üu]n[üu] reddet|hepsini reddet|reddet|reject all|reject|decline all|decline|only necessary|necessary only|use necessary cookies only|yaln[ıi]zca gerekli( [çc]erezler)?|sadece zorunlu( [çc]erezler)?|alle ablehnen|tout refuser|rechazar todo)$/i;
  const BOXES = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [aria-label*="cookie" i]';
  const ABOUT_COOKIES = /cookie|[çc]erez/i;
  const WATCH_MS = 15000;

  const css = BANNERS.join(',') + '{display:none !important}';
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch (_) {
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement)?.appendChild(style);
  }

  const done = new WeakSet();
  const click = (el) => {
    if (done.has(el)) return;
    done.add(el);
    el.click();
  };
  // Banners often freeze scrolling; give it back once one has been dealt with.
  const unfreeze = () => {
    for (const el of [document.documentElement, document.body]) {
      if (el && getComputedStyle(el).overflow === 'hidden') el.style.setProperty('overflow', 'auto', 'important');
    }
  };

  const sweep = () => {
    let seen = false;
    for (const el of document.querySelectorAll(REJECT.join(','))) {
      seen = true;
      click(el);
    }
    for (const box of document.querySelectorAll(BOXES)) {
      if (!ABOUT_COOKIES.test(box.textContent || '')) continue;
      for (const el of box.querySelectorAll('button, [role="button"], a')) {
        if (CAPTION.test((el.textContent || '').trim())) {
          seen = true;
          click(el);
        }
      }
    }
    if (seen || document.querySelector(BANNERS.join(','))) unfreeze();
  };

  // Watch only while the page is settling, then stop completely.
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      sweep();
    }, 200);
  };
  const start = () => {
    sweep();
    const watcher = new MutationObserver(queue);
    watcher.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => watcher.disconnect(), WATCH_MS);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})
