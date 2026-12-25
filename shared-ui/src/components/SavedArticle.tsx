// A page saved in the offline bag, for reading.
import { locale, tx } from '../lib/lang';
import type { Article } from '../lib/types';
import { hostOf } from '../lib/url';
import { Button, Modal } from './ui';

export const when = (ms: number) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

export function SavedArticle({ article, onClose }: { article: Article; onClose: () => void }) {
  return (
    <Modal title={article.title || hostOf(article.url)} description={tx('{0} • {1} tarihli kopya', hostOf(article.url), when(article.saved_ms))} onClose={onClose} className="max-w-2xl">
      <article className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto text-[15px] leading-7">
        {article.blocks.map((b, i) =>
          /^h[1-4]$/.test(b.tag) ? (
            <h3 key={i} className="text-base font-semibold">
              {b.text}
            </h3>
          ) : b.tag === 'li' ? (
            <p key={i} className="pl-4">
              • {b.text}
            </p>
          ) : (
            <p key={i} className={b.tag === 'blockquote' ? 'border-l-2 border-accent pl-3 text-ink-dim' : ''}>
              {b.text}
            </p>
          ),
        )}
      </article>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" onClick={onClose}>
          {tx('Kapat')}
        </Button>
      </div>
    </Modal>
  );
}
