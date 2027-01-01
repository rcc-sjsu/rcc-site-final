import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FieldControlProps = {
  id: string;
  'aria-invalid': boolean | undefined;
  'aria-describedby': string | undefined;
};

/**
 * Label + control + help text + inline error, wired together with aria-describedby / aria-invalid.
 * The control is rendered through a function so it receives the right ids.
 */
export function FormField({
  id,
  label,
  optional = false,
  hint,
  error,
  className,
  labelAside,
  children,
}: {
  id: string;
  label: React.ReactNode;
  optional?: boolean;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  labelAside?: React.ReactNode;
  children: (props: FieldControlProps) => React.ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] leading-5 font-medium text-ws-text">
          {label}
          {optional && <span className="ml-1 font-normal text-ws-muted">(optional)</span>}
        </label>
        {labelAside}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error && <FieldError id={errorId!}>{error}</FieldError>}
      {hint && (
        <p id={hintId} className="text-xs leading-4 text-ws-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-xs leading-4 font-medium text-ws-danger">
      <AlertCircle aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Shared input styling for workspace forms (44px tall on phones, 36px from sm). */
export const wsInputClass =
  'h-11 rounded-[var(--ws-radius)] border-ws-input-border bg-ws-surface px-3 text-base text-ws-text shadow-none placeholder:text-ws-muted/80 focus-visible:border-ws-focus focus-visible:ring-0 aria-invalid:border-ws-danger aria-invalid:ring-0 disabled:bg-ws-subtle sm:h-9 sm:text-sm';

export const wsTextareaClass =
  'min-h-28 rounded-[var(--ws-radius)] border-ws-input-border bg-ws-surface px-3 py-2 text-base text-ws-text shadow-none placeholder:text-ws-muted/80 focus-visible:border-ws-focus focus-visible:ring-0 aria-invalid:border-ws-danger aria-invalid:ring-0 sm:text-sm';
