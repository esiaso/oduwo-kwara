import type {
  AppealKind,
  BursaryStatus,
  CheckInReason,
  CheckInResult,
  ConsentMethod,
  ContributionFrequency,
  ContributionState,
  DatePrecision,
  Decision,
  EventKind,
  ExemptionReason,
  ExpenseStatus,
  FlagKind,
  HelpKind,
  IncomeKind,
  MarriageStatus,
  MarriageType,
  MembershipStatus,
  MessageChannel,
  MessageKind,
  MessageStatus,
  ParentKind,
  PayeeKind,
  PaymentMethod,
  PersonBrief,
  ReportKind,
  Role,
  SchoolState,
  WelfareKind,
} from '@family/shared';
import { t } from './text';

export const roleLabels: Record<Role, string> = {
  ADMIN: t('Administrator'),
  CLERK: t('Clerk'),
  TREASURER: t('Treasurer'),
  COMMITTEE: t('Committee member'),
  MEMBER: t('Member'),
  AUDITOR: t('Auditor'),
};

export const roleHelp: Record<Role, string> = {
  ADMIN: t('Manages users, settings and all records'),
  CLERK: t('Registers and edits people and memberships'),
  TREASURER: t('Records contributions, expenses and payments'),
  COMMITTEE: t('Reviews and approves bursaries and expenses'),
  MEMBER: t('Sees the tree and their own record'),
  AUDITOR: t('Can look at finances and the activity log, but change nothing'),
};

export const marriageTypeLabels: Record<MarriageType, string> = {
  CUSTOMARY: t('Customary'),
  CIVIL: t('Civil'),
  CHRISTIAN: t('Christian'),
  ISLAMIC: t('Islamic'),
  HINDU: t('Hindu'),
  COHABITING: t('Living together'),
  OTHER: t('Other or not known'),
};

export const marriageStatusLabels: Record<MarriageStatus, string> = {
  MARRIED: t('Married'),
  SEPARATED: t('Separated'),
  DIVORCED: t('Divorced'),
  WIDOWED: t('Widowed'),
};

export const membershipLabels: Record<MembershipStatus, string> = {
  ACTIVE: t('Active'),
  SUSPENDED: t('Suspended'),
  ENDED: t('Ended'),
};

export const parentKindLabels: Record<ParentKind, string> = {
  BIOLOGICAL: t('Birth parent'),
  ADOPTIVE: t('Adoptive parent'),
  GUARDIAN: t('Guardian'),
  STEP: t('Step-parent'),
};

export const precisionLabels: Record<DatePrecision, string> = {
  EXACT: t('I know the exact date'),
  ESTIMATED: t('This date is a guess'),
  YEAR: t('I only know the year'),
};

export const consentMethodLabels: Record<ConsentMethod, string> = {
  SIGNED_FORM: t('Signed form'),
  VERBAL: t('Said yes in person or by phone'),
  ELECTRONIC: t('Message or email'),
};

export const flagLabels: Record<FlagKind, string> = {
  DUPLICATE: t('Possible duplicate'),
  AGE_GAP: t('Unusual age gap'),
  UNCLEAR_AGE: t('Dates of birth unclear'),
  CLOSE_RELATIVES: t('Married to a close relative'),
  MEMBERSHIP_REVIEW: t('Membership to review'),
};

export function generationLabel(person: Pick<PersonBrief, 'generation'>): string {
  return person.generation === null ? t('Not in the tree yet') : t('Generation {n}', { n: person.generation });
}

/** "M-0011", "M-0019, suspended" or "Non-member" */
export function memberLabel(person: Pick<PersonBrief, 'memberNo' | 'membershipStatus'>): string {
  if (!person.memberNo || !person.membershipStatus) return t('Non-member');
  return person.membershipStatus === 'ACTIVE'
    ? person.memberNo
    : `${person.memberNo}, ${membershipLabels[person.membershipStatus].toLowerCase()}`;
}

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Nairobi',
});

export function showDate(date: string | null): string {
  return date ? dateFormat.format(new Date(`${date}T00:00:00Z`)) : t('Not known');
}

export function showTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

/** Today in Kenya, as YYYY-MM-DD */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
}

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  MPESA: t('M-Pesa'),
  BANK: t('Bank'),
  CASH: t('Cash'),
};

export const frequencyLabels: Record<ContributionFrequency, string> = {
  MONTHLY: t('every month'),
  QUARTERLY: t('every three months'),
  YEARLY: t('every year'),
};

export const contributionStateLabels: Record<ContributionState, string> = {
  PAID: t('Paid'),
  PART: t('Part paid'),
  UNPAID: t('Not paid'),
  EXEMPT: t('Exempt'),
};

export const exemptionLabels: Record<ExemptionReason, string> = {
  IN_SCHOOL: t('In school'),
  HARDSHIP: t('Hardship'),
  OTHER: t('Another reason'),
};

export const incomeLabels: Record<IncomeKind, string> = {
  OPENING_BALANCE: t('Opening balance'),
  INTEREST: t('Bank interest'),
  OTHER: t('Other income'),
};

