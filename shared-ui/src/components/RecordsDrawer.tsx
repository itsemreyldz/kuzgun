// Secure notes, payment cards and documents. Loaded only when opened (React.lazy). A note's
// text is fetched for that note alone; a card number never reaches the interface.

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { CardInput, CardMeta, NoteMeta } from '../lib/types';
import { Button, Drawer, Field, IconButton, inputClass } from './ui';
import { EditIcon, TrashIcon } from './icons';
import { Documents } from './Documents';

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

const EMPTY_CARD: CardInput = { label: '', holder: '', number: '', exp_month: 1, exp_year: new Date().getFullYear() };
const heading = 'telemetry px-4 pt-4 pb-1 text-ink-faint';
const row = 'flex min-h-11 items-center gap-2 border-b border-line px-4';

interface NoteDraft {
  id: string | null;
  title: string;
  body: string;
}

function NoteForm({ draft, onDone }: { draft: NoteDraft; onDone: () => void }) {
  const [note, setNote] = useState(draft);
  const bodyId = useId();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bridge.notesSave(note.id, note.title, note.body);
      say('Not kasaya şifreli olarak kaydedildi.');
      onDone();
    } catch (err) {
      complain(err);
    }
  };
  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <Field label="Başlık" value={note.title} maxLength={200} onChange={(e) => setNote({ ...note, title: e.target.value })} data-autofocus />
      <label htmlFor={bodyId} className="text-[13px] font-medium">
        Not
      </label>
      <textarea
        id={bodyId}
        value={note.body}
        rows={12}
        onChange={(e) => setNote({ ...note, body: e.target.value })}
        className={`${inputClass} min-h-48 resize-y py-2`}
      />
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onDone}>
          Vazgeç
        </Button>
        <Button type="submit" variant="primary" disabled={!note.title.trim()}>
          Notu kaydet
        </Button>
      </div>
    </form>
  );
}

function CardForm({ onDone }: { onDone: () => void }) {
  const [card, setCard] = useState(EMPTY_CARD);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bridge.cardsAdd(card);
      say('Kart kasaya kaydedildi.');
      onDone();
    } catch {
      setError('Kart bilgileri geçersiz. Numarayı ve son kullanma tarihini kontrol edin.');
    }
  };
  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <Field label="Kart adı" value={card.label} maxLength={100} onChange={(e) => setCard({ ...card, label: e.target.value })} data-autofocus />
      <Field label="Kart üzerindeki isim" value={card.holder} maxLength={100} onChange={(e) => setCard({ ...card, holder: e.target.value })} />
      <Field
        label="Kart numarası"
        inputMode="numeric"
        autoComplete="off"
        value={card.number}
        maxLength={23}
        onChange={(e) => setCard({ ...card, number: e.target.value })}
        error={error}
      />
      <div className="flex gap-3">
        <Field
          label="Ay"
          type="number"
          min={1}
          max={12}
          value={card.exp_month}
          onChange={(e) => setCard({ ...card, exp_month: Number(e.target.value) })}
        />
        <Field
          label="Yıl"
          type="number"
          min={2000}
          max={2100}
          value={card.exp_year}
          onChange={(e) => setCard({ ...card, exp_year: Number(e.target.value) })}
        />
      </div>
      <p className="text-xs text-ink-dim">Güvenlik kodu (CVV) hiçbir zaman saklanmaz.</p>
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onDone}>
          Vazgeç
        </Button>
        <Button type="submit" variant="primary" disabled={!card.number.trim()}>
          Kartı kaydet
        </Button>
      </div>
    </form>
  );
}

export default function RecordsDrawer() {
  const tab = useUI(activeTab);
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [cards, setCards] = useState<CardMeta[]>([]);
  const [note, setNote] = useState<NoteDraft | null>(null);
  const [addingCard, setAddingCard] = useState(false);

  const reload = useCallback(() => {
    void bridge.notesList().then(setNotes, complain);
    void bridge.cardsList().then(setCards, complain);
  }, []);
  useEffect(reload, [reload]);

  const done = () => {
    setNote(null);
    setAddingCard(false);
    reload();
  };
  const run = (op: Promise<unknown>, message: string) => void op.then(() => (say(message), reload()), complain);

  const openNote = async (n: NoteMeta) => {
    try {
      setNote({ id: n.id, title: n.title, body: await bridge.notesGet(n.id) });
    } catch (e) {
      complain(e);
    }
  };

  const fill = async (card: CardMeta) => {
    if (!tab?.url) return say('Önce ödeme sayfasını açın.');
    try {
      await bridge.cardsFill(tab.id, card.id);
      say('Kart bilgileri sayfaya dolduruldu.');
    } catch (e) {
      const { code } = toCmdError(e);
      say(
        code === 'no_form'
          ? 'Bu sayfada ödeme formu bulunamadı.'
          : code === 'insecure_page'
            ? 'Kart yalnızca güvenli (https) sayfalarda doldurulur.'
            : 'Kart doldurulamadı.',
      );
    }
  };

  return (
    <Drawer title="Notlar, kartlar, belgeler" onClose={() => useUI.getState().setPanel(null)}>
      {note ? (
        <NoteForm draft={note} onDone={done} />
      ) : addingCard ? (
        <CardForm onDone={done} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          <h3 className={heading}>ŞİFRELİ NOTLAR</h3>
          <ul>
            {notes.map((n) => (
              <li key={n.id} className={row}>
                <span className="min-w-0 flex-1 truncate text-[13px]">{n.title}</span>
                <IconButton label={`${n.title} notunu aç`} onClick={() => void openNote(n)}>
                  <EditIcon width={14} height={14} />
                </IconButton>
                <IconButton label={`${n.title} notunu sil`} onClick={() => run(bridge.notesRemove(n.id), 'Not silindi.')}>
                  <TrashIcon width={14} height={14} />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="px-4 pt-2">
            <Button onClick={() => setNote({ id: null, title: '', body: '' })}>Yeni not</Button>
          </div>

          <h3 className={heading}>ÖDEME KARTLARI</h3>
          <ul>
            {cards.map((c) => (
              <li key={c.id} className={`${row} flex-wrap py-1`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]">{c.label}</span>
                  <span className="block font-mono text-[11px] text-ink-faint">
                    {c.brand} •••• {c.last4} · {String(c.exp_month).padStart(2, '0')}/{c.exp_year}
                  </span>
                </span>
                <Button onClick={() => void fill(c)}>Doldur</Button>
                <Button variant="quiet" onClick={() => run(bridge.cardsCopy(c.id), 'Kart numarası kopyalandı; birazdan panodan silinir.')}>
                  Kopyala
                </Button>
                <IconButton label={`${c.label} kartını sil`} onClick={() => run(bridge.cardsRemove(c.id), 'Kart silindi.')}>
                  <TrashIcon width={14} height={14} />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="px-4 pt-2">
            <Button onClick={() => setAddingCard(true)}>Yeni kart</Button>
          </div>

          <Documents />
        </div>
      )}
    </Drawer>
  );
}
