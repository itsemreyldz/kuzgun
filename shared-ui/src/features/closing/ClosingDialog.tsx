// Asked when the window is about to close while something would be deleted or lost with it.
import { Button, Modal } from '../../components/ui';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';

export function ClosingDialog() {
  const losses = useUI((s) => s.closing);
  // Only finished files can still be kept, and only while the vault is open.
  const ready = useUI((s) => (s.phase === 'unlocked' ? s.downloads.filter((d) => d.state === 'ready') : []).length);
  const rest = useUI((s) => s.downloads.some((d) => ['active', 'paused', 'interrupted'].includes(d.state)));
  const pages = useUI((s) => s.tabs.filter((t) => t.url).length);
  if (!losses) return null;
  const { stayOpen, closeAnyway, keepAndClose } = useUI.getState();
  // Keeping the files answers the question only if they are all there is to lose.
  const enough = ready > 0 && !rest && losses.length === 1;
  return (
    <Modal title={tx('Kapatmadan önce')} description={losses.length ? tx('KUZGUN şimdi kapanırsa şunlar kaybolur:') : tx('{0} sekme açık. Normal sekmeler sonraki açılışta geri açılabilir; gizli sekmeler geri gelmez.', pages)} onClose={stayOpen} className="max-w-md">
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px]">
        {losses.map((l) => (
          <li key={l} className="break-words">
            {l}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="danger" onClick={closeAnyway}>
          {tx('Yine de kapat')}
        </Button>
        <Button variant={enough ? undefined : 'primary'} onClick={stayOpen}>
          {tx('Vazgeç')}
        </Button>
        {enough && (
          <Button variant="primary" data-autofocus onClick={() => void keepAndClose()}>
            {tx('İndirileni kaydet ve kapat')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
