// How quotes are named and written.

import { mark, tx } from '../../lib/lang';
import type { Asset, Quote } from './types';

export const ASSETS: Record<Asset, string> = { fx: mark('Döviz'), gold: mark('Altın (gram)'), crypto: mark('Kripto'), stock: mark('Hisse') };

export const nameOf = (q: Pick<Quote, 'asset' | 'symbol'>) => (q.asset === 'gold' ? tx('GRAM ALTIN') : q.symbol.toUpperCase());

export const lira = (value: number) => `₺${value.toLocaleString(undefined, { maximumFractionDigits: value >= 1000 ? 0 : 2 })}`;

export const percent = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
