import { AlertCircle, CheckCircle2, Info, Lock, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type AlertTone = 'success' | 'error' | 'warning' | 'info' | 'locked';

const toneStyles: Record<AlertTone, { box: string; icon: string; Icon: typeof Info }> = {
  success: { box: 'border-ws-success-border bg-ws-success-subtle', icon: 'text-ws-success', Icon: CheckCircle2 },
  error: { box: 'border-ws-danger-border bg-ws-danger-subtle', icon: 'text-ws-danger', Icon: AlertCircle },
  warning: { box: 'border-ws-warning-border bg-ws-warning-subtle', icon: 'text-ws-warning', Icon: TriangleAlert },
  info: { box: 'border-ws-border bg-ws-subtle', icon: 'text-ws-accent', Icon: Info },
  locked: { box: 'border-ws-border bg-ws-subtle', icon: 'text-ws-muted', Icon: Lock },
};

/**
 * Feedback banner for success / error / warning / permission messages. Errors are announced assertively
 * (role="alert"), everything else politely (role="status"). Pass `live={false}` for static notices that
 * shouldn't be announced when the page loads, and `flush` when it sits edge-to-edge inside a panel.
 */
export function InlineAlert({
  tone = 'info',
  title,
  children,
  action,
  onDismiss,
  flush = false,
  live = true,
  size = 'default',
  className,
  id,
}: {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
  flush?: boolean;
  live?: boolean;
  size?: 'default' | 'sm';
  className?: string;
  id?: string;
}) {
  const { box, icon, Icon } = toneStyles[tone];
  const role = !live ? undefined : tone === 'error' ? 'alert' : 'status';
  return (
    <div
      id={id}
      role={role}
      className={cn(
        'flex items-start gap-2.5 border text-ws-text',
        size === 'sm' ? 'px-3 py-2 text-xs leading-4' : 'px-3 py-2.5 text-[13px] leading-5',
        flush ? 'border-x-0 border-t-0' : 'rounded-[var(--ws-radius)]',
        box,
        className
      )}
    >
      <Icon aria-hidden className={cn('shrink-0', size === 'sm' ? 'mt-px size-3.5' : 'mt-0.5 size-4', icon)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5 text-ws-muted')}>{children}</div>}
        {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <Button
          type="button"
          variant="ws-ghost"
          size="ws-icon-sm"
          aria-label="Dismiss message"
          onClick={onDismiss}
          className="-my-1 -mr-1.5 max-sm:-my-2.5"
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}
