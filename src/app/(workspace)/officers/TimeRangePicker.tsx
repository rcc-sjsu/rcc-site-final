'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Clock3, TextCursorInput, X } from 'lucide-react';
import {
  formatClock,
  formatDuration,
  formatTimeLabel,
  fromMinutes,
  parseTimeInput,
  parseTimeLabel,
  toMinutes,
  type Clock,
} from '@/lib/officers/time-label';
import { cn } from '@/lib/utils';

const STEP = 15;
const fieldClass =
  'h-9 rounded-[var(--ws-radius)] bg-transparent px-2 text-sm text-ws-text outline-none transition-colors duration-100 placeholder:text-ws-muted/70 hover:bg-ws-hover focus:bg-ws-hover focus-visible:ring-2 focus-visible:ring-ws-accent/40 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none';
const iconButtonClass =
  'flex size-8 shrink-0 items-center justify-center rounded-[var(--ws-radius)] text-ws-icon transition-colors duration-100 hover:bg-ws-hover hover:text-ws-text motion-reduce:transition-none [&_svg]:size-3.5';

type Option = { clock: Clock; label: string; detail?: string };

/** Every 15 minutes of the day, or (for an end time) the next 12 hours after the start, each with its length. */
function optionsFor(after: Clock | null): Option[] {
  if (!after) {
    return Array.from({ length: 1440 / STEP }, (_, index) => {
      const clock = fromMinutes(index * STEP);
      return { clock, label: formatClock(clock) };
    });
  }
  const from = toMinutes(after);
  const options: Option[] = [];
  for (let minutes = from + STEP; minutes <= Math.min(from + 12 * 60, 1439); minutes += STEP) {
    const clock = fromMinutes(minutes);
    options.push({ clock, label: formatClock(clock), detail: formatDuration(minutes - from) });
  }
  return options;
}

/**
 * The event time as a start and optional end, picked from a 15-minute list or typed ("5", "5:30p", "17:30").
 * Writes the same label the public site reads ("5:00–6:00 PM"). A label that isn't a time ("TBA", "All day")
 * opens as plain text, and "Type instead" switches to text on purpose.
 */
export default function TimeRangePicker({
  id,
  value,
  onChange,
  invalid = false,
}: {
  /** given to the start field, so the property's label points at it */
  id: string;
  value: string;
  onChange: (label: string) => void;
  invalid?: boolean;
}) {
  const parsed = parseTimeLabel(value);
  const [custom, setCustom] = useState(() => Boolean(value.trim()) && !parsed);
  const start = parsed?.start ?? null;
  const end = parsed?.end ?? null;

  if (custom) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <input
          id={id}
          value={value}
          maxLength={100}
          onChange={(event) => onChange(event.target.value)}
          placeholder="e.g. All day, or TBA"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={cn(fieldClass, 'min-w-0 flex-1', invalid && 'ring-1 ring-ws-danger')}
        />
        <button
          type="button"
          className={iconButtonClass}
          title="Pick a time instead"
          aria-label="Pick a time instead"
          onClick={() => {
            // keep text that reads as a time; anything else can't be shown in the picker
            if (!parseTimeLabel(value)) onChange('');
            setCustom(false);
          }}
        >
          <Clock3 aria-hidden />
        </button>
      </div>
    );
  }

  function changeStart(next: Clock | null) {
    if (!next) return onChange('');
    // moving the start keeps the event's length, like a calendar app
    let nextEnd = end;
    if (end && start) {
      const shifted = toMinutes(next) + (toMinutes(end) - toMinutes(start));
      nextEnd = shifted < 1440 ? fromMinutes(shifted) : null;
    } else if (end && toMinutes(end) <= toMinutes(next)) {
      nextEnd = null;
    }
    onChange(formatTimeLabel(next, nextEnd));
  }

  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 flex-wrap items-center gap-x-1 rounded-[var(--ws-radius)]',
        invalid && 'ring-1 ring-ws-danger'
      )}
    >
      <TimeField
        id={id}
        label="Start time"
        placeholder="Start"
        value={start}
        defaultScrollTo="17:00"
        invalid={invalid}
        onCommit={changeStart}
      />
      <span aria-hidden className="text-ws-muted">
        –
      </span>
      <TimeField
        label="End time"
        placeholder={start ? 'End (optional)' : 'End'}
        value={end}
        after={start}
        onCommit={(next) =>
          // an end with no start yet: assume an hour-long event
          onChange(
            start || !next
              ? formatTimeLabel(start, next)
              : formatTimeLabel(fromMinutes(Math.max(0, toMinutes(next) - 60)), next)
          )
        }
      />
      <span className="px-1 text-xs text-ws-muted">Pacific</span>
      <span className="ml-auto flex items-center">
        {value && (
          <button
            type="button"
            className={iconButtonClass}
            title="Clear time"
            aria-label="Clear time"
            onClick={() => onChange('')}
          >
            <X aria-hidden />
          </button>
        )}
        <button
          type="button"
          className={iconButtonClass}
          title="Type the time as text"
          aria-label="Type the time as text"
          onClick={() => setCustom(true)}
        >
          <TextCursorInput aria-hidden />
        </button>
      </span>
    </div>
  );
}

