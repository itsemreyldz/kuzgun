// The drawing of the studio while its page is closed or shows something else. Only in memory, and
// gone with a lock: leaving the page loses nothing, and nothing outlives the open vault.

import { holdWindow } from '../../lib/holdWindow';
import { isDirty, type History } from './history';

export interface Kept {
  history: History;
  name: string;
}

let kept: Kept | null = null;
export const keepDrawing = (next: Kept | null) => {
  kept = next;
  holdWindow('drawing', !!next && isDirty(next.history));
};
export const keptDrawing = () => kept;
