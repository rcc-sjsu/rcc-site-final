'use client';

import { useEffect, useRef } from 'react';

/**
 * True when a page-level shortcut should be left alone: the key is repeating or composing, or a dialog, menu or
 * listbox is open (its own keyboard handling wins).
 */
export function shouldIgnoreHotkey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return true;
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'));
}

/**
 * Page-level shortcut on an Alt+Shift+letter chord (WCAG 2.1.4: no single-character shortcuts). Matches on
 * `event.code`, because Alt/Option changes `event.key` on macOS. Because it needs modifiers, it also works while
 * typing in a field without inserting text.
 */
export function useHotkey(letter: string, handler: (event: KeyboardEvent) => void, enabled = true) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const code = `Key${letter.toUpperCase()}`;
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== code || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
      if (shouldIgnoreHotkey(event)) return;
      event.preventDefault();
      handlerRef.current(event);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [letter, enabled]);
}

/** aria-keyshortcuts value for a `useHotkey` letter. */
export const hotkeyAria = (letter: string) => `Alt+Shift+${letter.toUpperCase()}`;
