import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors [&>svg]:pointer-events-none [&>svg:not([class*='size-'])]:size-3",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary: 'bg-secondary text-secondary-foreground',
        accent: 'bg-accent text-accent-foreground',
        highlight: 'bg-highlight text-highlight-foreground',
        outline: 'border-border bg-background text-foreground',
        // compact workspace status chips
        'ws-neutral': 'h-5 rounded-[5px] border-ws-border bg-ws-subtle px-1.5 py-0 font-medium text-ws-muted',
        'ws-accent': 'h-5 rounded-[5px] border-transparent bg-ws-accent-subtle px-1.5 py-0 font-medium text-ws-accent',
        'ws-success':
          'h-5 rounded-[5px] border-ws-success-border bg-ws-success-subtle px-1.5 py-0 font-medium text-ws-success',
        'ws-warning':
          'h-5 rounded-[5px] border-ws-warning-border bg-ws-warning-subtle px-1.5 py-0 font-medium text-ws-warning',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

function Badge({ className, variant, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
