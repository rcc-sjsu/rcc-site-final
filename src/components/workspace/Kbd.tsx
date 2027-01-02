'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

const noop = () => () => {};

/**
 * Whether this is an Apple keyboard, where Alt is labelled Option (⌥). Server render and hydration assume not, then
 * the client corrects it, so the markup never mismatches.
 */
export function useAppleKeyboard() {
  return useSyncExternalStore(
    noop,
    () => {
      const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
      return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || '');
    },
    () => false
  );
}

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

/** Visible hint for an Alt+Shift+letter chord (see useHotkey): “⌥ ⇧ C” on a Mac, “Alt ⇧ C” elsewhere. Decorative, like Kbd. */
export function ChordHint({
  letter,
  inverse = false,
  className,
}: {
  letter: string;
  inverse?: boolean;
  className?: string;
}) {
  const apple = useAppleKeyboard();
  return (
    <span aria-hidden className={cn('inline-flex items-center gap-0.5', className)}>
      <Kbd inverse={inverse} title={apple ? 'Option' : undefined}>
        {apple ? '⌥' : 'Alt'}
      </Kbd>
      <Kbd inverse={inverse}>⇧</Kbd>
      <Kbd inverse={inverse}>{letter.toUpperCase()}</Kbd>
    </span>
  );
}
