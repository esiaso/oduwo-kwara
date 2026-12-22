import type {
  AppealKind,
  BursaryStatus,
  ConsentMethod,
  ContributionFrequency,
  ContributionState,
  DatePrecision,
  Decision,
  ExemptionReason,
  ExpenseStatus,
  FlagKind,
  IncomeKind,
  MarriageStatus,
  MarriageType,
  MembershipStatus,
  ParentKind,
  PayeeKind,
  PaymentMethod,
  PersonBrief,
  Role,
  SchoolState,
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

/** School years are named after the calendar year they start in. */
export function thisYear(): number {
  return Number(todayIso().slice(0, 4));
}
