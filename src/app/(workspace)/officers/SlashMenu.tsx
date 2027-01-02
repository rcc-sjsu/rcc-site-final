'use client';

import { useEffect, useRef } from 'react';
import type { DefaultReactSuggestionItem, SuggestionMenuProps } from '@blocknote/react';
import { cn } from '@/lib/utils';

/** A slash-menu entry: `badge` holds the Markdown you can type instead, like “##”. */
export type SlashItem = DefaultReactSuggestionItem & { badge: string };

/**
 * Compact “/” menu for the description editor: icon, name and Markdown shortcut on one line, grouped under small
 * headings. BlockNote's controller handles positioning and the arrow, Enter and Escape keys.
 */
export default function SlashMenu({ items, selectedIndex, onItemClick }: SuggestionMenuProps<SlashItem>) {
  return (
    <div
      id="bn-suggestion-menu"
      role="listbox"
      aria-label="Insert a block"
      // a scrolling box is a Tab stop in Chrome; focus stays in the editor
      tabIndex={-1}
      className="max-h-80 w-64 overflow-y-auto rounded-[var(--ws-radius-lg)] border border-ws-border bg-ws-surface p-1 text-left shadow-ws-overlay"
    >
      {items.length === 0 && <p className="px-2 py-1.5 text-[13px] leading-5 text-ws-muted">No matching blocks</p>}
      {items.map((item, index) => (
        <div key={item.title}>
          {item.group && item.group !== items[index - 1]?.group && (
            <p className="px-2 pt-2 pb-1 text-[11px] leading-4 font-medium tracking-wide text-ws-muted uppercase">
              {item.group}
            </p>
          )}
          <SlashMenuItem
            item={item}
            index={index}
            selected={index === selectedIndex}
            onClick={() => onItemClick?.(item)}
          />
        </div>
      ))}
    </div>
  );
}

function SlashMenuItem({
  item,
  index,
  selected,
  onClick,
}: {
  item: SlashItem;
  index: number;
  selected: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // keep the item the arrow keys land on in view
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div
      ref={ref}
      id={`bn-suggestion-menu-item-${index}`}
      role="option"
      aria-selected={selected}
      // keep focus (and the typed query) in the editor
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        'flex h-8 cursor-pointer items-center gap-2.5 rounded-[var(--ws-radius-sm)] px-2 text-[13px] text-ws-text',
        selected ? 'bg-ws-selected' : 'hover:bg-ws-hover'
      )}
    >
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center text-ws-icon [&_svg]:size-4">
        {item.icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      <kbd
        aria-hidden
        className="shrink-0 rounded-[4px] border border-ws-border px-1.5 font-mono text-[11px] leading-[18px] text-ws-muted"
      >
        {item.badge}
      </kbd>
    </div>
  );
}
