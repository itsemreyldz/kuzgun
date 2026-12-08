// What a product page asks today. Only pages that describe a product to machines
// (structured data or price tags) count; others answer with no price.
(() => {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const meta = (name) => document.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`)?.content ?? '';
  let product = null;
  const walk = (node, depth) => {
    if (product || !node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) return node.slice(0, 50).forEach((n) => walk(n, depth + 1));
    if ([].concat(node['@type'] ?? []).includes('Product')) product = node;
    walk(node['@graph'], depth + 1);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(s.textContent), 0);
    } catch {
      /* a broken block says nothing */
    }
  }
  const offer = [].concat(product?.offers ?? [])[0] ?? {};
  const price = clean(offer.price ?? offer.lowPrice ?? meta('product:price:amount') ?? '') || clean(meta('product:price:amount') || meta('og:price:amount'));
  // The crossed-out price the page shows next to it.
  const struck = [...document.querySelectorAll('del, s, strike, [class*="old-price" i], [class*="oldprice" i], [class*="list-price" i], [class*="original-price" i], [class*="originalprice" i]')]
    .map((el) => clean(el.textContent))
    .find((t) => /\d/.test(t) && t.length < 40);
  return {
    url: location.href,
    title: clean(product?.name || meta('og:title') || document.title),
    price,
    currency: clean(offer.priceCurrency || meta('product:price:currency') || meta('og:price:currency')),
    claimed: struck ?? '',
  };
})()
