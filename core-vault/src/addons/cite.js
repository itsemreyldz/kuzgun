// Reads what a page says about itself, for a bibliography entry.
(() => {
  const metas = (...names) =>
    names.flatMap((name) =>
      [...document.querySelectorAll(`meta[name="${name}" i], meta[property="${name}" i]`)]
        .map((m) => (m.getAttribute('content') || '').trim())
        .filter(Boolean),
    );
  const first = (...values) => values.find((v) => typeof v === 'string' && v.trim()) || '';

  let linked = {};
  for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const read = JSON.parse(node.textContent);
      const all = [read].flat().flatMap((x) => (x && x['@graph'] ? x['@graph'] : [x]));
      const hit = all.find((x) => x && /Article|Posting|Report|Book|WebPage/.test(String(x['@type'])));
      if (hit) {
        linked = hit;
        break;
      }
    } catch {
      /* a broken block says nothing */
    }
  }
  const named = (value) =>
    [value]
      .flat()
      .map((a) => (typeof a === 'string' ? a : a && a.name))
      .filter((a) => typeof a === 'string' && a.trim() && !/^https?:/.test(a));

  const scholarly = metas('citation_author', 'dc.creator', 'dcterms.creator');
  const authors = scholarly.length ? scholarly : named(linked.author).length ? named(linked.author) : metas('author', 'article:author').filter((a) => !/^https?:/.test(a));

  const date = first(...metas('citation_publication_date', 'citation_date', 'article:published_time', 'dc.date', 'date'), linked.datePublished, document.querySelector('time[datetime]')?.getAttribute('datetime'));
  const found = /(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?/.exec(date);
  const two = (n) => n.padStart(2, '0');
  const published = found ? [found[1], found[2] && two(found[2]), found[3] && two(found[3])].filter(Boolean).join('-') : '';

  const firstPage = first(...metas('citation_firstpage'));
  const lastPage = first(...metas('citation_lastpage'));
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  const doi = first(...metas('citation_doi', 'dc.identifier')).replace(/^(doi:|https?:\/\/(dx\.)?doi\.org\/)/i, '');

  return {
    url: /^https?:/.test(canonical || '') ? canonical : location.href,
    title: first(...metas('citation_title'), linked.headline, ...metas('og:title'), document.title),
    authors: [...new Set(authors)],
    published,
    site: first(...metas('og:site_name'), linked.publisher?.name, location.hostname.replace(/^www\./, '')),
    journal: first(...metas('citation_journal_title')),
    volume: first(...metas('citation_volume')),
    issue: first(...metas('citation_issue')),
    pages: firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage,
    publisher: first(...metas('citation_publisher', 'dc.publisher')),
    doi: /^10\./.test(doi) ? doi : '',
  };
})()
