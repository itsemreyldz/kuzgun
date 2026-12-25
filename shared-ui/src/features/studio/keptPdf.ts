// Unsaved marks on a PDF while the studio shows something else. Only in memory, gone with a lock.

import { holdWindow } from '../../lib/holdWindow';
import type { History } from '../draw/history';
import type { Mark } from './marks';

export interface OpenPdf {
  name: string;
  data: string;
  pages: number;
  signed: boolean;
}
export interface KeptPdf {
  file: OpenPdf;
  page: number;
  png: string;
  marks: History<Mark[]>;
}

let kept: KeptPdf | null = null;
export const keepPdf = (next: KeptPdf | null) => {
  kept = next;
  holdWindow('pdf', !!next);
};
export const keptPdf = () => kept;
