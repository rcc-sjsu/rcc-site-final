/**
 * Event times are stored as a short Pacific-time label ("5:00–6:00 PM", "11:00 AM–1:00 PM", "5:00 PM"). The
 * dashboard's time picker writes them; the public site reads them back for "Add to calendar" links. Older labels
 * were typed by hand ("11:00AM - 12:00 PM"), so parsing is forgiving about spacing, dashes and case.
 */

/** 24-hour "HH:MM". */
export type Clock = string;

const pad = (value: number) => String(value).padStart(2, '0');

export const toMinutes = (clock: Clock) => {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};

export const fromMinutes = (total: number): Clock => {
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
};

const meridiemOf = (clock: Clock) => (toMinutes(clock) < 720 ? 'AM' : 'PM');

/** "17:30" → "5:30" (without AM/PM). */
const twelveHour = (clock: Clock) => {
  const total = toMinutes(clock);
  const hours = Math.floor(total / 60) % 12 || 12;
  return `${hours}:${pad(total % 60)}`;
};

/** "17:30" → "5:30 PM". */
export const formatClock = (clock: Clock) => `${twelveHour(clock)} ${meridiemOf(clock)}`;

/** The stored label for a start time and optional end time; AM/PM is written once when both share it. */
export function formatTimeLabel(start: Clock | null, end?: Clock | null): string {
  if (!start) return '';
  if (!end) return formatClock(start);
  return meridiemOf(start) === meridiemOf(end)
    ? `${twelveHour(start)}–${twelveHour(end)} ${meridiemOf(end)}`
    : `${formatClock(start)}–${formatClock(end)}`;
}

/** Human length of a span, for the end-time list: "30 min", "1 hr", "1.5 hrs". */
export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 100) / 100;
  return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
}

const to24 = (hours: number, meridiem: 'AM' | 'PM') => (hours % 12) + (meridiem === 'PM' ? 12 : 0);

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?`;
const RANGE = new RegExp(String.raw`^\s*${TIME}\s*(?:[–—-]|to)\s*${TIME}\s*$`, 'i');
const SINGLE = new RegExp(String.raw`^\s*${TIME}\s*$`, 'i');

const meridiemFrom = (text?: string): 'AM' | 'PM' | undefined =>
  text ? (text.toLowerCase().startsWith('p') ? 'PM' : 'AM') : undefined;

function validParts(hours: number, minutes: number, meridiem?: string) {
  if (minutes > 59) return false;
  return meridiem ? hours >= 1 && hours <= 12 : hours <= 23;
}

/**
 * A stored label back into 24-hour clock times, or null when it isn't a time ("TBA", "All day", free text).
 * A range needs AM/PM on at least its end; a start without one shares the end's, unless that would put it after
 * the end ("11:00–1:00 PM" starts in the morning).
 */
export function parseTimeLabel(label: string | undefined | null): { start: Clock; end: Clock | null } | null {
  if (!label) return null;
  const range = label.match(RANGE);
  if (range) {
    const [, sh, sm = '00', smer, eh, em = '00', emer] = range;
    const endMeridiem = meridiemFrom(emer);
    if (!endMeridiem || !validParts(+sh, +sm, smer ?? endMeridiem) || !validParts(+eh, +em, emer)) return null;
    const end = to24(+eh, endMeridiem) * 60 + +em;
    let start = to24(+sh, meridiemFrom(smer) ?? endMeridiem) * 60 + +sm;
    if (!smer && start > end) start = to24(+sh, 'AM') * 60 + +sm;
    return { start: fromMinutes(start), end: fromMinutes(end) };
  }
  const single = label.match(SINGLE);
  if (single) {
    const [, h, m = '00', mer] = single;
    const meridiem = meridiemFrom(mer);
    if (!meridiem || !validParts(+h, +m, mer)) return null;
    return { start: fromMinutes(to24(+h, meridiem) * 60 + +m), end: null };
  }
  return null;
}

/**
 * What someone typed into a time field ("5", "5:30p", "530pm", "17:30", "noon") as a clock time. Without AM/PM,
 * a time is read as the next one after `after` (for an end time), or else as a daytime event hour: 7–11 in the
 * morning, 12–6 in the afternoon.
 */
export function parseTimeInput(text: string, after?: Clock | null): Clock | null {
  const input = text.trim().toLowerCase();
  if (!input) return null;
  if (input === 'noon') return '12:00';
  if (input === 'midnight') return '00:00';
  const match = input.match(/^(\d{1,2})(?::?(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const meridiem = meridiemFrom(match[3]);
  if (!validParts(hours, minutes, meridiem)) return null;
  if (meridiem) return fromMinutes(to24(hours, meridiem) * 60 + minutes);
  if (hours === 0 || hours > 12) return fromMinutes(hours * 60 + minutes);

  const am = to24(hours, 'AM') * 60 + minutes;
  const pm = to24(hours, 'PM') * 60 + minutes;
  if (after) {
    const floor = toMinutes(after);
    if (am > floor) return fromMinutes(am);
    if (pm > floor) return fromMinutes(pm);
  }
  return fromMinutes(hours >= 7 && hours <= 11 ? am : pm);
}
