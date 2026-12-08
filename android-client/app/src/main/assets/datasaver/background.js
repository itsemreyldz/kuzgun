// Data saver: while this built-in extension is on, pictures, video, sound and web
// fonts are not downloaded.
browser.webRequest.onBeforeRequest.addListener(
  () => ({ cancel: true }),
  { urls: ['<all_urls>'], types: ['image', 'imageset', 'media', 'font'] },
  ['blocking'],
);
