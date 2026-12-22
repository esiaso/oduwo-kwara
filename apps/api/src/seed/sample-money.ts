import type { AppealKind, ExpenseStatus, PaymentMethod } from '@family/shared';

/** Invented money for 2025 and 2026. Amounts are whole cents, and people are named by their key in the sample family. */

const YEARLY = 200_000;
const EDUCATION = 100_000;

export interface SamplePayment {
  on: string;
  method: PaymentMethod;
  payer?: string;
  /** Someone outside the family */
  payerName?: string;
  lines: { who: string; general?: number; education?: number; appeal?: number }[];
}

const full = (who: string) => ({ who, general: YEARLY, education: EDUCATION });
const paid = (on: string, method: PaymentMethod, ...who: string[]): SamplePayment => ({ on, method, lines: who.map(full) });

export const SAMPLE_PAYMENTS: SamplePayment[] = [
  // 2025
  paid('2025-02-03', 'MPESA', 'james', 'lucy'),
  paid('2025-02-10', 'MPESA', 'beatrice', 'kiprop'),
  paid('2025-02-14', 'BANK', 'paul', 'mercy'),
  paid('2025-02-28', 'MPESA', 'ann'),
  paid('2025-03-05', 'CASH', 'george'),
  paid('2025-03-07', 'MPESA', 'daniel', 'esther'),
  paid('2025-03-12', 'MPESA', 'brian'),
  paid('2025-03-15', 'MPESA', 'pamela', 'wekesa'),
  paid('2025-03-20', 'MPESA', 'fatuma'),
  paid('2025-03-28', 'BANK', 'joy', 'allan'),
  paid('2025-03-30', 'MPESA', 'faith'),
  paid('2025-04-11', 'MPESA', 'carol'),
  paid('2025-05-02', 'MPESA', 'sarah'),
  { on: '2025-05-16', method: 'MPESA', lines: [{ who: 'kevin', general: 100_000 }] },
  paid('2025-06-09', 'CASH', 'lilian'),
  { on: '2025-07-01', method: 'MPESA', payer: 'james', lines: [full('samuel'), full('victor')] },
  paid('2025-08-20', 'MPESA', 'dennis'),
  { on: '2025-10-04', method: 'MPESA', payerName: 'A former employer', lines: [full('ian')] },

  // 2026. A few pay ahead, a few in parts, and a few not at all.
  paid('2026-01-12', 'BANK', 'paul', 'mercy'),
  paid('2026-01-30', 'MPESA', 'beatrice', 'kiprop'),
  paid('2026-02-06', 'MPESA', 'james', 'lucy'),
  paid('2026-02-19', 'MPESA', 'pamela', 'wekesa'),
  { on: '2026-03-02', method: 'MPESA', lines: [{ who: 'carol', general: 2 * YEARLY, education: EDUCATION }] },
  paid('2026-03-14', 'MPESA', 'brian'),
  { on: '2026-03-21', method: 'MPESA', lines: [{ who: 'daniel', general: YEARLY, education: EDUCATION }, { who: 'esther', general: 50_000 }] },
  paid('2026-03-27', 'BANK', 'joy', 'allan'),
  { on: '2026-04-18', method: 'CASH', lines: [{ who: 'george', general: 120_000 }] },
  { on: '2026-05-25', method: 'MPESA', lines: [{ who: 'kevin', general: 100_000, education: EDUCATION }] },
  paid('2026-06-10', 'MPESA', 'ann'),
  { on: '2026-07-08', method: 'MPESA', lines: [{ who: 'fatuma', general: YEARLY }] },

  // Gifts to the appeal
  { on: '2026-08-05', method: 'MPESA', lines: [{ who: 'james', appeal: 1_000_000 }, { who: 'lucy', appeal: 500_000 }] },
  { on: '2026-08-06', method: 'MPESA', lines: [{ who: 'beatrice', appeal: 750_000 }] },
  { on: '2026-08-07', method: 'MPESA', lines: [{ who: 'paul', appeal: 1_500_000 }] },
  { on: '2026-08-11', method: 'MPESA', payerName: 'Church group', lines: [{ who: 'lilian', appeal: 850_000 }] },
];

