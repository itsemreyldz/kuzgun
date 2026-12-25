// What would be lost if KUZGUN closed now, in words. Tabs and form drafts come back by themselves.
import { isDirty } from '../features/draw/history';
import { keptDrawing } from '../features/draw/kept';
import { keptPdf } from '../features/studio/keptPdf';
import { useUI } from '../store';
import { tx } from './lang';

export function unsaved(): string[] {
  const drawing = keptDrawing();
  // A finished one that was not saved yet is only a temporary file.
  const running = useUI.getState().downloads.filter((d) => ['active', 'paused', 'interrupted', 'ready'].includes(d.state)).length;
  return [
    ...(drawing && isDirty(drawing.history) ? [tx('Kaydedilmemiş çizim: {0}', drawing.name)] : []),
    ...(keptPdf() ? [tx('Kaydedilmemiş PDF işaretleri: {0}', keptPdf()!.file.name)] : []),
    ...(running ? [tx('Süren veya kaydedilmemiş indirme: {0}', running)] : []),
  ];
}
