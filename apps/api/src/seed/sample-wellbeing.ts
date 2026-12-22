import type { AttendanceStatus, CheckInReason, CheckInResult, EventKind, HelpKind, WelfareKind } from '@family/shared';

/** Days before or after the day the sample is added, so that some things are always due. */
type Day = number;
/** Someone with a sample login */
type Helper = 'clerk' | 'member' | 'committee' | 'committee2';

/** No network has these numbers and nobody receives mail at example.com, so a sample message can never reach a real person. */
export const SAMPLE_CONTACTS: { who: string; phone?: string; email?: string }[] = [
  { who: 'pamela', phone: '+999700000001', email: 'pamela@example.com' },
  { who: 'beatrice', phone: '+999700000002', email: 'beatrice@example.com' },
  { who: 'paul', phone: '+999700000003', email: 'paul@example.com' },
  { who: 'rose', phone: '+999700000004' },
  { who: 'ouma', phone: '+999700000005' },
  { who: 'lilian', phone: '+999700000006' },
  { who: 'george', phone: '+999700000007' },
  { who: 'james', email: 'james@example.com' },
  { who: 'carol', email: 'carol@example.com' },
  { who: 'brian', email: 'brian@example.com' },
];

export const SAMPLE_NEEDS: { who: string; kind: WelfareKind; since: Day; note: string }[] = [
  { who: 'kamau', kind: 'DISABILITY', since: -200, note: 'Walks with a frame and cannot use stairs.' },
  { who: 'kevin', kind: 'UNEMPLOYMENT', since: -40, note: 'The garage he worked at has closed.' },
];

export const SAMPLE_CASES: {
  who: string;
  kind: WelfareKind;
  contact: Helper;
  opened: Day;
  summary: string;
  support?: { on: Day; note: string; cents?: number }[];
  followUp?: Day;
  outcome?: string;
}[] = [
  {
    who: 'ouma',
    kind: 'ILLNESS',
    contact: 'committee',
    opened: -30,
    summary: 'Recovering at home after an operation. He needs someone to take him to the clinic every two weeks.',
    support: [
      { on: -28, note: 'Took him to the clinic and collected his medicine.' },
      { on: -14, note: 'Delivered a food basket from the family.', cents: 350_000 },
    ],
    followUp: -1,
  },
  {
    who: 'grace',
    kind: 'ELDERLY_CARE',
    contact: 'member',
    opened: -12,
    summary: 'She now needs help at home in the mornings. The family is looking for a carer nearby.',
    followUp: 5,
  },
  {
    who: 'sarah',
    kind: 'BEREAVEMENT',
    contact: 'committee2',
    opened: -90,
    summary: 'Lost a close friend and could not work for some weeks.',
    support: [{ on: -85, note: 'Three relatives stayed with her for a week.' }],
    outcome: 'She is back at work and says she no longer needs visits.',
  },
];

export const SAMPLE_CHECK_INS: {
  who: string;
  reason: CheckInReason;
  by: Helper;
  everyDays: number;
  next: Day;
  done?: { on: Day; result: CheckInResult; note?: string }[];
}[] = [
  { who: 'rose', reason: 'ELDERLY', by: 'member', everyDays: 14, next: -3, done: [{ on: -17, result: 'WELL', note: 'In good spirits. She asked for a visit from the grandchildren.' }] },
  { who: 'ouma', reason: 'UNWELL', by: 'committee', everyDays: 7, next: 0, done: [{ on: -7, result: 'WELL', note: 'Eating well and walking a little.' }] },
  { who: 'lilian', reason: 'WIDOWED', by: 'committee2', everyDays: 30, next: 12, done: [{ on: -19, result: 'NOT_REACHED' }, { on: -18, result: 'WELL' }] },
];

export const SAMPLE_DIRECTORY: { who: string; helpsWith: HelpKind[]; about?: string; showsContact?: boolean }[] = [
  { who: 'paul', helpsWith: ['MENTORSHIP', 'SCHOOL_GUIDANCE'], about: 'I can talk to anyone thinking of studying medicine or nursing.', showsContact: true },
  { who: 'beatrice', helpsWith: ['SCHOOL_GUIDANCE'], about: 'Help with choosing schools and subjects.', showsContact: true },
  { who: 'carol', helpsWith: ['MENTORSHIP', 'JOBS'], about: 'Happy to read job contracts, and to host one student each August.', showsContact: true },
  { who: 'brian', helpsWith: ['MENTORSHIP', 'JOBS'], about: 'I teach beginners to code on Saturday mornings.' },
  { who: 'daniel', helpsWith: ['JOBS'], about: 'I take on two apprentices a year.' },
];

export const SAMPLE_EVENTS: {
  kind: EventKind;
  title: string;
  on: Day;
  time: string;
  place: string;
  details?: string;
  minutes?: string;
  attendance?: [who: string, status: AttendanceStatus][];
}[] = [
  {
    kind: 'MEETING',
    title: 'Quarterly family meeting',
    on: -21,
    time: '10:00',
    place: 'Family home, Sampleville',
    details: '1. Contributions so far\n2. School fees for next year\n3. The water tank',
    minutes: 'The treasurer read the balances and they were accepted.\n\nAgreed:\n1. Parents send school details to the clerk before the term starts.\n2. George gets two quotations for the water tank.\n3. The next meeting is in Nakuru.',
    attendance: [
      ['ouma', 'PRESENT'], ['jane', 'PRESENT'], ['george', 'PRESENT'], ['pamela', 'PRESENT'], ['james', 'PRESENT'],
      ['beatrice', 'PRESENT'], ['paul', 'PRESENT'], ['ann', 'PRESENT'], ['rose', 'APOLOGY'], ['fatuma', 'APOLOGY'],
    ],
  },
  { kind: 'MEETING', title: 'Welfare and education meeting', on: 2, time: '19:30', place: 'Online', details: 'Bursary applications for next year, and members who need a visit.' },
  { kind: 'CELEBRATION', title: 'End of year gathering', on: 9, time: '11:00', place: 'Family home, Sampleville', details: 'Please bring one dish to share. There is room for tents in the compound.' },
];

export const SAMPLE_ANNOUNCEMENTS: { title: string; body: string; until?: Day }[] = [
  { title: 'Water tank at the family home', body: 'Work starts next month. Please use the lower gate until it is finished.', until: 45 },
  { title: 'Send in school details', body: 'Parents, please tell the clerk which school and class each child will be in next year.' },
];

export const SAMPLE_WELFARE_EXPENSE = {
  who: 'ouma',
  category: 'Medical support',
  payee: 'Sampleville Clinic',
  description: 'Physiotherapy for six weeks after his operation',
  cents: 1_200_000,
};