/**
 * One time box: type a time or pick it from the list under it (ARIA combobox). Enter, Tab or leaving the field
 * keeps what was typed if it reads as a time, otherwise goes back to the previous value.
 */
function TimeField({
  id,
  label,
  placeholder,
  value,
  after = null,
  defaultScrollTo,
  disabled = false,
  invalid = false,
  onCommit,
}: {
  id?: string;
  label: string;
  placeholder: string;
  value: Clock | null;
  /** an end time: only later times are offered, with the length of the event */
  after?: Clock | null;
  /** where the list opens when there's no value yet */
  defaultScrollTo?: Clock;
  disabled?: boolean;
  invalid?: boolean;
  onCommit: (clock: Clock | null) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  /** text being typed; null shows the committed value */
  const [draft, setDraft] = useState<string | null>(null);
  /** the option keyboard or pointer is on */
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  /** the list just opened: center the current time once, then only nudge it into view */
  const centerRef = useRef(false);
  const options = optionsFor(after);

  const typed = draft !== null ? parseTimeInput(draft, after) : null;
  /** the option to highlight for the current value or what's typed: the first one at or after it */
  const nearest = (clock: Clock | null) => {
    if (!clock) return -1;
    const index = options.findIndex((option) => toMinutes(option.clock) >= toMinutes(clock));
    return index === -1 ? options.length - 1 : index;
  };
  const highlighted = active >= 0 ? active : draft !== null ? nearest(typed) : nearest(value);

  // keep the highlighted (or a sensible starting) time in view as the list opens and as you type or arrow
  useEffect(() => {
    if (!open) return;
    const index = highlighted >= 0 ? highlighted : nearest(defaultScrollTo ?? null);
    const node = listRef.current?.children[index] as HTMLElement | undefined;
    node?.scrollIntoView({ block: centerRef.current ? 'center' : 'nearest' });
    centerRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, highlighted]);

  function openList() {
    if (open) return;
    centerRef.current = true;
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setDraft(null);
    setActive(-1);
  }

  function commit(clock: Clock | null) {
    close();
    if (clock !== value) onCommit(clock);
  }

  /** Enter / Tab / blur: a chosen option wins, then typed text; empty text clears */
  function commitCurrent() {
    if (active >= 0 && open) return commit(options[active].clock);
    if (draft === null) return close();
    if (!draft.trim()) return commit(null);
    commit(typed ?? value);
  }

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid && id ? `${id}-error` : undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={draft ?? (value ? formatClock(value) : '')}
        onFocus={openList}
        onClick={openList}
        onBlur={commitCurrent}
        onChange={(event) => {
          setDraft(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const from = highlighted >= 0 ? highlighted : nearest(defaultScrollTo ?? null) - step;
            setActive(Math.min(options.length - 1, Math.max(0, from + step)));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            commitCurrent();
          } else if (event.key === 'Escape' && open) {
            // close just the list, not the dialog around it
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        className={cn(fieldClass, 'w-[7.5rem]')}
      />
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          // a scrolling list is a Tab stop in Chrome; Tab should go on to the next field instead
          tabIndex={-1}
          className="absolute top-full left-0 z-30 mt-1 max-h-64 w-52 overflow-y-auto rounded-[var(--ws-radius)] border border-ws-border bg-ws-surface p-1 shadow-ws-overlay"
        >
          {options.map((option, index) => (
            <li
              key={option.clock}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.clock === value}
              // keep focus in the input, so the click commits instead of blurring first
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => commit(option.clock)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 rounded-[calc(var(--ws-radius)-2px)] px-2 py-1.5 text-[13px] text-ws-text',
                index === highlighted && 'bg-ws-hover',
                option.clock === value && 'font-medium text-ws-accent'
              )}
            >
              <span className="tabular-nums">{option.label}</span>
              {option.detail && <span className="text-xs text-ws-muted">{option.detail}</span>}
            </li>
          ))}
          {options.length === 0 && <li className="px-2 py-1.5 text-[13px] text-ws-muted">No later times today</li>}
        </ul>
      )}
    </div>
  );
}
