import { describe, expect, it } from 'vitest';
import { monogram } from './Monogram';

describe('the letter of a site', () => {
  it.each([
    ['https://tr.wikipedia.org/wiki/Kuzgun', 'W'],
    ['https://doc.rust-lang.org/', 'R'],
    ['https://www.instagram.com/', 'I'],
    ['https://giris.ornek.com.tr/', 'O'],
    ['http://127.0.0.1:8080/', '1'],
  ])('%s is %s', (url, letter) => expect(monogram({ url, title: 'Başlık' })).toBe(letter));

  it('comes from the title where there is no site', () => expect(monogram({ url: '', title: 'işler' })).toBe('İ'));
});
