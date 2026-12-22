'use client';

import { type ComponentProps, type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/lib/text';

export function PageTitle({ title, children, note }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold">{title}</h1>
        {note && <p className="mt-1 max-w-prose text-soft">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card p-4 sm:p-5">
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const tones = {
  plain: 'bg-[#e9edea] text-ink',
  good: 'bg-brand-tint text-brand-dark',
  warn: 'bg-warn-tint text-warn',
  bad: 'bg-bad-tint text-bad',
};

export function Badge({ tone = 'plain', children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return (
    <span className={`inline-block rounded-md px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Notice({ tone = 'warn', children }: { tone?: 'good' | 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`rounded-lg px-4 py-3 ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function ErrorNotice({ error }: { error: string | Error | null }) {
  const box = useRef<HTMLDivElement>(null);
  const message = error instanceof Error ? error.message : error;
  useEffect(() => {
    if (message) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [message]);
  if (!message) return null;
  return (
    <div ref={box}>
      <Notice tone="bad">{message}</Notice>
    </div>
  );
}

/** Previous and next, shown only when a list has more than one page. */
export function Pager({ of, onChange }: { of: { total: number; page: number; pageSize: number }; onChange: (page: string) => void }) {
  const pages = Math.ceil(of.total / of.pageSize);
  if (pages <= 1) return null;
  return (
    <div className="no-print mt-3 flex items-center justify-between gap-3">
      <button type="button" className="btn btn-plain" disabled={of.page <= 1} onClick={() => onChange(String(of.page - 1))}>
        {t('Previous')}
      </button>
      <span className="text-soft">{t('Page {page} of {pages}', { page: of.page, pages })}</span>
      <button type="button" className="btn btn-plain" disabled={of.page >= pages} onClick={() => onChange(String(of.page + 1))}>
        {t('Next')}
      </button>
    </div>
  );
}

export function Loading() {
  return (
    <p role="status" className="py-10 text-center text-soft">
      {t('Loading…')}
    </p>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  optional?: boolean;
  children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode;
}

export function Field({ label, hint, optional, children }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label} {optional && <span className="font-normal text-soft">{t('(optional)')}</span>}
      </label>
      {children({ id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

type TextProps = Omit<ComponentProps<'input'>, 'onChange' | 'value'> & {
  label: string;
  hint?: ReactNode;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
};

export function TextField({ label, hint, optional, onChange, ...input }: TextProps) {
  return (
    <Field label={label} hint={hint} optional={optional}>
      {(props) => (
        <input className="input" required={!optional} {...input} {...props} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

type AreaProps = Omit<ComponentProps<'textarea'>, 'onChange' | 'value'> & Pick<TextProps, 'label' | 'hint' | 'optional' | 'value' | 'onChange'>;

export function TextAreaField({ label, hint, optional, onChange, ...area }: AreaProps) {
  return (
    <Field label={label} hint={hint} optional={optional}>
      {(props) => (
        <textarea className="input" rows={3} required={!optional} {...area} {...props} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

/** One photo or PDF. */
export function DocumentField({ label, hint, optional, onChange }: Pick<TextProps, 'label' | 'hint' | 'optional'> & { onChange: (file: File | null) => void }) {
  return (
    <Field label={label} hint={hint ?? t('A photo or PDF')} optional={optional}>
      {(props) => (
        <input
          type="file"
          accept="image/*,application/pdf"
          className="input"
          required={!optional}
          onChange={(e) => onChange(e.target.files?.[0] ?? null)}
          {...props}
        />
      )}
    </Field>
  );
}

interface SelectProps<T extends string> {
  label: string;
  hint?: ReactNode;
  optional?: boolean;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, hint, optional, value, options, onChange }: SelectProps<T>) {
  return (
    <Field label={label} hint={hint} optional={optional}>
      {(props) => (
        <select className="input" value={value} onChange={(e) => onChange(e.target.value as T)} {...props}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Switches between two or three views of the same page. */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="no-print flex gap-1 rounded-xl border border-line bg-card p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className="min-h-11 flex-1 rounded-lg px-3 font-semibold hover:bg-brand-tint aria-pressed:bg-brand aria-pressed:text-white"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Large tappable choices, for when there are only a few. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | '';
  options: readonly { value: T; label: string; help?: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-12 min-w-28 flex-1 items-center gap-3 rounded-lg border border-[#9aa89f] bg-white px-3 py-2 has-checked:border-brand has-checked:bg-brand-tint"
          >
            <input
              type="radio"
              name={name}
              required
              className="size-5 accent-brand"
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>
              {option.label}
              {option.help && <span className="block text-sm text-soft">{option.help}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CheckField({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`flex min-h-12 items-start gap-3 py-2 ${disabled ? 'opacity-55' : ''}`}>
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-brand"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="font-semibold">{label}</span>
        {help && <span className="block text-sm text-soft">{help}</span>}
      </span>
    </label>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl bg-card p-5 text-ink"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <button type="button" onClick={onClose} className="-m-2 p-2 text-soft" aria-label={t('Close')}>
          <svg viewBox="0 0 20 20" className="size-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l12 12M16 4L4 16" />
          </svg>
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

/** A form with its error and buttons at the end, for use inside a dialog or card. */
export function ActionForm({
  onSubmit,
  busy,
  error,
  submit,
  danger,
  onCancel,
  children,
}: {
  onSubmit: () => void;
  busy: boolean;
  error: string | null;
  submit: string;
  danger?: boolean;
  onCancel?: () => void;
  children: ReactNode;
}) {
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        // A dialog opened from inside a form must not submit that form too.
        e.stopPropagation();
        onSubmit();
      }}
    >
      {children}
      <ErrorNotice error={error} />
      <div className="flex flex-wrap gap-2">
        <button className={`btn ${danger ? 'btn-bad' : 'btn-main'}`} disabled={busy}>
          {busy ? t('Please wait…') : submit}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-plain" onClick={onCancel}>
            {t('Cancel')}
          </button>
        )}
      </div>
    </form>
  );
}

/** Label and value pairs. Empty values are left out. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2">
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '' && value !== false)
        .map(([label, value], index) => (
          <div key={index} className="contents">
            <dt className="text-soft">{label}</dt>
            <dd className="min-w-0 font-medium">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
