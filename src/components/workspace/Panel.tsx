import { cn } from '@/lib/utils';

/** Bordered surface for lists and settings groups. */
export function Panel({ className, ...props }: React.ComponentProps<'section'>) {
  return <section className={cn('ws-panel', className)} {...props} />;
}

/** Quiet header strip at the top of a panel (title + optional description and actions). */
export function PanelHeader({
  title,
  description,
  actions,
  className,
  children,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
  id?: string;
}) {
  return (
    <div className={cn('border-b border-ws-border bg-ws-subtle px-4 py-3 sm:px-5', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 id={id} className="text-sm font-semibold text-ws-text">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-xs leading-4 text-ws-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

/** Label/description on the left, control on the right; stacks on narrow screens. */
export function SettingsRow({
  label,
  description,
  status,
  children,
  className,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  status?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5',
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-ws-text">{label}</h3>
          {status}
        </div>
        {description && <p className="mt-0.5 text-xs leading-5 text-ws-muted">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
