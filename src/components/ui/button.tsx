import { Button as ButtonPrimitive } from '@base-ui/react/button';
import Link from 'next/link';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent text-sm font-medium whitespace-nowrap transition-all duration-200 ease-hover outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:scale-[0.985] [&>svg:last-child:not(:first-child)]:transition-transform [&>svg:last-child:not(:first-child)]:duration-300 [&>svg:last-child:not(:first-child)]:ease-cta hover:[&>svg:last-child:not(:first-child)]:translate-x-0.5 motion-reduce:transition-none motion-reduce:active:not-aria-[haspopup]:scale-100 motion-reduce:[&>svg:last-child:not(:first-child)]:transition-none motion-reduce:hover:[&>svg:last-child:not(:first-child)]:translate-x-0 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-hover-accent',
        'default-outline': 'bg-primary text-primary-foreground border-brand-dark-violet hover:bg-hover-accent',
        secondary:
          'bg-background text-primary border-primary hover:bg-hover-accent hover:text-primary-foreground hover:border-hover-accent aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        // the same as secondary but preserves border upon hover (secondary - hover:border-hover-accent)
        'secondary-outline':
          'bg-background text-primary border-primary hover:bg-hover-accent hover:text-primary-foreground aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        // delete?
        outline:
          'border-border bg-background hover:border-primary/30 hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50',
        ghost:
          'hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground dark:hover:bg-accent/50',
        destructive:
          'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40',
        link: 'text-primary underline-offset-4 hover:underline',
        inverse:
          'border-white bg-transparent text-white hover:bg-white focus-visible:border-white focus-visible:ring-white/50 aria-expanded:border-white aria-expanded:bg-white',
        social:
          'bg-brand-lavender text-primary rounded-lg border-2 border-primary hover:bg-hover-accent hover:text-primary-foreground focus-visible:bg-hover-accent focus-visible:text-primary-foreground',
        // (using a gradient for the solid-color non-hovered version too since that way with `transition-colors` it will
        //  visually fade between the two backgrounds, as there's no clean way otherwise to transition bg images)
        // (`bg-origin-border` needed to prevent an ugly 1px line on the right edge of the button caused by the
        //  background not quite being centered)
        // officer workspace (product UI): quiet surfaces, one accent, no magenta hover
        'ws-primary':
          'bg-ws-accent text-white shadow-ws-raised hover:bg-ws-accent-hover aria-expanded:bg-ws-accent-hover',
        'ws-secondary':
          'border-ws-border-strong bg-ws-surface text-ws-text shadow-ws-raised hover:bg-ws-subtle aria-expanded:bg-ws-subtle',
        'ws-ghost':
          'text-ws-muted hover:bg-ws-hover hover:text-ws-text aria-expanded:bg-ws-hover aria-expanded:text-ws-text',
        'ws-danger': 'bg-ws-danger text-white shadow-ws-raised hover:bg-[#912018]',
        'ws-danger-ghost': 'text-ws-danger hover:bg-ws-danger-subtle',
        cta: 'text-[color:var(--white)] font-bold rounded-4xl bg-origin-border transition-colors duration-400 bg-linear-to-r from-brand-pink via-brand-pink to-brand-pink hover:from-[var(--blurple)] hover:via-brand-pink hover:to-[var(--yellow)]',
      },
      size: {
        default:
          'h-auto gap-1.5 px-6 md:px-10 py-2 md:py-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2', // See More ___ sizing
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3", // unchanged
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5", // unchanged
        lg: 'h-auto gap-2 md:gap-4 px-6 py-3 md:py-4', // social media button sizing
        xlg: 'h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2', // hero CTA sizing
        icon: 'size-8',
        'icon-xs':
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg',
        'icon-lg': 'size-9',
        'TODO-RENAME-ME-cta': 'text-lg px-6 py-1',
        // workspace sizes: 44px touch targets below sm; from sm up one standard height (36px) and one compact (32px)
        ws: "h-11 gap-1.5 rounded-md px-3 text-sm sm:h-9 sm:text-[13px] [&_svg:not([class*='size-'])]:size-4",
        'ws-sm': "h-11 gap-1 rounded-md px-2.5 text-sm sm:h-8 sm:text-xs [&_svg:not([class*='size-'])]:size-3.5",
        'ws-icon': "size-11 rounded-md sm:size-9 [&_svg:not([class*='size-'])]:size-4",
        'ws-icon-sm': "size-11 rounded-md sm:size-8 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

function LinkButton({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: React.ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
  return <Link data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, LinkButton, buttonVariants };
