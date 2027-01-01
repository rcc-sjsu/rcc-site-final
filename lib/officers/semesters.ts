import { pacificToday } from './dates';

type Semester = `${number}-${'spring' | 'fall'}`;

const DEFAULT_LIMIT = 4;

function clampLimit(limit: number) {
  return Number.isInteger(limit) ? Math.max(1, Math.min(12, limit)) : DEFAULT_LIMIT;
}

export function semesterLimit() {
  const raw = process.env.RCC_AMBASSADOR_SEMESTER_LIMIT?.trim();
  return raw && /^[+-]?\d+$/.test(raw) ? Math.max(1, Math.min(12, Number(raw))) : DEFAULT_LIMIT;
}

export function isSemester(value: unknown): value is Semester {
  return typeof value === 'string' && /^[0-9]{4}-(spring|fall)$/.test(value);
}

function semesterIndex(semester: string) {
  return Number(semester.slice(0, 4)) * 2 + Number(semester.endsWith('-fall'));
}

/** A chronological comparator for valid semester IDs. */
export function compareSemesters(left: string, right: string) {
  return semesterIndex(left) - semesterIndex(right);
}

export function semesterLabel(semester: string) {
  if (!isSemester(semester)) return semester;
  const [year, season] = semester.split('-');
  return `${season === 'fall' ? 'Fall' : 'Spring'} ${year}`;
}

function currentIndex(now: Date) {
  const [year, month] = pacificToday(now).split('-').map(Number);
  return year * 2 + Number(month >= 8);
}

function fromIndex(index: number) {
  const year = String(Math.floor(index / 2)).padStart(4, '0');
  return `${year}-${index % 2 ? 'fall' : 'spring'}`;
}

export function visibleSemesters(now = new Date(), limit = semesterLimit()): string[] {
  const current = currentIndex(now);
  return Array.from({ length: clampLimit(limit) }, (_, offset) => fromIndex(current - offset));
}

export function editableSemesters(now = new Date(), limit = semesterLimit()): string[] {
  return [fromIndex(currentIndex(now) + 1), ...visibleSemesters(now, limit)];
}
