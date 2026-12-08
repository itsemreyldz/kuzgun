// Plain names for the companies behind common trackers and advert servers, for
// the shield card. A host that is not listed is shown by its address.

const OWNERS: [name: string, domains: string[]][] = [
  ['Google', ['google-analytics.com', 'googletagmanager.com', 'googlesyndication.com', 'googleadservices.com', 'doubleclick.net', 'google.com', 'googletagservices.com', 'adservice.google.com', 'youtube.com']],
  ['Meta (Facebook)', ['facebook.com', 'facebook.net', 'fbcdn.net', 'instagram.com']],
  ['Microsoft', ['clarity.ms', 'bat.bing.com', 'bing.com', 'linkedin.com', 'licdn.com', 'ads.microsoft.com']],
  ['Amazon', ['amazon-adsystem.com']],
  ['X (Twitter)', ['ads-twitter.com', 'analytics.twitter.com', 't.co']],
  ['TikTok', ['analytics.tiktok.com', 'tiktok.com']],
  ['Yandex', ['mc.yandex.ru', 'yandex.ru', 'yandex.com']],
  ['Adobe', ['omtrdc.net', 'demdex.net', 'adobedtm.com', '2o7.net']],
  ['Criteo', ['criteo.com', 'criteo.net']],
  ['Taboola', ['taboola.com']],
  ['Outbrain', ['outbrain.com']],
  ['Hotjar', ['hotjar.com', 'hotjar.io']],
  ['Comscore', ['scorecardresearch.com']],
  ['Quantcast', ['quantserve.com', 'quantcast.com']],
  ['AppNexus (Microsoft)', ['adnxs.com']],
  ['Rubicon', ['rubiconproject.com']],
  ['PubMatic', ['pubmatic.com']],
  ['OpenX', ['openx.net']],
  ['The Trade Desk', ['adsrvr.org']],
  ['Mixpanel', ['mixpanel.com', 'mxpnl.com']],
  ['Segment', ['segment.com', 'segment.io']],
  ['New Relic', ['newrelic.com', 'nr-data.net']],
  ['Sentry', ['sentry.io']],
  ['Gemius', ['gemius.pl']],
  ['Pinterest', ['ct.pinterest.com', 'pinimg.com']],
  ['Snapchat', ['sc-static.net', 'tr.snapchat.com']],
];

export function companyOf(host: string): string | null {
  const found = OWNERS.find(([, domains]) => domains.some((d) => host === d || host.endsWith(`.${d}`)));
  return found?.[0] ?? null;
}
