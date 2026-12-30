import { tx } from '../lib/lang';
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { usePaneSuspend } from '../lib/panes';
import { useLeaving } from '../lib/leaving';
import { useUI } from '../store';
import { DrawerEdge } from './DrawerEdge';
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
      className={`kz-control kz-spot inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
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
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ? `${label} (${hint})` : label}
      aria-pressed={pressed}
      className={`kz-icon-key inline-flex h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md transition-colors duration-150 disabled:cursor-default disabled:opacity-35 ${
        pressed ? 'bg-accent/15 text-accent' : 'text-ink-dim enabled:hover:bg-wash/[0.08] enabled:hover:text-ink'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export const inputClass =
  'kz-field min-h-9 w-full rounded-lg border border-line bg-obsidian px-3 text-[13px] text-ink placeholder:text-ink-faint focus:border-accent';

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
    <div className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2.5">
      <div className="min-w-0">
        <div id={`${id}-l`} className="text-[13px] font-medium">
          {label}
        </div>
        {description && <div className="mt-0.5 text-xs leading-[1.45] text-ink-dim">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`kz-switch relative h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
          checked ? 'bg-accent' : 'bg-wash/20'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-[3px] top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/35%)] transition-transform duration-200 ease-[var(--kz-spring)] ${
            checked ? 'translate-x-4' : ''
          }`}
        />
      </button>
    </div>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded-[5px] bg-wash/[0.07] px-1.5 py-px font-sans text-[10.5px] font-medium text-ink-dim">{children}</kbd>
);

/** `Kasa şifreli • 12 istek engellendi` */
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
      <span className={active ? undefined : 'text-warn'}>{active ? tx('Kasa şifreli') : tx('Kasa kilitli')}</span>{' '}
      <span aria-hidden="true">•</span> <span>{tx('{0} istek engellendi', blocked)}</span>
    </p>
  );
}

/** `action`: one thing to do about it, such as taking it back. */
export function Toast({ message, action, floating = false, onClose }: { message: string | null; action?: { label: string; run: () => void } | null; floating?: boolean; onClose: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      // Over a page it sits in the band of the status bar: native webviews cover everything above that.
      className={`kz-toast kz-fade fixed left-1/2 z-[70] flex max-w-[80vw] -translate-x-1/2 items-center gap-2 border-line-strong bg-raised font-medium text-xs ${
        floating ? 'bottom-5 h-10 rounded-xl border pl-4 pr-2 shadow-lg' : 'bottom-0 h-[26px] rounded-t-lg border-x border-t pl-3 pr-1'
      }`}
    >
      <span className="truncate" title={message}>
        {message}
      </span>
      {action && (
        <button
          type="button"
          onClick={() => {
            onClose();
            action.run();
          }}
          className="h-6 shrink-0 cursor-pointer rounded px-1.5 font-semibold text-accent-ink hover:bg-wash/[0.08]"
        >
          {action.label}
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label={tx('Bildirimi kapat')}
        className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded text-ink-dim hover:bg-wash/[0.08] hover:text-ink"
      >
        <CloseIcon width={14} height={14} />
      </button>
    </div>
  );
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [href], [tabindex]:not([tabindex="-1"])';

/** Dialogs over the window, the latest last: only that one has the keys. */
const stack: object[] = [];

/** Escape closes, Tab stays inside, focus returns to whatever opened it. */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, onClose: () => void, trap = true) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const box = ref.current;
    const opener = document.activeElement;
    const me = {};
    if (trap) stack.push(me);
    if (box && !box.contains(document.activeElement)) {
      (box.querySelector<HTMLElement>('[data-autofocus]') ?? box.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (trap && stack.at(-1) !== me) return;
      if (e.key === 'Escape') {
        // The dialog above this one has just closed with the same press.
        if (trap && e.defaultPrevented) return;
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
      if (trap) stack.splice(stack.indexOf(me), 1);
      // Only give focus back if nothing else has claimed it meanwhile.
      const held = !document.activeElement || document.activeElement === document.body || box?.contains(document.activeElement);
      if (held && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [ref, trap]);
}

/** Locked, or hidden by the panic screen: then what was open vanishes without a trace. */
const open = () => {
  const { phase, ghost } = useUI.getState();
  return phase === 'unlocked' && !ghost;
};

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
  useLeaving(box, 'dialog', open);
  // Native pages paint above all HTML: they step aside while the dialog is open.
  usePaneSuspend(true, 'modal');
  // Over the whole window, also when opened from inside a side panel.
  return createPortal(
    <div
      className="kz-fade fixed inset-0 z-[55] flex items-center justify-center bg-[var(--kz-shade)] p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`glass kz-dialog kz-pop max-h-full w-full overflow-y-auto rounded-xl p-5 ${className}`}
      >
        <div className="flex items-center gap-2">
          {icon && <span className="text-accent">{icon}</span>}
          <h2 id={id} className="min-w-0 flex-1 text-lg font-semibold tracking-tight">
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
  useLeaving(box, 'drawer', open);
  return (
      <aside
        ref={box}
        role="dialog"
        aria-labelledby={id}
        className="kz-drawer kz-slide fixed bottom-[var(--kz-status,26px)] right-0 top-[var(--kz-top,81px)] z-40 flex w-[var(--kz-drawer)] flex-col border-l border-line"
      >
        <header className="flex min-h-12 items-center gap-2.5 border-b border-line pl-4 pr-2">
          {icon && <span className="text-ink-dim">{icon}</span>}
          <h2 id={id} className="kz-section-title flex-1">
            {title}
          </h2>
          {actions}
          <IconButton label={tx('Paneli kapat')} onClick={onClose}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </header>
        {children}
        {/* Last: opening a panel puts the keyboard on what it holds, not on its edge. */}
        <DrawerEdge />
      </aside>
  );
}

export const Empty = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => (
  <div className="kz-empty flex flex-col items-center gap-2 px-6 py-12 text-center">
    <span className="mb-1 text-ink-dim">{icon}</span>
    <p className="kz-section-title">{title}</p>
    {children && <p className="max-w-sm text-[13px] leading-5 text-ink-dim">{children}</p>}
  </div>
);
