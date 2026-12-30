//! Comparison board: what a product page says about itself (structured data,
//! price tags and specification tables), read when the user asks.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_TEXT: usize = 200;
const MAX_FEATURES: usize = 40;

/// Reads the page and returns `{title, price, currency, rating, features}`.
/// It only reads; nothing on the page is changed.
pub const PRODUCT_FACTS: &str = r#"(() => {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const meta = (...names) => {
    for (const n of names) {
      const m = document.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
      if (m?.content) return m.content;
    }
    return '';
  };
  const found = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) return node.slice(0, 50).forEach((n) => walk(n, depth + 1));
    if ([].concat(node['@type'] ?? []).includes('Product')) found.push(node);
    walk(node['@graph'], depth + 1);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { walk(JSON.parse(s.textContent), 0); } catch { /* a broken block says nothing */ }
  }
  const product = found[0] ?? {};
  const offer = [].concat(product.offers ?? [])[0] ?? {};
  const features = [];
  const add = (name, value) => {
    const n = clean(name).replace(/:$/, '');
    const v = clean(value);
    if (n && v && features.length < 40 && !features.some(([k]) => k === n)) features.push([n, v]);
  };
  add('Marka', product.brand?.name ?? (typeof product.brand === 'string' ? product.brand : ''));
  for (const p of [].concat(product.additionalProperty ?? [])) add(p?.name, p?.value);
  for (const row of document.querySelectorAll('table tr')) {
    const cells = row.querySelectorAll(':scope > th, :scope > td');
    if (cells.length === 2) add(cells[0].textContent, cells[1].textContent);
  }
  for (const term of document.querySelectorAll('dl > dt')) {
    if (term.nextElementSibling?.tagName === 'DD') add(term.textContent, term.nextElementSibling.textContent);
  }
  // Lists of a name and a value, the way advertisements write them.
  for (const row of document.querySelectorAll('li')) {
    if (row.children.length !== 2) continue;
    const [name, value] = row.children;
    if (/^(STRONG|B|LABEL|DT)$/.test(name.tagName) && !value.querySelector('ul, ol, table')) add(name.textContent, value.textContent);
  }
  const tag = document.querySelector('[itemprop="price"]');
  return {
    title: clean(product.name || meta('og:title') || document.querySelector('h1')?.textContent || document.title),
    price: clean(offer.price ?? offer.lowPrice ?? (meta('product:price:amount', 'og:price:amount', 'price') || tag?.getAttribute('content') || tag?.textContent)),
    currency: clean(offer.priceCurrency || meta('product:price:currency', 'og:price:currency', 'priceCurrency')),
    rating: clean(product.aggregateRating?.ratingValue),
    features,
  };
})()"#;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Product {
    pub title: String,
    pub price: String,
    pub currency: String,
    pub rating: String,
    pub features: Vec<(String, String)>,
}

fn short(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(MAX_TEXT).collect::<String>().trim().to_string()
}

/// What came back from a page, cut down to size: the page is not trusted.
pub fn product(value: Value) -> Product {
    let read: Product = serde_json::from_value(value).unwrap_or_default();
    Product {
        title: short(&read.title),
        price: short(&read.price),
        currency: short(&read.currency),
        rating: short(&read.rating),
        features: read.features.iter().take(MAX_FEATURES).map(|(k, v)| (short(k), short(v))).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_what_a_page_says_within_bounds() {
        let long = "x".repeat(900);
        let many: Vec<Value> = (0..90).map(|i| json!([format!("k{i}"), long])).collect();
        let p = product(json!({ "title": "  Kulak\u{0}lık ", "price": "199,90", "features": many }));
        assert_eq!((p.title.as_str(), p.price.as_str()), ("Kulaklık", "199,90"));
        assert_eq!((p.features.len(), p.features[0].1.len()), (MAX_FEATURES, MAX_TEXT));
        assert_eq!(product(json!("not an object")), Product::default());
        assert_eq!(product(Value::Null), Product::default());
    }
}
