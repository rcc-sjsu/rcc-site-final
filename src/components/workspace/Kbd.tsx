import { cn } from '@/lib/utils';

/** Keyboard key hint. Decorative by default: pair it with visible text or an aria-keyshortcuts attribute. */
export function Kbd({
  children,
  inverse = false,
  className,
  ...props
}: React.ComponentProps<'kbd'> & { inverse?: boolean }) {
  return (
    <kbd aria-hidden className={cn('ws-kbd', inverse && 'ws-kbd-inverse', className)} {...props}>
      {children}
    </kbd>
  );
}

/** Visible hint for an Alt+Shift+letter chord (see useHotkey), e.g. “Alt ⇧ C”. Decorative, like Kbd. */
export function ChordHint({
  letter,
  inverse = false,
  className,
}: {
  letter: string;
  inverse?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn('inline-flex items-center gap-0.5', className)}>
      <Kbd inverse={inverse}>Alt</Kbd>
      <Kbd inverse={inverse}>⇧</Kbd>
      <Kbd inverse={inverse}>{letter.toUpperCase()}</Kbd>
    </span>
  );
}
