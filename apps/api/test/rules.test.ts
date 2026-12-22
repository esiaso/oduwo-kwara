import type { DatePrecision } from '@family/shared';
import { describe, expect, it } from 'vitest';
import { parseDate, yearsBetween } from '../src/common/dates.js';
import { nameOverlap } from '../src/family/names.js';
import { checkParentAges } from '../src/family/rules.js';
import { normalisePhone } from '../src/common/contacts.js';
import { toCsv } from '../src/imports/spreadsheet.js';

const limits = { minimumParentAge: 15, maximumMotherAge: 50, maximumFatherAge: 75 };
const person = (born: string, birthPrecision: DatePrecision = 'EXACT', extra = {}) => ({
  fullName: 'Someone',
  gender: 'FEMALE' as const,
  birthDate: parseDate(born),
  birthPrecision,
  deathDate: null,
  ...extra,
});

describe('ages of parents and children', () => {
  const check = (parent: ReturnType<typeof person>, child: ReturnType<typeof person>, kind: 'BIOLOGICAL' | 'STEP' = 'BIOLOGICAL') =>
    checkParentAges(parent, child, kind, limits);

  it('refuses a child older than, or the same age as, a parent', () => {
    expect(check(person('1980-01-01'), person('1979-12-31')).block).toContain('cannot be older');
    expect(check(person('1980-01-01'), person('1980-01-01')).block).not.toBeNull();
  });
  it('accepts an ordinary age gap without comment', () => {
    expect(check(person('1980-01-01'), person('2005-01-01'))).toEqual({ block: null, flags: [] });
  });
  it.each([['1992-01-01'], ['2031-06-01']])('flags an unusual gap (%s)', (born) => {
    expect(check(person('1980-01-01'), person(born)).flags[0]!.kind).toBe('AGE_GAP');
  });
  it('flags, rather than refuses, when a year alone leaves doubt', () => {
    const result = check(person('1980-01-01', 'YEAR'), person('1980-06-01'));
    expect(result.block).toBeNull();
    expect(result.flags[0]!.kind).toBe('UNCLEAR_AGE');
  });
  it('allows a step-parent younger than the step-child, with a flag', () => {
    const result = check(person('1990-01-01'), person('1985-01-01'), 'STEP');
    expect(result.block).toBeNull();
    expect(result.flags).toHaveLength(1);
  });
  it('flags a birth after the mother died, but allows for a father', () => {
    const child = person('2001-05-01');
    const died = { deathDate: parseDate('2001-01-01') };
    expect(check(person('1975-01-01', 'EXACT', died), child).flags).toHaveLength(1);
    expect(check(person('1975-01-01', 'EXACT', { ...died, gender: 'MALE' }), child).flags).toHaveLength(0);
  });
});

describe('small helpers', () => {
  it('counts whole years', () => {
    expect(yearsBetween(parseDate('2008-12-23'), parseDate('2026-12-22'))).toBe(17);
    expect(yearsBetween(parseDate('2008-12-22'), parseDate('2026-12-22'))).toBe(18);
  });
  it('compares names in any order and forgives one letter', () => {
    expect(nameOverlap('Otieno Brian', 'Brian Otieno Okoth').share).toBe(1);
    expect(nameOverlap('Mary Achieng', 'Mary Achieeng').share).toBe(1);
    expect(nameOverlap('Mary Achieng', 'John Otieno').matched).toBe(0);
  });
  it('reads Kenyan phone numbers however they are typed', () => {
    for (const typed of ['0712 345 678', '712345678', '254712345678', '+254 712-345-678']) {
      expect(normalisePhone(typed)).toBe('+254712345678');
    }
    expect(normalisePhone('12345')).toBeNull();
  });
  it('stops text in a report from running as a spreadsheet formula', () => {
    expect(toCsv([['=1+1', 'a,b']])).toContain(`'=1+1,"a,b"`);
  });
});
