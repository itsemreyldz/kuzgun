// `kuzgun://canvas`: cards on an endless plane, joined by lines, kept as boards in the vault.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mark, tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { cardPaneId } from '../../lib/dock';
import type { Board, CardKind } from '../../lib/types';
import { useUI } from '../../store';
import { Button, inputClass, Modal } from '../../components/ui';
import Card from './Card';
import { freeSpot, liveCards, MAX_LIVE, newBoard, newCard, patchCard, removeCard, STILL, toFront, toggleLink, type View, ZOOMS } from './model';
import { arrows, drag } from './drag';

const SAVE_AFTER_MS = 400;
const ADD: [CardKind, string][] = [
  ['web', mark('Web kartı')],
  ['note', mark('Not kartı')],
  ['quote', mark('Alıntı kartı')],
  ['table', mark('Tablo kartı')],
];
const report = (e: unknown) => useUI.setState({ toast: toCmdError(e).message });

/** The open board and its pending write: changes are saved shortly after they stop. */
function useBoards() {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const pending = useRef<Board | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (next?.name.trim()) void bridge.boardSave(next).catch(report);
  }, []);

  useEffect(() => {
    void bridge.boardsList().then((all) => {
      const sorted = [...all].sort((a, b) => b.updated_ms - a.updated_ms);
      setBoards(sorted);
      setBoard(sorted[0] ?? null);
    }, report);
    return flush;
  }, [flush]);

  useEffect(() => {
    const unlisten = bridge.onMesh((e) => {
      if (e.kind !== 'board') return;
      void bridge.boardsList().then((all) => {
        setBoards(all);
        // An edit of ours that is still waiting to be saved goes first.
        setBoard((current) => (pending.current ? current : (all.find((b) => b.id === (current?.id ?? e.id)) ?? current)));
      }, report);
    });
    return () => void unlisten.then((stop) => stop());
  }, []);

  const change = useCallback(
    (edit: (current: Board) => Board) =>
      setBoard((current) => {
        if (!current) return current;
        const next = edit(current);
        if (next === current) return current;
        pending.current = next;
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, SAVE_AFTER_MS);
        return next;
      }),
    [flush],
  );

  // The list follows the open board, so switching away and back loses nothing.
  const listed = boards?.map((b) => (b.id === board?.id ? board : b)) ?? null;

  const open = (next: Board) => {
    flush();
    setBoards(listed);
    setBoard(next);
  };
  const create = () => {
    flush();
    const next = newBoard(tx('Pano {0}', (listed?.length ?? 0) + 1));
    setBoards([...(listed ?? []), next]);
    setBoard(next);
    void bridge.boardSave(next).catch(report);
  };
  const remove = () => {
    if (!board) return;
    clearTimeout(timer.current);
    pending.current = null;
    const rest = (listed ?? []).filter((b) => b.id !== board.id);
    setBoards(rest);
    setBoard(rest[0] ?? null);
    void bridge.boardRemove(board.id).catch(report);
  };

  return { boards: listed, board, change, open, create, remove };
}

