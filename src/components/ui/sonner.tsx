'use client';

import type { CSSProperties } from 'react';
import { CircleAlert, CircleCheck, Info, Loader2, TriangleAlert } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

export { toast } from 'sonner';

/**
 * shadcn's toast (Sonner). Sonner renders in place, not in a portal, so each
 * layout mounts its own Toaster and it picks up that layout's tokens:
 * `workspace` inside [data-workspace], `site` on the public pages. Only one
 * layout is mounted at a time, so `toast()` always has exactly one target.
 */
const palettes = {
  workspace: {
    '--normal-bg': 'var(--ws-surface)',
    '--normal-text': 'var(--ws-text)',
    '--normal-border': 'var(--ws-border)',
    '--success-bg': 'var(--ws-success-subtle)',
    '--success-text': 'var(--ws-success)',
    '--success-border': 'var(--ws-success-border)',
    '--error-bg': 'var(--ws-danger-subtle)',
    '--error-text': 'var(--ws-danger)',
    '--error-border': 'var(--ws-danger-border)',
    '--warning-bg': 'var(--ws-warning-subtle)',
    '--warning-text': 'var(--ws-warning)',
    '--warning-border': 'var(--ws-warning-border)',
    '--border-radius': 'var(--ws-radius-lg)',
  },
  site: {
    '--normal-bg': 'var(--popover)',
    '--normal-text': 'var(--popover-foreground)',
    '--normal-border': 'var(--border)',
    '--border-radius': 'var(--radius)',
  },
} as const;

export function Toaster({ variant = 'site', ...props }: ToasterProps & { variant?: keyof typeof palettes }) {
  return (
    <Sonner
      className="toaster group"
      position="bottom-right"
      richColors={variant === 'workspace'}
      closeButton
      icons={{
        success: <CircleCheck className="size-4" />,
        info: <Info className="size-4" />,
        warning: <TriangleAlert className="size-4" />,
        error: <CircleAlert className="size-4" />,
        loading: <Loader2 className="size-4 animate-spin" />,
      }}
      style={palettes[variant] as CSSProperties}
      toastOptions={{
        classNames: {
          toast: variant === 'workspace' ? 'font-sans text-[13px] leading-5 shadow-ws-overlay' : 'font-sans',
        },
      }}
      {...props}
    />
  );
}