export const appealLabels: Record<AppealKind, string> = {
  MEDICAL: t('Medical'),
  FUNERAL: t('Funeral'),
  OTHER: t('Other need'),
};

export const requestStatusLabels: Record<ExpenseStatus, string> = {
  DRAFT: t('Draft'),
  SUBMITTED: t('Waiting for approval'),
  APPROVED: t('Approved'),
  REJECTED: t('Rejected'),
  PAID: t('Paid'),
};

export const decisionLabels: Record<Decision, string> = {
  APPROVE: t('Approved'),
  REJECT: t('Rejected'),
  DEFER: t('Put off'),
};

export const schoolStateLabels: Record<SchoolState, string> = {
  IN_SCHOOL: t('In school'),
  OUT_OF_SCHOOL: t('Out of school'),
  COMPLETED: t('Finished'),
};

export const bursaryStatusLabels: Record<BursaryStatus, string> = {
  DRAFT: t('Draft'),
  SUBMITTED: t('Submitted'),
  UNDER_REVIEW: t('Under review'),
  DEFERRED: t('Put off for now'),
  APPROVED: t('Approved, to be paid'),
  REJECTED: t('Not approved'),
  DISBURSED: t('Paid'),
  CONFIRMED: t('Paid and confirmed'),
  CANCELLED: t('Cancelled'),
};

export const payeeKindLabels: Record<PayeeKind, string> = {
  SCHOOL: t('The school'),
  FAMILY: t('The student or family'),
};

/** The last few years, and the one that is chosen */
export function recentYears(chosen = thisYear()): number[] {
  const newest = Math.max(thisYear(), chosen);
  const oldest = Math.min(thisYear() - 5, chosen);
  return Array.from({ length: newest - oldest + 1 }, (_, index) => newest - index);
}

/** School years are named after the calendar year they start in. */
export function thisYear(): number {
  return Number(todayIso().slice(0, 4));
}

const eventFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Nairobi',
});

/** "Sat, 9 Jan 2027, 10:00" in Kenya */
export function showEventTime(iso: string): string {
  return eventFormat.format(new Date(iso));
}

/** The value and label pairs for a list to choose from */
export function optionsOf<T extends string>(values: readonly T[], labels: Record<T, string>): { value: T; label: string }[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

export const welfareKindLabels: Record<WelfareKind, string> = {
  ILLNESS: t('Illness'),
  DISABILITY: t('Disability'),
  BEREAVEMENT: t('Bereavement'),
  UNEMPLOYMENT: t('Out of work'),
  ELDERLY_CARE: t('Care in old age'),
  ORPHANED: t('Orphaned child'),
  OTHER: t('Another need'),
};

export const checkInReasonLabels: Record<CheckInReason, string> = {
  ELDERLY: t('Elderly'),
  WIDOWED: t('Widowed'),
  ORPHANED: t('Orphaned'),
  UNWELL: t('Unwell'),
};

export const checkInResultLabels: Record<CheckInResult, string> = {
  WELL: t('Doing well'),
  NEEDS_HELP: t('Needs help'),
  NOT_REACHED: t('Could not reach them'),
};

export const helpLabels: Record<HelpKind, string> = {
  MENTORSHIP: t('Mentorship'),
  JOBS: t('Finding work'),
  SCHOOL_GUIDANCE: t('School guidance'),
};

export const eventKindLabels: Record<EventKind, string> = {
  MEETING: t('Meeting'),
  CELEBRATION: t('Celebration'),
  FUNERAL: t('Funeral'),
  OTHER: t('Other event'),
};

export const messageKindLabels: Record<MessageKind, string> = {
  BIRTHDAY: t('Birthday wishes'),
  CONTRIBUTION: t('Contribution reminders'),
  SCHOOL_UPDATE: t('School update reminders'),
  MEETING: t('Meeting and event reminders'),
};

export const channelLabels: Record<MessageChannel, string> = {
  WHATSAPP: t('WhatsApp'),
  SMS: t('SMS'),
  EMAIL: t('Email'),
};

export const messageStatusLabels: Record<MessageStatus, string> = {
  QUEUED: t('Waiting to be sent'),
  SENDING: t('Being sent'),
  SENT: t('Sent'),
  FAILED: t('Not sent'),
  TEST: t('Written only, not sent'),
};

export const reportLabels: Record<ReportKind, { title: string; help: string }> = {
  MEMBERS: { title: t('Member register'), help: t('Every member, with their number, branch, status and contacts') },
  NON_MEMBERS: { title: t('Non-members in the tree'), help: t('People who are recorded but have not joined') },
  CONTRIBUTIONS: { title: t('Contributions and arrears'), help: t('What each member owed and paid, and what is overdue') },
  FUNDS: { title: t('Income and expenses per fund'), help: t('Money in, money out and the balance of every fund') },
  BURSARIES: { title: t('Bursaries by student and year'), help: t('What was asked for, awarded and paid') },
  STUDENTS: { title: t('Students by school and level'), help: t('Who is in school, where, and who needs help') },
  ANNUAL: { title: t('Annual family report'), help: t('The whole year on a few pages, to share with the family') },
};