export default function CanvasPage() {
  const { boards, board, change, open, create, remove } = useBoards();
  const [view, setView] = useState<View>({ x: 24, y: 24, zoom: 1 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [joining, setJoining] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const plane = useRef<HTMLDivElement>(null);
  const pages = useUI((s) => s.canvasPages);
  const live = board ? liveCards(board.cards, view, size.w, size.h) : new Set<string>();
  const wanted = [...live].join(' ');
  const web = board?.cards.filter((c) => c.kind === 'web' && c.url) ?? [];
  const addresses = web.map((c) => `${c.id} ${c.url}`).join('\n');

  useLayoutEffect(() => {
    const el = plane.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [!board]);

  // A page that was opened stays loaded while its card is out of sight, up to the limit.
  useEffect(() => {
    const open = useUI.getState().canvasPages;
    const known = web.map((c) => ({ id: cardPaneId(c.id), url: c.url, shown: live.has(c.id) }));
    const next = [...known.filter((p) => !p.shown && open.some((o) => o.id === p.id)), ...known.filter((p) => p.shown)]
      .slice(-MAX_LIVE)
      .map(({ id, url }) => ({ id, url }));
    if (JSON.stringify(next) !== JSON.stringify(open)) useUI.setState({ canvasPages: next });
  }, [wanted, addresses]);
  // Leaving the canvas closes its pages.
  useEffect(() => () => useUI.setState({ canvasPages: [] }), []);

  const zoom = (step: number) => {
    const at = ZOOMS.indexOf(view.zoom as (typeof ZOOMS)[number]);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))]!;
    // The middle of what is on screen stays in the middle.
    const factor = next / view.zoom;
    setView({ zoom: next, x: Math.round(size.w / 2 - (size.w / 2 - view.x) * factor), y: Math.round(size.h / 2 - (size.h / 2 - view.y) * factor) });
  };
  const pan = (from: View) => (dx: number, dy: number) => setView({ ...from, x: Math.round(from.x + dx), y: Math.round(from.y + dy) });

  const join = (id: string) => {
    if (!joining) return setJoining(id);
    change((b) => toggleLink(b, joining, id));
    setJoining(null);
  };
  const centre = (id: string) => {
    const c = board!.cards.find((card) => card.id === id)!;
    return { x: c.x + c.w / 2, y: c.y + c.h / 2 };
  };

  return (
    <section aria-label={tx('Çalışma tuvali')} data-testid="canvas" className="flex h-full min-h-0 flex-col bg-obsidian">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        {board && (
          <>
            <select
              aria-label={tx('Pano seç')}
              value={board.id}
              onChange={(e) => {
                const next = boards!.find((b) => b.id === e.target.value);
                if (next) open(next);
                setJoining(null);
              }}
              className={`${inputClass} !w-40`}
            >
              {boards!.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input value={board.name} onChange={(e) => change((b) => ({ ...b, name: e.target.value }))} aria-label={tx('Panonun adı')} maxLength={80} className={`${inputClass} !w-40`} />
          </>
        )}
        <Button onClick={create}>{tx('Yeni pano')}</Button>
        {board && (
          <>
            <Button variant="danger" onClick={() => setAsking(true)}>
              {tx('Panoyu sil')}
            </Button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
            {ADD.map(([kind, label]) => (
              <Button key={kind} disabled={board.cards.length >= 100} onClick={() => change((b) => ({ ...b, cards: [...b.cards, newCard(kind, ...freeSpot(b, view, size.w, size.h, kind))] }))}>
                {tx(label)}
              </Button>
            ))}
            <span className="ml-auto flex items-center gap-1">
              <Button aria-label={tx('Uzaklaştır')} disabled={view.zoom === ZOOMS[0]} onClick={() => zoom(-1)}>
                −
              </Button>
              <Button aria-label={tx('Görünümü sıfırla')} onClick={() => setView({ x: 24, y: 24, zoom: 1 })}>
                %{Math.round(view.zoom * 100)}
              </Button>
              <Button aria-label={tx('Yakınlaştır')} disabled={view.zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => zoom(1)}>
                +
              </Button>
            </span>
          </>
        )}
      </div>

      {!board ? (
        boards && <p className="p-6 text-[13px] text-ink-dim">{tx('Henüz pano yok. "Yeni pano" ile başlayın; panolar şifreli kasada durur.')}</p>
      ) : (
        <div
          ref={plane}
          tabIndex={0}
          aria-label={tx('Tuval: ok tuşlarıyla kaydırın')}
          onPointerDown={(e) => {
            setJoining(null);
            drag(e, pan(view));
          }}
          onKeyDown={(e) => arrows(e, (dx, dy) => pan(view)(-dx, -dy))}
          onWheel={(e) => {
            // Over a card the wheel scrolls the card.
            if (e.target === e.currentTarget) setView((v) => ({ ...v, x: Math.round(v.x - e.deltaX), y: Math.round(v.y - e.deltaY) }));
          }}
          className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden"
        >
          <div className="absolute top-0 left-0" style={{ ...STILL, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: '0 0' }}>
            <svg aria-hidden="true" width="1" height="1" className="pointer-events-none absolute top-0 left-0 overflow-visible">
              {board.links.map(([a, b]) => {
                const from = centre(a);
                const to = centre(b);
                return <line key={`${a}-${b}`} data-testid="canvas-link" x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="stroke-accent" strokeWidth="2" />;
              })}
            </svg>
            {[...board.cards]
              .sort((a, b) => a.id.localeCompare(b.id))
              .map((card) => (
                <Card
                  key={card.id}
                  card={card}
                  layer={board.cards.indexOf(card)}
                  live={live.has(card.id) && pages.some((p) => p.id === cardPaneId(card.id))}
                  zoom={view.zoom}
                  joining={joining === card.id}
                  change={(patch) => change((b) => patchCard(b, card.id, patch))}
                  remove={() => {
                    setJoining(null);
                    change((b) => removeCard(b, card.id));
                  }}
                  front={() => change((b) => toFront(b, card.id))}
                  join={() => join(card.id)}
                />
              ))}
          </div>
        </div>
      )}
      {asking && board && (
        <Modal title={tx('Pano silinsin mi?')} description={tx('"{0}" panosu ve kartları silinir; geri alınamaz.', board.name)} onClose={() => setAsking(false)}>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setAsking(false)}>{tx('Vazgeç')}</Button>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                remove();
              }}
            >
              {tx('Sil')}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
