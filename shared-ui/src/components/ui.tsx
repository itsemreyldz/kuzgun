import { tx } from '../lib/lang';
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { usePaneSuspend } from '../lib/panes';
import { CloseIcon } from './icons';

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'quiet';

const VARIANTS: Record<BtnVariant, string> = {
  primary: 'bg-accent text-on-accent font-semibold hover:brightness-110 active:brightness-95',
  secondary: 'border border-line bg-wash/[0.04] text-ink hover:bg-wash/[0.09] hover:border-line-strong',
  danger: 'bg-ghost text-white font-semibold hover:brightness-110 active:brightness-95',
  quiet: 'text-ink-dim hover:text-ink hover:bg-wash/[0.07]',
};

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  return (
    <button
      type={type}
      className={`kz-spot inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-md px-3.5 text-[13px] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}

export function IconButton({
  label,
  pressed,
  hint,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  pressed?: boolean;
  /** Extra tooltip text, e.g. the shortcut. */
  hint?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ? `${label} (${hint})` : label}
      aria-pressed={pressed}
      className={`kz-spot inline-flex h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md transition-colors duration-150 disabled:cursor-default disabled:opacity-35 ${
        pressed ? 'bg-accent/15 text-accent' : 'text-ink-dim enabled:hover:bg-wash/[0.08] enabled:hover:text-ink'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export const inputClass =
  'min-h-9 w-full rounded-md border border-line bg-obsidian px-3 text-[13px] text-ink placeholder:text-ink-faint focus:border-accent';

/** Labelled input; the label is always visible (never placeholder-only). */
export function Field({
  label,
  hint,
  error,
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        {label}
      </label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={inputClass} {...rest} />
      {error ? (
        <p id={`${id}-err`} role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-dim">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <div id={`${id}-l`} className="text-[13px] font-medium">
          {label}
        </div>
        {description && <div className="text-xs text-ink-dim">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
          checked ? 'bg-accent' : 'bg-wash/15'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform duration-150 ${
            checked ? 'translate-x-4 bg-on-accent' : 'bg-white'
          }`}
        />
      </button>
    </div>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-line bg-wash/[0.04] px-1 font-mono text-[10px] text-ink-dim">{children}</kbd>
);

/** `KASA ŞİFRELİ • 12 İSTEK ENGELLENDİ` */
export function Telemetry({
  blocked,
  active,
  className = '',
}: {
  blocked: number;
  active: boolean;
  className?: string;
}) {
  return (
    <p className={`telemetry whitespace-nowrap text-ink-faint ${className}`} aria-label={tx('Durum özeti')}>
      <span className={active ? 'text-accent' : 'text-warn'}>{active ? tx('KASA ŞİFRELİ') : tx('KASA KİLİTLİ')}</span>{' '}
      <span aria-hidden="true">•</span> <span className="text-ink-dim">{tx('{0} İSTEK ENGELLENDİ', blocked)}</span>
    </p>
  );
}

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      // Sits in the status-bar band: native page webviews cover everything above it.
      className="kz-fade fixed bottom-0 left-1/2 z-[70] flex h-[26px] max-w-[80vw] -translate-x-1/2 items-center gap-2 border-x border-t border-line-strong bg-raised pl-3 pr-1 text-xs"
    >
      <span className="truncate" title={message}>
        {message}
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label={tx('Bildirimi kapat')}
        className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded text-ink-dim hover:text-ink"
      >
        <CloseIcon width={12} height={12} />
      </button>
    </div>
  );
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [href], [tabindex]:not([tabindex="-1"])';

/** Escape closes, Tab stays inside, focus returns to whatever opened it. */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, onClose: () => void, trap = true) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const box = ref.current;
    const opener = document.activeElement;
    if (box && !box.contains(document.activeElement)) {
      (box.querySelector<HTMLElement>('[data-autofocus]') ?? box.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // A side panel leaves Escape to whatever is on top of it.
        if (!trap && (e.defaultPrevented || document.querySelector('[aria-modal="true"]'))) return;
        e.preventDefault();
        close.current();
        return;
      }
      if (!trap || e.key !== 'Tab' || !box) return;
      const els = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = els[0];
      const last = els[els.length - 1];
      const inside = box.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Only give focus back if nothing else has claimed it meanwhile.
      const held = !document.activeElement || document.activeElement === document.body || box?.contains(document.activeElement);
      if (held && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [ref, trap]);
}

/** Centred modal dialog over a dimmed backdrop. */
export function Modal({
  title,
  description,
  onClose,
  children,
  className = 'max-w-lg',
  icon,
  actions,
  footer,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** With an icon the dialog is a result panel: icon, title, actions and a close button on top. */
  icon?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box, onClose);
  // Native pages paint above all HTML: they step aside while the dialog is open.
  usePaneSuspend(true, 'modal');
  // Over the whole window, also when opened from inside a side panel.
  return createPortal(
    <div
      className="kz-fade fixed inset-0 z-[55] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`glass kz-pop max-h-full w-full overflow-y-auto rounded-lg p-5 shadow-2xl ${className}`}
      >
        <div className="flex items-center gap-2">
          {icon && <span className="text-accent">{icon}</span>}
          <h2 id={id} className="min-w-0 flex-1 text-base font-semibold">
            {title}
          </h2>
          {actions}
          {icon && (
            <IconButton label={tx('Kapat')} onClick={onClose} data-autofocus>
              <CloseIcon width={16} height={16} />
            </IconButton>
          )}
        </div>
        {description && <div className="mt-1 text-[13px] text-ink-dim">{description}</div>}
        {children}
        {footer && <div className="-mx-5 mt-4 -mb-5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Side panel between the command bar and the status bar. It is not a dialog over
 * the page: the page area shrinks beside it and stays usable.
 */
export function Drawer({
  title,
  onClose,
  children,
  actions,
  icon,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  useDialogFocus(box, onClose, false);
  return (
      <aside
        ref={box}
        role="dialog"
        aria-labelledby={id}
        className="glass kz-slide fixed bottom-[var(--kz-status,26px)] right-0 top-[var(--kz-top,81px)] z-40 flex w-[var(--kz-drawer)] flex-col border-y-0 border-r-0"
      >
        <header className="flex min-h-11 items-center gap-2 border-b border-line pl-4 pr-2">
          {icon && <span className="text-accent">{icon}</span>}
          <h2 id={id} className="flex-1 text-[13px] font-semibold">
            {title}
          </h2>
          {actions}
          <IconButton label={tx('Paneli kapat')} onClick={onClose}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </header>
        {children}
      </aside>
  );
}

export const Empty = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center gap-1.5 px-6 py-10 text-center">
    <span className="text-ink-faint">{icon}</span>
    <p className="text-[13px] font-medium">{title}</p>
    {children && <p className="text-xs text-ink-dim">{children}</p>}
  </div>
);
