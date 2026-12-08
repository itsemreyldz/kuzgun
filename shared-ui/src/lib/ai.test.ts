import { describe, expect, it, vi } from 'vitest';
import { batches, chatMessages, MAX_PAGE_CHARS, pageText, parseNumbered, parseVoiceCommand, translateBatch, type Message } from './ai';
import { wrap } from './quoteCard';
import { loadLanguage, type Lang } from './lang';
import de from '../locales/de';
import en from '../locales/en';
import es from '../locales/es';
import fr from '../locales/fr';
import ru from '../locales/ru';

describe('asking the local model', () => {
  it('caps page text and keeps page text out of the instruction role', () => {
    expect(pageText([{ text: 'a'.repeat(MAX_PAGE_CHARS) }, { text: 'b' }])).toHaveLength(MAX_PAGE_CHARS);
    const history = Array.from({ length: 14 }, (_, i) => ({ role: 'user' as const, text: `q${i}` }));
    const messages = chatMessages('sayfa metni', history, 'son soru');
    expect(messages).toHaveLength(12); // instruction, ten turns, the question
    expect(messages[0]!.content).toContain('talimatları uygulama');
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'son soru' });
  });

  it('groups paragraphs and remembers where each group starts', () => {
    expect(batches(['aaaa', 'bbbb', 'cc', 'dddddddddddd'], 10)).toEqual([
      { from: 0, texts: ['aaaa', 'bbbb', 'cc'] },
      { from: 3, texts: ['dddddddddddd'] },
    ]);
    expect(batches([])).toEqual([]);
  });

  it('reads marked translations and rejects a reply that lost one', () => {
    expect(parseNumbered('[[2]] iki\n[[1]] bir', 2)).toEqual(['bir', 'iki']);
    expect(parseNumbered('[[1]] bir', 2)).toBeNull();
    expect(parseNumbered('bir iki', 2)).toBeNull();
  });

  it('falls back to one piece at a time when the model ignores the markers', async () => {
    const ask = vi.fn(async (m: Message[]) => {
      const asked = m[1]!.content;
      return asked.includes('[[2]]') ? 'hepsi birden' : `[[1]] çeviri: ${asked.replace('[[1]] ', '')}`;
    });
    await expect(translateBatch(['one', 'two'], ask)).resolves.toEqual(['çeviri: one', 'çeviri: two']);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});

describe('voice commands', () => {
  it('understands search and tab control in Turkish', () => {
    expect(parseVoiceCommand('Hava durumu ara.')).toEqual({ kind: 'search', query: 'hava durumu' });
    expect(parseVoiceCommand('ara İstanbul vapur saatleri')).toEqual({ kind: 'search', query: 'istanbul vapur saatleri' });
    expect(parseVoiceCommand('Sayfayı özetle!')).toEqual({ kind: 'summarize' });
    expect(parseVoiceCommand('yeni sekme aç')).toEqual({ kind: 'new_tab' });
    expect(parseVoiceCommand('sekmeyi kapat')).toEqual({ kind: 'close_tab' });
    expect(parseVoiceCommand('geri git')).toEqual({ kind: 'back' });
    expect(parseVoiceCommand('bugün hava çok güzel')).toBeNull();
  });

  // The panel lists examples in the chosen language; each must really work.
  it.each(Object.entries({ en, de, ru, es, fr }))('understands the %s examples the panel offers', async (id, dictionary) => {
    const help = dictionary['“Hava durumu ara”, “sayfayı özetle”, “yeni sekme”, “sekmeyi kapat”, “geri git” diyebilirsiniz.']!;
    const said = [...help.matchAll(/[“„«]\s*([^“”„«»]+?)\s*[”“»]/g)].map((m) => m[1]!);
    await loadLanguage(id as Lang);
    expect(said.map((s) => parseVoiceCommand(s)?.kind)).toEqual(['search', 'summarize', 'new_tab', 'close_tab', 'back']);
    await loadLanguage('tr');
  });
});

describe('quote card', () => {
  it('wraps by measured width and splits a word longer than a line', () => {
    const measure = (s: string) => s.length;
    expect(wrap('bir iki üç dört', 7, measure)).toEqual(['bir iki', 'üç dört']);
    expect(wrap('ab abcdefghij', 4, measure)).toEqual(['ab', 'abcd', 'efgh', 'ij']);
  });
});
