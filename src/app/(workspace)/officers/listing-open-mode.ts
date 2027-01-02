'use client';

import { useSyncExternalStore } from 'react';

/** How a listing opens from the list: in a dialog over it, or as its own page. Remembered per browser. */
export type ListingOpenMode = 'dialog' | 'page';

const KEY = 'rcc:listing-open-mode';
const EVENT = 'rcc:listing-open-mode';

function read(): ListingOpenMode {
  try {
    return localStorage.getItem(KEY) === 'page' ? 'page' : 'dialog';
  } catch {
    return 'dialog';
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function setListingOpenMode(mode: ListingOpenMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/** The remembered mode; the server render (and hydration) assume the dialog. */
export function useListingOpenMode() {
  return useSyncExternalStore(subscribe, read, () => 'dialog' as const);
}
