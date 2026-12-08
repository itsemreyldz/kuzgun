// Looks for designs that push the reader: boxes ticked in advance, clocks running
// down, "only 2 left", renewals in the small print, guilt in the "no" button.
// It reports what it sees; it changes nothing on the page.
(() => {
  const found = [];
  const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const add = (kind, text) => {
    const line = clean(text);
    if (line && found.length < 30 && !found.some((f) => f.kind === kind && f.text === line)) found.push({ kind, text: line });
  };
  const shown = (el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };

  const offer = /newsletter|offers?\b|marketing|subscri|insurance|protection plan|donat|e-?bülten|kampanya|ticari elektronik|abone|sigorta|bağış|angebot|versicherung|рассыл|страхов|подпис|oferta|bolet[ií]n|seguro|offres?\b|assurance|abonn/i;
  for (const box of document.querySelectorAll('input[type="checkbox"]:checked')) {
    const label = clean((box.labels && box.labels[0] && box.labels[0].textContent) || box.getAttribute('aria-label') || box.parentElement?.textContent);
    // Only what the page itself ticked.
    if (box.defaultChecked && offer.test(label)) add('preticked', label);
  }

  const rules = [
    ['countdown', /(ends? in|expires? in|time left|offer ends|son \d|süre doluyor|bitmesine|kalan süre|endet in|заканчивается через|termina en|se termine dans)[^.]{0,40}\d|\b\d{1,2}\s?:\s?\d{2}\s?:\s?\d{2}\b/i],
    ['scarcity', /only \d+ (left|remaining)|\d+ (people|others) (are )?(viewing|looking)|selling fast|son \d+ (ürün|adet|oda)|\d+ kişi (bakıyor|inceliyor)|tükeniyor|nur noch \d+|осталось (всего )?\d+|solo quedan? \d+|plus que \d+/i],
    ['renewal', /auto(matically)?[- ]?renew|renews? (automatically|at|for)|until (you )?cancel|free trial[^.]{0,80}(then|after)|otomatik(?: olarak)? yenilen|iptal edilene kadar|deneme süresi[^.]{0,80}(sonra|ardından)|verlängert sich automatisch|автоматическ\w* (продл|списыв)|se renueva automáticamente|renouvel\w* automatiquement/i],
    ['shaming', /no,? (thanks,? )?i (don'?t|do not|hate|prefer (to )?(pay|miss))|hayır,? .{0,40}(istemiyorum|tasarruf etmek istemiyorum|kaçırmak istiyorum)|nein,? ich möchte (nicht|keine)|нет,? я не хочу|no,? no quiero|non,? je ne veux pas/i],
  ];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let node = walker.nextNode(); node && seen < 4000; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName)) continue;
    const text = node.textContent;
    if (text.trim().length < 4) continue;
    seen += 1;
    for (const [kind, pattern] of rules) {
      if (pattern.test(text) && shown(parent)) add(kind, text);
    }
  }
  return found;
})()
