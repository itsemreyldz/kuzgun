(async function kuzgunExtract(quiet) {
  'use strict';
  // Reads the page the user is looking at, for the on-device summary. Changes nothing on it.
  // `quiet`: only what the page already holds; nothing is requested.
  const LIMIT = 200000;
  const SKIP = 'script,style,noscript,template,svg,canvas,iframe,nav,footer,header,aside,button,select,textarea,input,label,menu,dialog,[role="navigation"],[role="contentinfo"],[role="banner"],[role="complementary"],[role="dialog"],[role="alertdialog"],[role="menu"],[role="button"],[hidden],[aria-hidden="true"]';
  const NOISE = /cookie|consent|gdpr|kvkk|çerez|cerez/i;
  const BLOCK = /^(ADDRESS|ARTICLE|BLOCKQUOTE|BR|DD|DETAILS|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FORM|H[1-6]|HR|LI|MAIN|OL|P|PRE|SECTION|SUMMARY|TABLE|TD|TH|TR|UL)$/;

  const skipped = (el) => {
    if (el.matches(SKIP)) return true;
    // A cookie box says so in its name; a page that only mentions cookies in a class on <body> is kept.
    if (!/^(BODY|MAIN|ARTICLE)$/.test(el.tagName) && NOISE.test(el.id + ' ' + (el.getAttribute('class') || '')) && el.textContent.length < 3000) return true;
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
  };

  const textOf = (root) => {
    let out = '';
    const walk = (node) => {
      if (out.length > LIMIT) return;
      if (node.nodeType === 3) {
        out += node.nodeValue.replace(/\s+/g, ' ');
        return;
      }
      if (node.nodeType !== 1 || skipped(node)) return;
      const gap = BLOCK.test(node.tagName) ? '\n' : node.tagName === 'A' ? ' ' : '';
      out += gap;
      for (const child of node.childNodes) walk(child);
      out += gap;
    };
    walk(root);
    return out
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').replace(/ ([.,;:!?…)])/g, '$1').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, LIMIT);
  };

  const meta = (name) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content')?.trim() || '';
  const first = (selector) => document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || '';
  const mainText = () => {
    const marked = [...document.querySelectorAll('article, main, [role="main"]')].map(textOf).sort((a, b) => b.length - a.length)[0] || '';
    return marked.length > 400 || !document.body ? marked : textOf(document.body);
  };

  const youtube = /(^|\.)youtube\.com$/.test(location.hostname) && (location.pathname === '/watch' || location.pathname.startsWith('/shorts/'));
  if (!youtube) {
    const video = meta('og:type').startsWith('video');
    return {
      kind: video ? 'video' : 'article',
      title: meta('og:title') || document.title,
      channel: video ? meta('author') : '',
      description: video ? meta('og:description') || meta('description') : '',
      transcript: '',
      text: mainText(),
    };
  }

  const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : location.pathname.split('/')[2];
  const response = document.querySelector('#movie_player')?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
  // The page keeps the first video's data while moving between videos; only trust a matching id.
  const details = response?.videoDetails?.videoId === id ? response.videoDetails : null;

  const captions = async () => {
    const onScreen = [...document.querySelectorAll('ytd-transcript-segment-renderer .segment-text')].map((e) => e.textContent.trim()).join(' ');
    if (onScreen) return onScreen;
    const tracks = details ? response.captions?.playerCaptionsTracklistRenderer?.captionTracks || [] : [];
    const wanted = (document.documentElement.lang || navigator.language || '').slice(0, 2);
    const track = tracks.find((t) => t.languageCode === wanted && t.kind !== 'asr') || tracks.find((t) => t.kind !== 'asr') || tracks[0];
    if (quiet || !track || !String(track.baseUrl).startsWith('https://www.youtube.com/')) return '';
    try {
      const reply = await fetch(`${track.baseUrl}&fmt=json3`, { signal: AbortSignal.timeout(4000) });
      const body = await reply.json();
      return (body.events || [])
        .map((e) => (e.segs || []).map((s) => s.utf8).join(''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      return '';
    }
  };

  return {
    kind: 'video',
    title: details?.title || first('h1.ytd-watch-metadata, h1.title') || document.title.replace(/ - YouTube$/, ''),
    channel: details?.author || first('#owner #channel-name a, ytd-channel-name a'),
    description: (details?.shortDescription || first('#description-inline-expander, ytd-watch-metadata #description') || '').slice(0, LIMIT),
    transcript: (await captions()).slice(0, LIMIT),
    text: '',
  };
})()
