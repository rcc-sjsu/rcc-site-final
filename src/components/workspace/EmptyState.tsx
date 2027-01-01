import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Centered placeholder for empty lists, filtered-out results and unavailable views. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  headingLevel = 'h2',
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  headingLevel?: 'h2' | 'h3' | 'p';
}) {
  const Heading = headingLevel;
  return (
    <div className={cn('grid justify-items-center gap-3 px-6 py-12 text-center', className)}>
      <span className="flex size-10 items-center justify-center rounded-[var(--ws-radius)] border border-ws-border bg-ws-subtle text-ws-icon">
        <Icon aria-hidden className="size-[18px]" />
      </span>
      <div className="grid max-w-sm gap-1">
        <Heading className="text-sm font-medium text-ws-text">{title}</Heading>
        {description && <p className="text-[13px] leading-5 text-ws-muted">{description}</p>}
      </div>
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
