import type { DatePrecision } from '@family/shared';

/** Calendar dates are held as midnight UTC, matching the database's DATE columns. */
export function parseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseDate(value);
  return !Number.isNaN(date.getTime()) && formatDate(date) === value;
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatOptional(date: Date | null | undefined): string | null {
  return date ? formatDate(date) : null;
}

/** Today's date in Kenya. */
export function today(): Date {
  return parseDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date()));
}

export function addYears(date: Date, years: number): Date {
  const next = new Date(date);
  next.setUTCFullYear(next.getUTCFullYear() + years);
  return next;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export interface BirthInfo {
  birthDate: Date | null;
  birthPrecision: DatePrecision;
}

/** When only the year is known, 1 July stands in for the birthday. */
export function assumedBirthDate(person: BirthInfo): Date | null {
  if (!person.birthDate) return null;
  if (person.birthPrecision !== 'YEAR') return person.birthDate;
  return new Date(Date.UTC(person.birthDate.getUTCFullYear(), 6, 1));
}

/** The earliest and latest day the person can have been born. */
export function birthRange(person: BirthInfo): { earliest: Date; latest: Date } | null {
  if (!person.birthDate) return null;
  const year = person.birthDate.getUTCFullYear();
  switch (person.birthPrecision) {
    case 'EXACT':
      return { earliest: person.birthDate, latest: person.birthDate };
    case 'YEAR':
      return { earliest: new Date(Date.UTC(year, 0, 1)), latest: new Date(Date.UTC(year, 11, 31)) };
    case 'ESTIMATED':
      return { earliest: addYears(person.birthDate, -2), latest: addYears(person.birthDate, 2) };
  }
}

export function yearsBetween(from: Date, to: Date): number {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  const beforeBirthday =
    to.getUTCMonth() < from.getUTCMonth() ||
    (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() < from.getUTCDate());
  if (beforeBirthday) years -= 1;
  return years;
}

/** Age today, or age at death. */
export function ageOf(person: BirthInfo & { isDeceased: boolean; deathDate: Date | null }): number | null {
  const born = assumedBirthDate(person);
  if (!born) return null;
  if (person.isDeceased && !person.deathDate) return null;
  return Math.max(0, yearsBetween(born, person.deathDate ?? today()));
}