export const SAMPLE_INCOME = [
  { fund: 'GENERAL', kind: 'OPENING_BALANCE', amountCents: 6_500_000, receivedOn: '2025-01-15', description: 'Balance from the old cash book' },
  { fund: 'EDUCATION', kind: 'OPENING_BALANCE', amountCents: 3_000_000, receivedOn: '2025-01-15', description: 'Balance from the old cash book' },
  { fund: 'GENERAL', kind: 'INTEREST', amountCents: 184_250, receivedOn: '2025-12-31', description: 'Bank interest for 2025' },
] as const;

export const SAMPLE_EXEMPTIONS = [
  { who: 'victor', year: 2026, reason: 'IN_SCHOOL', note: 'At university until 2027' },
  { who: 'lilian', year: 2026, reason: 'HARDSHIP', note: 'Child in hospital' },
] as const;

export const SAMPLE_APPEAL = {
  kind: 'MEDICAL' as AppealKind,
  name: 'Hospital bill for Lilian’s family',
  who: 'lilian',
  description: 'Help with a hospital bill. Please pay the treasurer and mention this appeal.',
  targetCents: 6_000_000,
  openedOn: '2026-08-03',
};

/** Each is taken as far as its status. */
export const SAMPLE_EXPENSES: {
  on: string;
  category: string;
  fund: 'GENERAL' | 'EDUCATION' | 'APPEAL';
  payee: string;
  description: string;
  cents: number;
  status: ExpenseStatus;
}[] = [
  { on: '2025-04-19', category: 'Meetings and events', fund: 'GENERAL', payee: 'Lakeside Tents', description: 'Tents and chairs for the Easter meeting', cents: 1_250_000, status: 'PAID' },
  { on: '2025-04-19', category: 'Meetings and events', fund: 'GENERAL', payee: 'Mama Safi Caterers', description: 'Lunch for 80 people at the Easter meeting', cents: 2_400_000, status: 'PAID' },
  { on: '2025-09-02', category: 'Transport', fund: 'GENERAL', payee: 'Umoja Bus Hire', description: 'Bus to the memorial in Sampleville', cents: 900_000, status: 'PAID' },
  { on: '2026-04-04', category: 'Meetings and events', fund: 'GENERAL', payee: 'Mama Safi Caterers', description: 'Lunch for the Easter meeting', cents: 2_150_000, status: 'PAID' },
  { on: '2026-08-14', category: 'Medical support', fund: 'APPEAL', payee: 'Sampleville Hospital', description: 'First payment on the hospital bill', cents: 3_000_000, status: 'PAID' },
  { on: '2026-11-20', category: 'Transport', fund: 'GENERAL', payee: 'Umoja Bus Hire', description: 'Deposit for the December trip home', cents: 600_000, status: 'APPROVED' },
  { on: '2026-12-01', category: 'Meetings and events', fund: 'GENERAL', payee: 'Lakeside Tents', description: 'Tents for the end of year meeting', cents: 1_100_000, status: 'SUBMITTED' },
  { on: '2026-12-02', category: 'Other', fund: 'GENERAL', payee: 'Jambo Printers', description: 'Family T-shirts', cents: 1_800_000, status: 'REJECTED' },
];

export const SAMPLE_BUDGETS: { year: number; category: string; cents: number }[] = [
  { year: 2025, category: 'Meetings and events', cents: 4_000_000 },
  { year: 2025, category: 'Transport', cents: 1_000_000 },
  { year: 2026, category: 'Meetings and events', cents: 3_000_000 },
  { year: 2026, category: 'Transport', cents: 1_000_000 },
];
