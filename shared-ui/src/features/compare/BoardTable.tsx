// The comparison itself: read, put right by hand, and led back to where each column comes from.
import { Button } from '../../components/ui';
import { boardRows, cheapest, corrected, featureNames, fieldText, listingFields, type BoardField } from '../../lib/compare';
import { hostKey } from '../../lib/site';
import { tx } from '../../lib/lang';
import type { Product } from '../../lib/types';
import { useUI } from '../../store';

export interface Column {
  product: Product | null;
  /** Null for a column filled in by hand. */
  tab: { id: string; url: string } | null;
}

const same = (a: string, b: string) => a.toLocaleLowerCase('tr-TR') === b.toLocaleLowerCase('tr-TR');

export function BoardTable({ columns, editing, onChange }: { columns: Column[]; editing: boolean; onChange: (columns: Column[]) => void }) {
  const products = columns.map((c) => c.product);
  const best = cheapest(products);
  const visit = (id: string) => {
    useUI.getState().openTool(null);
    useUI.getState().selectTab(id);
  };
  const names = featureNames(products);
  const fields: [string, BoardField][] = [
    [tx('Ürün'), 'title'],
    [tx('Fiyat'), 'price'],
    ...[...listingFields().filter((f) => !names.some((n) => same(n, f))), ...names].map((name): [string, BoardField] => [name, { feature: name }]),
    [tx('Puan'), 'rating'],
  ];
  const label = 'py-1.5 pr-3 text-left font-medium text-ink-dim';
  return (
    <table className="w-full border-collapse text-[13px]">
      <tbody>
        <tr className="border-b border-line align-top">
          <th scope="row" className={label}>
            {tx('Kaynak')}
          </th>
          {columns.map(({ tab }, i) => (
            <td key={i} className="px-2 py-1.5">
              {tab ? (
                <button type="button" title={tab.url} onClick={() => visit(tab.id)} className="cursor-pointer text-left text-accent underline-offset-2 hover:underline">
                  {hostKey(tab.url) || tab.url}
                </button>
              ) : (
                <span className="text-ink-dim">{tx('Elle girildi')}</span>
              )}
              {editing && columns.length > 1 && (
                <Button variant="quiet" className="ml-1" aria-label={tx('{0}. sütunu çıkar', i + 1)} onClick={() => onChange(columns.filter((_, at) => at !== i))}>
                  {tx('Çıkar')}
                </Button>
              )}
            </td>
          ))}
        </tr>
        {editing
          ? fields.map(([name, field]) => (
              <tr key={name} className="border-b border-line">
                <th scope="row" className={label}>
                  {name}
                </th>
                {columns.map((column, i) => (
                  <td key={i} className="px-1 py-1">
                    <input
                      aria-label={`${name}, ${i + 1}`}
                      maxLength={200}
                      value={fieldText(column.product, field)}
                      onChange={(e) => onChange(columns.map((c, at) => (at === i ? { ...c, product: corrected(c.product, field, e.target.value) } : c)))}
                      className="kz-field h-8 w-full min-w-32 rounded-md border border-line-strong bg-surface px-2 text-[13px]"
                    />
                  </td>
                ))}
              </tr>
            ))
          : boardRows(products).map(([name, ...cells]) => (
              <tr key={name} className="border-b border-line align-top">
                <th scope="row" className={label}>
                  {name}
                </th>
                {cells.map((cell, i) => (
                  <td key={i} className={`px-2 py-1.5 ${name === tx('Fiyat') && i === best ? 'font-semibold text-accent' : ''}`}>
                    {cell || '—'}
                    {name === tx('Fiyat') && i === best && <span className="telemetry ml-2">{tx('En ucuz')}</span>}
                  </td>
                ))}
              </tr>
            ))}
      </tbody>
    </table>
  );
}
