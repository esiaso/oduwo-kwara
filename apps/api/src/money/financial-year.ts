import type { ContributionFrequency } from '@family/shared';
import { addDays, parseDate } from '../common/dates.js';

/** A financial year is named after the calendar year it starts in. `start` is MM-DD. */
export function yearStart(year: number, start: string): Date {
  return parseDate(`${year}-${start}`);
}

export function yearEnd(year: number, start: string): Date {
  return addDays(yearStart(year + 1, start), -1);
}

export function yearOf(date: Date, start: string): number {
  const year = date.getUTCFullYear();
  return date >= yearStart(year, start) ? year : year - 1;
}

/** The first time this day comes round in the year. */
export function dateInYear(year: number, start: string, day: string): Date {
  const date = parseDate(`${year}-${day}`);
  return date >= yearStart(year, start) ? date : parseDate(`${year + 1}-${day}`);
}

/** Moves whole months. The 31st becomes the last day of a shorter month. */
export function addMonths(date: Date, months: number): Date {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return first;
}

const PERIODS: Record<ContributionFrequency, { count: number; months: number }> = {
  MONTHLY: { count: 12, months: 1 },
  QUARTERLY: { count: 4, months: 3 },
  YEARLY: { count: 1, months: 12 },
};

export interface Period {
  no: number;
  startsOn: Date;
  endsOn: Date;
  dueOn: Date;
}

/** Yearly contributions are due on the day in the settings, others at the end of each period. */
export function periodsOf(rule: { startsOn: Date; frequency: ContributionFrequency; dueOn: Date }): Period[] {
  const { count, months } = PERIODS[rule.frequency];
  return Array.from({ length: count }, (_, index) => {
    const endsOn = addDays(addMonths(rule.startsOn, (index + 1) * months), -1);
    return {
      no: index + 1,
      startsOn: addMonths(rule.startsOn, index * months),
      endsOn,
      dueOn: rule.frequency === 'YEARLY' ? rule.dueOn : endsOn,
    };
  });
}
