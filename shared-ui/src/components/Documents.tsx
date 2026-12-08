// The document vault: scans and PDFs kept encrypted. Viewing happens from memory;
// a readable copy is written only when the user asks for one.

import { tx } from '../lib/lang';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import { sizeText, toBase64 } from '../lib/files';
import type { DocumentMeta, OpenedDocument } from '../lib/types';
import { Button, IconButton, Modal } from './ui';
import { TrashIcon } from './icons';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

const textOf = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));

function Viewer({ doc, onClose }: { doc: DocumentMeta; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<OpenedDocument | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    bridge.documentsOpen(doc.id, page).then(
      (o) => current && setOpen(o),
      (e) => {
        const err = toCmdError(e);
        if (current) setFailed(errorText(err.code, err.message));
      },
    );
    return () => {
      current = false;
    };
  }, [doc.id, page]);

  return (
    <Modal title={doc.name} description={tx('Bu görüntü yalnız bellekte; diske geçici dosya yazılmaz.')} onClose={onClose} className="max-w-4xl">
      <div className="mt-4 max-h-[60vh] overflow-auto rounded border border-line">
        {failed ? (
          <p role="alert" className="p-4 text-[13px] text-warn">
            {failed}
          </p>
        ) : !open ? (
          <p className="p-4 text-[13px] text-ink-dim">{tx('Açılıyor…')}</p>
        ) : open.mime.startsWith('image/') ? (
          <img src={`data:${open.mime};base64,${open.data}`} alt={open.pages ? tx('{0}, sayfa {1}', doc.name, page + 1) : doc.name} className="mx-auto block max-w-full" />
        ) : open.mime.startsWith('text/') ? (
          <pre className="p-4 text-[12px] whitespace-pre-wrap">{textOf(open.data)}</pre>
        ) : (
          <p className="p-4 text-[13px] text-ink-dim">{tx('Bu dosya türü burada gösterilemiyor. İsterseniz kopyasını kaydedebilirsiniz.')}</p>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        {open && open.pages > 1 ? (
          <div className="flex items-center gap-2">
            <Button disabled={page === 0} onClick={() => setPage(page - 1)}>
              {tx('Önceki sayfa')}
            </Button>
            <span className="text-[13px] text-ink-dim">
              {page + 1} / {open.pages}
            </span>
            <Button disabled={page >= open.pages - 1} onClick={() => setPage(page + 1)}>
              {tx('Sonraki sayfa')}
            </Button>
          </div>
        ) : (
          <span />
        )}
        <Button variant="primary" onClick={onClose}>
          {tx('Kapat')}
        </Button>
      </div>
    </Modal>
  );
}

export function Documents() {
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [viewing, setViewing] = useState<DocumentMeta | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const reload = useCallback(() => void bridge.documentsList().then(setDocs, complain), []);
  useEffect(reload, [reload]);

  const add = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      if (file.size > MAX_DOCUMENT_BYTES) {
        say(tx('{0}: en fazla 50 MB eklenebilir.', file.name));
        continue;
      }
      try {
        await bridge.documentsAdd(file.name, file.type, await toBase64(file));
        say(tx('{0} kasaya şifrelenerek eklendi. Asıl dosya yerinde duruyor.', file.name));
      } catch (e) {
        complain(e);
      }
    }
    reload();
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void add(e.dataTransfer.files);
  };

  return (
    <section aria-label={tx('Belge kasası')}>
      <h3 className="telemetry px-4 pt-4 pb-1 text-ink-faint">{tx('BELGE KASASI')}</h3>
      <ul>
        {docs.map((d) => (
          <li key={d.id} className="flex min-h-11 flex-wrap items-center gap-2 border-b border-line px-4 py-1">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]">{d.name}</span>
              <span className="block text-[11px] text-ink-faint">{sizeText(d.size)}</span>
            </span>
            <Button aria-label={tx('{0} belgesini görüntüle', d.name)} onClick={() => setViewing(d)}>
              {tx('Görüntüle')}
            </Button>
            <Button
              variant="quiet"
              aria-label={tx('{0} belgesinin kopyasını kaydet', d.name)}
              onClick={() => void bridge.documentsExport(d.id).then((path) => path && say(tx('Kopya kaydedildi: {0}', path)), complain)}
            >
              {tx('Kopya')}
            </Button>
            {removing === d.id ? (
              <Button
                variant="danger"
                onClick={() =>
                  void bridge.documentsRemove(d.id).then(() => {
                    setRemoving(null);
                    say(tx('Belge kasadan silindi.'));
                    reload();
                  }, complain)
                }
              >
                {tx('Kalıcı sil')}
              </Button>
            ) : (
              <IconButton label={tx('{0} belgesini sil', d.name)} onClick={() => setRemoving(d.id)}>
                <TrashIcon width={14} height={14} />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      <div
        data-testid="document-drop"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`mx-4 mt-2 rounded border border-dashed p-3 text-center ${over ? 'border-accent' : 'border-line-strong'}`}
      >
        <p className="mb-2 text-xs text-ink-dim">{tx('Kimlik, pasaport ya da sözleşme dosyalarını buraya sürükleyin.')}</p>
        <Button onClick={() => input.current?.click()}>{tx('Dosya ekle')}</Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label={tx('Belge seç')}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {viewing && <Viewer doc={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}
