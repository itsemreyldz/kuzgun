import { useId, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { nodeId } from '../lib/telemetry';

/** Liquid Obsidian glass surface. */
export function GlassPanel({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`glass rounded-2xl ${className}`} {...rest} />;
}

type BtnVariant = 'primary' | 'ghost' | 'danger' | 'quiet';

const VARIANTS: Record<BtnVariant, string> = {
  primary: 'bg-accent text-black font-semibold hover:brightness-110 active:brightness-95',
  ghost: 'border border-line bg-white/5 text-ink hover:bg-white/10 active:bg-white/15',
  danger: 'bg-ghost text-black font-semibold hover:brightness-110 active:brightness-95',
  quiet: 'text-ink-dim hover:text-ink hover:bg-white/10',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
}

/** 44px minimum touch target, visible disabled state, no hover-only affordances. Primary buttons carry the Shimmer spark. */
export function Button({ variant = 'ghost', className = '', type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`relative isolate inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl px-4 text-sm transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {variant === 'primary' && !rest.disabled && (
        <span aria-hidden="true" className="kz-sheen pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
      )}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  pressed,
  tone = 'default',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  pressed?: boolean;
  /** `ghost`: Laser Crimson icon (private / burn actions). Replaces the dim default instead of fighting it in CSS order. */
  tone?: 'default' | 'ghost';
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
        pressed
          ? 'bg-accent/15 text-accent'
          : tone === 'ghost'
            ? 'text-ghost drop-shadow-[0_0_6px_var(--kz-ghost)] hover:bg-ghost/15'
            : 'text-ink-dim hover:bg-white/10 hover:text-ink'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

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
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="min-h-11 rounded-xl border border-line bg-black/50 px-3 text-base text-ink placeholder:text-ink-dim/70 focus:border-accent"
        {...rest}
      />
      {error ? (
        <p id={`${id}-err`} role="alert" className="text-sm text-ghost">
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
    <div className="flex min-h-11 items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <div id={`${id}-l`} className="text-sm font-medium">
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
        className={`relative h-7 w-12 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-150 disabled:opacity-40 ${
          checked ? 'bg-accent' : 'bg-white/10'
        }`}
      >
        <span
          className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all duration-150 ${
            checked ? 'left-[22px] bg-black' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}

/** `NODE #00418 • XCHACHA20 ACTIVE • 12 BLOCKED` */
export function Telemetry({
  seed,
  blocked,
  active,
  className = '',
}: {
  seed: string;
  blocked: number;
  active: boolean;
  className?: string;
}) {
  return (
    <p className={`telemetry text-ink-dim ${className}`} aria-label="Sistem telemetrisi">
      NODE #{nodeId(seed)} <span aria-hidden="true">•</span> XCHACHA20{' '}
      <span className={active ? 'text-accent' : 'text-ghost'}>{active ? 'ACTIVE' : 'LOCKED'}</span>{' '}
      <span aria-hidden="true">•</span> {blocked} BLOCKED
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
      className="glass fixed bottom-0 left-1/2 z-[60] flex h-9 max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-xl px-4 text-sm"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Bildirimi kapat"
        className="min-h-9 min-w-9 cursor-pointer text-ink-dim hover:text-ink"
      >
        ×
      </button>
    </div>
  );
}
