// Saved logins. Loaded only when opened (React.lazy). Secrets are fetched for
// one entry at a time, and only to edit it; copying happens inside the shell.

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import { pastSignIn } from '../lib/accounts';
import type { HealthIssue, CaptureOffer, CredentialInput, CredentialMeta, GeneratorOptions, SecretField } from '../lib/types';
import { Button, Drawer, Empty, Field, IconButton, inputClass } from './ui';
import { ClockIcon, EditIcon, EyeIcon, EyeOffIcon, KeyIcon, PlusIcon, TrashIcon, UserIcon } from './icons';

const ENTRY_INVALID =
  'Kayıt geçersiz: bir ad veya web adresi, 1–1000 karakterlik bir parola ve (varsa) geçerli bir doğrulama anahtarı gerekir.';

const DEFAULT_OPTIONS: GeneratorOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  exclude_ambiguous: true,
};

const OPTION_LABELS: [keyof Omit<GeneratorOptions, 'length'>, string][] = [
  ['lowercase', 'Küçük harf'],
  ['uppercase', 'Büyük harf'],
  ['digits', 'Rakam'],
  ['symbols', 'Semboller'],
  ['exclude_ambiguous', 'Karıştırılan karakterleri çıkar (0/O, 1/l)'],
];

const webOrigin = (url: string) => (/^https?:\/\//i.test(url) ? new URL(url).origin : '');
const hostOf = (origin: string) => origin.replace(/^https?:\/\//i, '');

const say = (message: string) => useUI.getState().showToast(message);
const complain = (e: unknown) => {
  const err = toCmdError(e);
  say(errorText(err.code, err.message));
};

async function copy(entry: CredentialMeta, field: SecretField) {
  try {
    const { clears_in, valid_for } = await bridge.passwordsCopy(entry.id, field);
    const what = field === 'username' ? 'Kullanıcı adı' : field === 'password' ? 'Parola' : `Kod (${valid_for} sn geçerli)`;
    say(`${what} kopyalandı. ${clears_in} sn sonra panodan silinir.`);
  } catch (e) {
    complain(e);
  }
}

interface Editing {
  /** `null` for a new entry. */
  id: string | null;
  input: CredentialInput;
}

function EntryForm({ editing, onDone }: { editing: Editing; onDone: () => void }) {
  const [input, setInput] = useState(editing.input);
  const [show, setShow] = useState(false);
  const [options, setOptions] = useState<GeneratorOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordId = useId();
  const notesId = useId();
  const set = (patch: Partial<CredentialInput>) => setInput((old) => ({ ...old, ...patch }));

  const generate = async (next: GeneratorOptions) => {
    setOptions(next);
    try {
      set({ password: await bridge.passwordsGenerate(next) });
      setShow(true);
      setError(null);
    } catch {
      setError('En az bir karakter türü seçin; uzunluk 8–128 olmalı.');
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const value = { ...input, totp_secret: input.totp_secret?.trim() || null };
    try {
      if (editing.id) await bridge.passwordsUpdate(editing.id, value);
      else await bridge.passwordsAdd(value);
      onDone();
    } catch (e) {
      const err = toCmdError(e);
      setError(err.code === 'invalid_input' ? ENTRY_INVALID : errorText(err.code, err.message));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-label={editing.id ? 'Kaydı düzenle' : 'Yeni kayıt'}>
      <Field label="Ad" value={input.title} onChange={(e) => set({ title: e.target.value })} data-autofocus />
      <Field label="Adres" inputMode="url" value={input.url} onChange={(e) => set({ url: e.target.value })} spellCheck={false} />
      <Field label="Kullanıcı adı" value={input.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" spellCheck={false} />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={passwordId} className="text-[13px] font-medium">
          Parola
        </label>
        <div className="flex gap-1">
          <input
            id={passwordId}
            type={show ? 'text' : 'password'}
            value={input.password}
            onChange={(e) => set({ password: e.target.value })}
            autoComplete="off"
            spellCheck={false}
            className={`${inputClass} font-mono`}
          />
          <IconButton label={show ? 'Parolayı gizle' : 'Parolayı göster'} onClick={() => setShow((v) => !v)}>
            {show ? <EyeOffIcon width={15} height={15} /> : <EyeIcon width={15} height={15} />}
          </IconButton>
        </div>
        <Button className="self-start" onClick={() => void generate(options ?? DEFAULT_OPTIONS)}>
          {options ? 'Yeniden üret' : 'Güçlü parola üret'}
        </Button>
      </div>

      {options && (
        <fieldset className="space-y-1.5 rounded-md border border-line p-3">
          <legend className="telemetry px-1 text-ink-faint">ÜRETİCİ</legend>
          <label className="flex min-h-8 items-center gap-3 text-[13px]">
            Uzunluk
            <input
              type="range"
              min={8}
              max={128}
              value={options.length}
              onChange={(e) => void generate({ ...options, length: Number(e.target.value) })}
              className="flex-1 accent-[var(--kz-accent)]"
            />
            <span aria-hidden="true" className="w-8 text-right font-mono text-xs">
              {options.length}
            </span>
          </label>
          {OPTION_LABELS.map(([key, label]) => (
            <label key={key} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={options[key]}
                onChange={(e) => void generate({ ...options, [key]: e.target.checked })}
                className="h-4 w-4 accent-[var(--kz-accent)]"
              />
              {label}
            </label>
          ))}
          <Button
            variant="quiet"
            disabled={!input.password}
            onClick={() =>
              void bridge.passwordsCopyText(input.password).then((s) => say(`Parola kopyalandı. ${s} sn sonra panodan silinir.`), complain)
            }
          >
            Üretileni kopyala
          </Button>
        </fieldset>
      )}

      <Field
        label="Doğrulama anahtarı (isteğe bağlı)"
        hint="İki adımlı doğrulama: base32 anahtarı veya otpauth:// bağlantısı"
        value={input.totp_secret ?? ''}
        onChange={(e) => set({ totp_secret: e.target.value })}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={notesId} className="text-[13px] font-medium">
          Not
        </label>
        <textarea id={notesId} rows={3} value={input.notes} onChange={(e) => set({ notes: e.target.value })} className={`${inputClass} py-2`} />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onDone}>
          İptal
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !input.password}>
          Kaydet
        </Button>
      </div>
    </form>
  );
}

/** Fill the open page, or save what was typed into it. Only on a click. */
function ThisSite({ url, tabId, matches, onSaved }: { url: string; tabId: string; matches: CredentialMeta[]; onSaved: () => void }) {
  const [offer, setOffer] = useState<CaptureOffer | null>(null);
  const pending = useRef(false);
  pending.current = offer !== null;
  // A login read from the page is forgotten with the panel.
  useEffect(
    () => () => {
      if (pending.current) void bridge.passwordsCaptureDiscard();
    },
    [],
  );

  const fill = async (id: string) => {
    try {
      const done = await bridge.passwordsFill(tabId, id);
      useUI.getState().setPanel(null);
      say(done === 'ok' ? 'Giriş formu dolduruldu.' : 'Kullanıcı adı dolduruldu; parola alanı sonraki adımda.');
    } catch (e) {
      complain(e);
    }
  };

  const fillCode = async (id: string) => {
    try {
      await bridge.passwordsFillCode(tabId, id);
      useUI.getState().setPanel(null);
      say('Doğrulama kodu dolduruldu.');
    } catch (e) {
      complain(e);
    }
  };

  const [closing, setClosing] = useState<string | null>(null);
  useEffect(() => {
    void bridge.accountClosingPage(url).then(setClosing, () => setClosing(null));
  }, [url]);
  const history = useUI((s) => s.vault?.data.history);
  const seen = matches.length ? null : pastSignIn(url, history ?? []);

  return (
    <section aria-label="Bu site" className="space-y-2 border-b border-line p-3">
      <h3 className="telemetry text-ink-faint">BU SİTE • {hostOf(webOrigin(url))}</h3>
      {matches.map((m) => (
        <div key={m.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px]">{m.username || m.title}</span>
          <Button variant="primary" aria-label={`Doldur: ${m.username || m.title}`} onClick={() => void fill(m.id)}>
            Doldur
          </Button>
          {m.has_totp && (
            <Button aria-label={`Doğrulama kodunu doldur: ${m.username || m.title}`} onClick={() => void fillCode(m.id)}>
              Kodu doldur
            </Button>
          )}
        </div>
      ))}
      {offer ? (
        <div className="space-y-2 rounded-md border border-line-strong p-2.5">
          <p className="break-all text-[13px]">
            {offer.username || 'Kullanıcı adı yok'} • {hostOf(offer.origin)}
          </p>
          <p className="text-xs text-ink-dim">
            {offer.updates ? 'Bu kullanıcının kayıtlı parolası değiştirilecek.' : 'Sayfaya yazdığınız parola şifreli kasaya eklenecek.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="quiet"
              onClick={() => {
                setOffer(null);
                void bridge.passwordsCaptureDiscard();
              }}
            >
              Vazgeç
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                void bridge.passwordsCaptureSave().then(() => {
                  setOffer(null);
                  say('Giriş kasaya kaydedildi.');
                  onSaved();
                }, complain)
              }
            >
              {offer.updates ? 'Parolayı güncelle' : 'Kasaya kaydet'}
            </Button>
          </div>
        </div>
      ) : (
        <Button className="w-full" onClick={() => void bridge.passwordsCapture(tabId).then(setOffer, complain)}>
          Bu sayfadaki girişi kaydet
        </Button>
      )}
      {seen && (
        <p className="text-xs text-ink-dim">
          Bu sitede {new Date(seen).toLocaleDateString('tr-TR')} tarihinde giriş sayfası açmışsınız; kayıtlı bir parola yok.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="quiet" onClick={() => void useUI.getState().fillPersona()}>
          Sahte kimlikle doldur
        </Button>
        {closing && (
          <Button
            variant="quiet"
            onClick={() => {
              useUI.getState().setPanel(null);
              useUI.getState().newTab({ url: closing });
            }}
          >
            Hesabı kapatma veya iptal sayfasını aç
          </Button>
        )}
      </div>
    </section>
  );
}

function Row({ entry, onEdit, onRemove }: { entry: CredentialMeta; onEdit: () => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const name = entry.title;
  return (
    <li className="rounded-md border border-line bg-obsidian p-2.5">
      <p className="truncate text-[13px] font-medium" title={entry.url}>
        {name}
      </p>
      <p className="telemetry mt-0.5 truncate text-ink-faint">
        {entry.username || '—'}
        {entry.origin ? ` • ${hostOf(entry.origin)}` : ''}
      </p>
      <div className="mt-1.5 flex items-center justify-end gap-0.5">
        <IconButton label={`Kullanıcı adını kopyala: ${name}`} disabled={!entry.username} onClick={() => void copy(entry, 'username')}>
          <UserIcon width={15} height={15} />
        </IconButton>
        <IconButton label={`Parolayı kopyala: ${name}`} onClick={() => void copy(entry, 'password')}>
          <KeyIcon width={15} height={15} />
        </IconButton>
        {entry.has_totp && (
          <IconButton label={`Doğrulama kodunu kopyala: ${name}`} onClick={() => void copy(entry, 'totp')}>
            <ClockIcon width={15} height={15} />
          </IconButton>
        )}
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-line" />
        <IconButton label={`Düzenle: ${name}`} onClick={onEdit}>
          <EditIcon width={15} height={15} />
        </IconButton>
        {confirming ? (
          <Button variant="danger" aria-label={`Silmeyi onayla: ${name}`} onClick={onRemove} onBlur={() => setConfirming(false)} autoFocus>
            Sil
          </Button>
        ) : (
          <IconButton label={`Sil: ${name}`} onClick={() => setConfirming(true)}>
            <TrashIcon width={15} height={15} />
          </IconButton>
        )}
      </div>
    </li>
  );
}

/** Weak and reused passwords, worked out on this device. */
function Health({ version }: { version: number }) {
  const [issues, setIssues] = useState<HealthIssue[] | null>(null);
  useEffect(() => setIssues(null), [version]);
  return (
    <div className="border-t border-line px-3 py-2">
      <Button variant="quiet" onClick={() => void bridge.passwordsHealth().then(setIssues, complain)}>
        Zayıf ve tekrarlanan parolaları denetle
      </Button>
      {issues && (
        <div role="status" className="max-h-40 overflow-y-auto text-xs">
          {issues.length === 0 ? (
            <p className="py-1 text-accent">Zayıf veya tekrarlanan parola yok.</p>
          ) : (
            <ul aria-label="Sorunlu parolalar">
              {issues.map((i) => (
                <li key={i.id} className="flex justify-between gap-2 py-1">
                  <span className="min-w-0 truncate">
                    {i.title} <span className="text-ink-faint">{i.username}</span>
                  </span>
                  <span className="shrink-0 text-warn">
                    {[i.weak && 'zayıf', i.reused_with > 0 && `${i.reused_with} kayıtta daha aynı`].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default function PasswordsDrawer() {
  const tab = useUI(activeTab);
  const url = tab?.url && webOrigin(tab.url) ? tab.url : '';
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<CredentialMeta[] | null>(null);
  const [matches, setMatches] = useState<CredentialMeta[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let current = true;
    void bridge.passwordsList(query).then((found) => current && setEntries(found), complain);
    return () => {
      current = false;
    };
  }, [query, version]);

  useEffect(() => {
    if (url) void bridge.passwordsForUrl(url).then(setMatches, () => setMatches([]));
  }, [url, version]);

  const add = () =>
    setEditing({ id: null, input: { title: '', url: webOrigin(url), username: '', password: '', totp_secret: null, notes: '' } });

  const edit = async (m: CredentialMeta) => {
    try {
      const secrets = await bridge.passwordsReveal(m.id);
      setEditing({ id: m.id, input: { title: m.title, url: m.url, username: m.username, ...secrets } });
    } catch (e) {
      complain(e);
    }
  };

  return (
    <Drawer
      title="Parolalar"
      onClose={() => useUI.getState().setPanel(null)}
      actions={
        !editing && (
          <IconButton label="Yeni kayıt" onClick={add}>
            <PlusIcon width={16} height={16} />
          </IconButton>
        )
      }
    >
      {editing ? (
        <EntryForm
          editing={editing}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : (
        <>
          {url && tab && <ThisSite key={url} url={url} tabId={tab.id} matches={matches} onSaved={reload} />}
          <div className="p-3 pb-0">
            <input
              type="search"
              aria-label="Parolalarda ara"
              placeholder="Ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={inputClass}
              data-autofocus
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {entries && entries.length === 0 && (
              <Empty icon={<KeyIcon width={24} height={24} />} title={query ? 'Eşleşen kayıt yok' : 'Henüz parola yok'}>
                Kayıtlar bu cihazda, şifreli kasanızın içinde durur.
              </Empty>
            )}
            {entries && (
              <ul className="space-y-2" aria-label="Kayıtlı parolalar">
                {entries.map((m) => (
                  <Row
                    key={m.id}
                    entry={m}
                    onEdit={() => void edit(m)}
                    onRemove={() => void bridge.passwordsRemove(m.id).then(reload, complain)}
                  />
                ))}
              </ul>
            )}
          </div>
          <Health version={version} />
          <p className="border-t border-line p-3 text-xs text-ink-dim">
            Parola yalnız siz “Doldur” dediğinizde ve yalnız kendi sitesine yazılır. Kopyalananlar panodan kısa süre sonra silinir.
          </p>
        </>
      )}
    </Drawer>
  );
}
