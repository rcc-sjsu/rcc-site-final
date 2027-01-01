import { cn } from '@/lib/utils';

/**
 * Top of a workspace view: title (20px), optional count, one-line description and the view's actions.
 * Keep to one primary action; secondary actions belong in a menu or as quiet buttons.
 */
export function PageHeader({
  title,
  count,
  countLabel,
  description,
  actions,
  className,
}: {
  title: string;
  count?: number;
  /** spoken alongside the count, e.g. "events" */
  countLabel?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3', className)}>
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex items-center gap-2">
          {/* tabIndex lets the dashboard move focus here after a view change */}
          <h1
            tabIndex={-1}
            className="truncate text-xl leading-7 font-semibold tracking-tight text-ws-text outline-none"
          >
            {title}
          </h1>
          {count !== undefined && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-ws-hover px-1.5 text-xs font-medium tabular-nums text-ws-muted">
              {count}
              {countLabel && <span className="sr-only">&nbsp;{countLabel}</span>}
            </span>
          )}
        </div>
        {description && <p className="mt-1 text-[13px] leading-5 text-ws-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
