import type { SchoolState } from '@family/shared';

/** Invented schooling and bursaries. Years are counted from the current one, so the sample never looks out of date. */

export const SAMPLE_SCHOOLS = [
  { name: 'Sampleville Primary School', place: 'Sampleville', paymentDetails: 'Paybill 000001, account: admission number' },
  { name: 'Mfano Junior School', place: 'Nakuru', paymentDetails: 'Paybill 000002, account: admission number' },
  { name: 'Kielelezo Secondary School', place: 'Migori', paymentDetails: 'Example Bank, account 000-000-003' },
  { name: 'Example Technical College', place: 'Kakamega', paymentDetails: 'Paybill 000004, account: admission number' },
  { name: 'Example University', place: 'Nairobi', paymentDetails: null },
];

export interface SampleRecord {
  who: string;
  /** 0 is this year, -1 last year */
  year: number;
  state?: SchoolState;
  school?: string;
  level?: string;
  className?: string;
  fees?: number;
  balance?: number;
  boarding?: boolean;
  performance?: string;
  support?: { reason: string; cents: number };
  outcome?: string;
}

const [PRIMARY, JUNIOR, SECONDARY, COLLEGE, UNIVERSITY] = SAMPLE_SCHOOLS.map((school) => school.name) as [string, string, string, string, string];
const LEVELS = {
  primary: 'Primary (Grade 1 to 6)',
  junior: 'Junior school (Grade 7 to 9)',
  secondary: 'Secondary, 8-4-4 (Form 1 to 4)',
  college: 'TVET or college',
  university: 'University, first degree',
};

export const SAMPLE_RECORDS: SampleRecord[] = [
  { who: 'trevor', year: -1, school: PRIMARY, level: LEVELS.primary, className: 'Grade 6', fees: 1_800_000, balance: 1_500_000 },
  {
    who: 'trevor', year: 0, school: JUNIOR, level: LEVELS.junior, className: 'Grade 7', fees: 3_000_000, balance: 2_400_000, boarding: true,
    performance: 'Meeting expectations. Strong in science', support: { reason: 'His mother supports three people on a small income', cents: 1_500_000 },
  },
  { who: 'vera', year: -1, school: SECONDARY, level: LEVELS.secondary, className: 'Form 2', fees: 5_300_000, balance: 1_000_000, boarding: true },
  {
    who: 'vera', year: 0, school: SECONDARY, level: LEVELS.secondary, className: 'Form 3', fees: 5_300_000, balance: 3_900_000, boarding: true,
    performance: 'Mean grade B', support: { reason: 'Fees are behind since second term', cents: 2_000_000 },
  },
  { who: 'diana', year: -1, school: SECONDARY, level: LEVELS.secondary, className: 'Form 1', fees: 5_300_000, balance: 0, boarding: true },
  { who: 'diana', year: 0, school: SECONDARY, level: LEVELS.secondary, className: 'Form 2', fees: 5_300_000, balance: 2_000_000, boarding: true, performance: 'Mean grade B plus' },
  { who: 'naomi', year: 0, school: COLLEGE, level: LEVELS.college, className: 'Year 1, Nursing', fees: 6_500_000, balance: 4_000_000 },
  { who: 'collins', year: -1, school: UNIVERSITY, level: LEVELS.university, className: 'Year 3', fees: 7_200_000, balance: 1_200_000 },
  { who: 'collins', year: 0, school: UNIVERSITY, level: LEVELS.university, className: 'Year 4', fees: 7_200_000, balance: 900_000 },
  { who: 'victor', year: -1, school: UNIVERSITY, level: LEVELS.university, className: 'Year 2', fees: 7_200_000, balance: 5_000_000 },
  { who: 'victor', year: 0, state: 'OUT_OF_SCHOOL', level: LEVELS.university, outcome: 'Paused his studies because fees were not paid', support: { reason: 'He needs to clear a balance to go back', cents: 5_000_000 } },
  { who: 'faith', year: -1, state: 'COMPLETED', level: LEVELS.university, outcome: 'Bachelor of Pharmacy' },
];

export interface SampleBursary {
  who: string;
  year: number;
  /** Entered by the clerk, or by the member with a login */
  by: 'clerk' | 'member';
  asks: number;
  reason: string;
  household: string;
  other?: string;
  /** How far it has gone */
  until: 'SUBMITTED' | 'PROPOSED' | 'DEFERRED' | 'REJECTED' | 'APPROVED' | 'CONFIRMED';
  award?: number;
  comment?: string;
  pays?: number[];
  /** Points for need, the one rule that the system cannot work out */
  need?: number;
}

const AT_LILIANS = 'Their father died in 2019. Their mother runs a small vegetable stall and also cares for her own mother.';

export const SAMPLE_BURSARIES: SampleBursary[] = [
  { who: 'trevor', year: -1, by: 'clerk', asks: 1_500_000, reason: 'Fees for the last year of primary school', household: AT_LILIANS, until: 'CONFIRMED', award: 1_200_000, comment: 'Most of the balance, and the school agreed to wait for the rest', pays: [700_000, 500_000], need: 34 },
  { who: 'naomi', year: 0, by: 'member', asks: 2_000_000, reason: 'First year of nursing college. The second instalment is due soon.', household: 'Two salaries, with three children in school at the same time.', other: 'County bursary of KES 5,000', until: 'APPROVED', award: 1_500_000, comment: 'A good course, and the family has paid the larger part', pays: [800_000], need: 18 },
  { who: 'trevor', year: 0, by: 'clerk', asks: 1_800_000, reason: 'He joined junior school this year as a boarder, and most of the fees are unpaid.', household: AT_LILIANS, until: 'PROPOSED', award: 1_500_000, comment: 'Clear need, and he is doing well', need: 35 },
  { who: 'vera', year: 0, by: 'clerk', asks: 2_000_000, reason: 'She was sent home twice this year for fees.', household: AT_LILIANS, until: 'DEFERRED', comment: 'Please attach the fee structure, so that we can see what is due' },
  { who: 'diana', year: 0, by: 'clerk', asks: 1_000_000, reason: 'Her father had no work for four months.', household: 'One income at the moment, with two children in school.', until: 'SUBMITTED' },
  { who: 'collins', year: 0, by: 'clerk', asks: 900_000, reason: 'Balance before graduation', household: 'He has a part-time job near the university.', until: 'REJECTED', comment: 'He has started work, and the fund is needed for younger students this year' },
];
