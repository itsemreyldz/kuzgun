import { describe, expect, it } from 'vitest';
import { freeSpot, liveCards, newBoard, newCard, removeCard, toFront, toggleLink, webAddress } from './model';

const web = (id: string, x: number, over = {}) => ({ ...newCard('web', x, 10, { url: 'https://a.example/', w: 200, h: 200 }), id, ...over });
const view = { x: 0, y: 0, zoom: 1 };

describe('board model', () => {
  it('joins and unjoins, and a removed card takes its lines along', () => {
    let board = { ...newBoard('p'), cards: [web('a', 0), web('b', 300)] };
    board = toggleLink(board, 'a', 'b');
    expect(board.links).toEqual([['a', 'b']]);
    expect(toggleLink(board, 'b', 'a').links).toEqual([]);
    expect(toggleLink(board, 'a', 'a')).toBe(board);
    expect(removeCard(board, 'b').links).toEqual([]);
    expect(toFront(board, 'a').cards.map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('shows a page only at full size, wholly on screen and with nothing on top', () => {
    const cards = [web('a', 0), web('b', 300)];
    expect([...liveCards(cards, view, 600, 400)]).toEqual(['a', 'b']);
    expect(liveCards(cards, { ...view, zoom: 0.75 }, 600, 400).size).toBe(0);
    expect([...liveCards(cards, view, 450, 400)]).toEqual(['a']);
    expect([...liveCards(cards, { ...view, x: -10 }, 600, 400)]).toEqual(['b']);
    const note = newCard('note', 0, 100);
    expect([...liveCards([...cards, note], view, 600, 400)]).toEqual(['b']);
    expect([...liveCards([note, ...cards], view, 600, 400)]).toEqual(['a', 'b']);
    const many = [0, 1, 2, 3, 4, 5].map((i) => web(`c${i}`, i * 210));
    expect([...liveCards(many, view, 2000, 400)]).toEqual(['c2', 'c3', 'c4', 'c5']);
  });

  it('puts a new card where nothing is, and in the middle when the screen is full', () => {
    const board = { ...newBoard('p'), cards: [newCard('note', 0, 0)] };
    const [x, y] = freeSpot(board, view, 800, 600, 'note');
    expect(x >= 276 || y >= 196).toBe(true);
    expect(x + 260 <= 800 && y + 180 <= 600).toBe(true);
    expect(freeSpot(board, view, 300, 220, 'note')).toEqual([48, 48]);
  });

  it('takes only web addresses', () => {
    expect(webAddress(' ornek.com/a ')).toBe('https://ornek.com/a');
    expect(webAddress('http://localhost:3000/x')).toBe('http://localhost:3000/x');
    for (const bad of ['', 'iki kelime', 'file:///c:/x', 'javascript:alert(1)', 'kelime']) expect(webAddress(bad)).toBe('');
  });
});
