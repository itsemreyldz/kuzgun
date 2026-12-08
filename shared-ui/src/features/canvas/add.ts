// Put something on a board from elsewhere in the app.

import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import type { Board, BoardCard, CardKind } from '../../lib/types';
import { newBoard, newCard } from './model';

/** Add a card to the board worked on last (making one if there is none); answers its name. */
export async function addToBoard(kind: CardKind, fill: Partial<BoardCard>): Promise<string> {
  const boards = await bridge.boardsList();
  const board: Board = boards.sort((a, b) => b.updated_ms - a.updated_ms)[0] ?? newBoard(tx('Pano'));
  // To the right of what is there, so nothing is covered.
  const right = board.cards.reduce((edge, c) => Math.max(edge, c.x + c.w), 0);
  await bridge.boardSave({ ...board, cards: [...board.cards, newCard(kind, right + 24, 24, fill)] });
  return board.name;
}
