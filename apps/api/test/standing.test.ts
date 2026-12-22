import { describe, expect, it } from 'vitest';
import { parseDate as d } from '../src/common/dates.js';
import { type MemberHistory, notChargedReason, overdue, settle, stateFor } from '../src/contributions/standing.js';
import { addMonths, dateInYear, periodsOf, yearEnd, yearOf } from '../src/money/financial-year.js';

const rule = (frequency: 'MONTHLY' | 'QUARTERLY' | 'YEARLY' = 'YEARLY') => ({
  startsOn: d('2026-01-01'),
  dueOn: d('2026-03-31'),
  minimumAge: 18,
  exemptFromAge: 70,
  frequency,
});
const member = (born: string | null, ...events: [MemberHistory['events'][number]['toStatus'], string][]): MemberHistory => ({
  birthDate: born ? d(born) : null,
  birthPrecision: 'EXACT',
  deathDate: null,
  events: events.map(([toStatus, on]) => ({ toStatus, effectiveOn: d(on) })),
});

describe('financial years', () => {
  it('are named after the year they start in', () => {
    expect(yearOf(d('2026-06-30'), '07-01')).toBe(2025);
    expect(yearOf(d('2026-07-01'), '07-01')).toBe(2026);
    expect(yearEnd(2026, '07-01')).toEqual(d('2027-06-30'));
    expect(dateInYear(2026, '07-01', '03-31')).toEqual(d('2027-03-31'));
  });

  it('split into months and quarters with no gaps', () => {
    expect(addMonths(d('2026-01-31'), 1)).toEqual(d('2026-02-28'));
    expect(periodsOf(rule('MONTHLY'))).toHaveLength(12);
    expect(periodsOf(rule('QUARTERLY')).map((period) => period.endsOn)).toEqual(
      ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'].map(d),
    );
  });
});

describe('who is charged', () => {
  const [year] = periodsOf(rule());
  const reason = (history: MemberHistory, today = '2026-12-01') => notChargedReason(history, rule(), year!, d(today));

  it('checks age on the first day of the year', () => {
    expect(reason(member('2008-01-01', ['ACTIVE', '2025-01-01']))).toBeNull();
    expect(reason(member('2008-01-02', ['ACTIVE', '2025-01-01']))).toBe('Under 18 when the year began');
    expect(reason(member('1956-01-01', ['ACTIVE', '2025-01-01']))).toBe('Aged 70 or over');
    expect(reason(member('1956-01-02', ['ACTIVE', '2025-01-01']))).toBeNull();
    expect(reason(member(null, ['ACTIVE', '2025-01-01']))).toBeNull();
  });

  it('charges someone who joins during the year, once they have joined', () => {
    const joiner = member('1990-01-01', ['ACTIVE', '2026-08-01']);
    expect(reason(joiner)).toBeNull();
    expect(reason(joiner, '2026-07-31')).toBe('Not a member then');
  });

  it('does not charge someone suspended or ended when the year began', () => {
    expect(reason(member('1990-01-01', ['ACTIVE', '2025-01-01'], ['SUSPENDED', '2025-06-01']))).toBe('Suspended');
    expect(reason(member('1990-01-01', ['ACTIVE', '2025-01-01'], ['ENDED', '2025-06-01']))).toBe('Not a member then');
    expect(reason(member('1990-01-01', ['ACTIVE', '2025-01-01'], ['SUSPENDED', '2026-06-01']))).toBeNull();
  });
});

describe('settling', () => {
  const charge = (year: number, amountCents: number, exempt: string | null = null) => ({
    year, period: 1, dueOn: d(`${year}-03-31`), amountCents, exempt,
  });

  it('pays the oldest first and keeps the rest as credit', () => {
    const part = settle([charge(2026, 1000), charge(2025, 1000)], 1500);
    expect(part.charges.map((entry) => [entry.year, entry.paidCents])).toEqual([[2025, 1000], [2026, 500]]);
    expect(part.owedCents).toBe(500);
    expect(stateFor(part, 2025).state).toBe('PAID');
    expect(stateFor(part, 2026).state).toBe('PART');
    expect(settle([charge(2026, 1000)], 1700).creditCents).toBe(700);
  });

  it('leaves out exempt charges', () => {
    const settled = settle([charge(2025, 1000, 'Hardship'), charge(2026, 1000)], 0);
    expect(settled.owedCents).toBe(1000);
    expect(stateFor(settled, 2025)).toMatchObject({ state: 'EXEMPT', reason: 'Hardship' });
  });

  it('counts a charge as overdue from the day after it was due', () => {
    const settled = settle([charge(2026, 1000)], 300);
    expect(overdue(settled, d('2026-03-31'))).toBe(0);
    expect(overdue(settled, d('2026-04-01'))).toBe(700);
  });
});
