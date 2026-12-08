import { describe, expect, it, vi } from 'vitest';
import type { Step, Workflow } from '../../lib/types';
import type { Control } from './agent';
import { type FlowHands, named, runFlow } from './flow';

const controls: Control[] = [
  { path: '#a', kind: 'button', label: 'Sepete ekle ve öde', site: 'a.example' },
  { path: '#b', kind: 'button', label: 'Sepete ekle', site: 'a.example' },
  { path: '#c', kind: 'field', label: 'Adet', site: 'a.example' },
];
const step = (kind: Step['kind'], value = '', extra = ''): Step => ({ kind, value, extra });
const flow = (...steps: Step[]): Workflow => ({ id: 'f', name: 'Akış', steps });
const TAB = { id: 't1', title: 'A', url: 'https://a.example/' };

function hands(allow: boolean) {
  const page = vi.fn(async (_: string, op: string, __?: object) => (op === 'controls' ? controls : op === 'pick' ? ['9 TL', '12 TL'] : op === 'read' ? { title: 'A', text: 'metin' } : 'ok'));
  const h = {
    ask: vi.fn(async () => 'özet'),
    page: page as unknown as FlowHands['page'],
    open: vi.fn(async (url: string) => ({ id: 't2', title: 'B', url })),
    approve: vi.fn(async () => allow),
    step: vi.fn(),
    stopped: () => false,
    settle: vi.fn(async () => {}),
    note: vi.fn(async () => {}),
  } satisfies FlowHands;
  return { h, page };
}

describe('workflows', () => {
  it('carries what it gathers through the model onto a board', async () => {
    const { h, page } = hands(true);
    const out = await runFlow(flow(step('open', 'b.example/x'), step('pick', '.f'), step('ask', 'özetle'), step('note')), [TAB], h);
    expect(out).toBe('özet');
    expect(h.open).toHaveBeenCalledWith('https://b.example/x');
    expect(page.mock.calls[0]![0]).toBe('t2');
    expect(h.note).toHaveBeenCalledWith('Akış', 'özet');
    expect(h.approve).not.toHaveBeenCalled();
  });

  it('presses the exactly named button after a yes, and stops at a no', async () => {
    const yes = hands(true);
    await runFlow(flow(step('click', 'sepete ekle'), step('fill', 'adet', '2')), [TAB], yes.h);
    expect(yes.page.mock.calls.filter((c) => c[1] === 'click' || c[1] === 'fill').map((c) => [c[1], (c[2] as Control).path])).toEqual([
      ['click', '#b'],
      ['fill', '#c'],
    ]);
    expect(yes.h.settle).toHaveBeenCalledTimes(1);

    const no = hands(false);
    await expect(runFlow(flow(step('click', 'Sepete ekle'), step('read')), [TAB], no.h)).rejects.toThrow('1. Öğeye bas: Kullanıcı izin vermedi.');
    expect(no.page.mock.calls.map((c) => c[1])).toEqual(['controls']);
  });

  it('says which step could not be done', async () => {
    const { h } = hands(true);
    await expect(runFlow(flow(step('read'), step('click', 'Yok')), [TAB], h)).rejects.toThrow('2. Öğeye bas: Sayfada bulunamadı: Yok');
    await expect(runFlow(flow(step('read')), [], h)).rejects.toThrow('Açık bir web sayfası yok.');
    expect(named(controls, 'adet', ['button'])).toBeUndefined();
  });
});
