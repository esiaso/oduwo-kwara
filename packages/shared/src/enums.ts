export const GENDERS = ['MALE', 'FEMALE'] as const;
export type Gender = (typeof GENDERS)[number];

export const DATE_PRECISIONS = ['EXACT', 'ESTIMATED', 'YEAR'] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

export const PARENT_KINDS = ['BIOLOGICAL', 'ADOPTIVE', 'GUARDIAN', 'STEP'] as const;
export type ParentKind = (typeof PARENT_KINDS)[number];

export const MARRIAGE_TYPES = [
  'CUSTOMARY',
  'CIVIL',
  'CHRISTIAN',
  'ISLAMIC',
  'HINDU',
  'COHABITING',
  'OTHER',
] as const;
export type MarriageType = (typeof MARRIAGE_TYPES)[number];

export const MARRIAGE_STATUSES = ['MARRIED', 'SEPARATED', 'DIVORCED', 'WIDOWED'] as const;
export type MarriageStatus = (typeof MARRIAGE_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'SUSPENDED', 'ENDED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const ROLES = ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'MEMBER', 'AUDITOR'] as const;
export type Role = (typeof ROLES)[number];

/** An auditor checks other people's work, so may not hold any of these. */
export const WORKING_ROLES: readonly Role[] = ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE'];
export const TWO_FACTOR_ROLES: readonly Role[] = ['ADMIN', 'TREASURER'];

export const CONSENT_CAPACITIES = ['SELF', 'PARENT', 'GUARDIAN'] as const;
export type ConsentCapacity = (typeof CONSENT_CAPACITIES)[number];

export const CONSENT_METHODS = ['SIGNED_FORM', 'VERBAL', 'ELECTRONIC'] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export const FLAG_KINDS = [
  'DUPLICATE',
  'AGE_GAP',
  'UNCLEAR_AGE',
  'CLOSE_RELATIVES',
  'MEMBERSHIP_REVIEW',
] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** How a person is joined to the family. */
export const PLACEMENTS = ['FOUNDER', 'DESCENDANT', 'SPOUSE', 'STEP', 'WARD', 'UNCONNECTED'] as const;
export type Placement = (typeof PLACEMENTS)[number];

export const MAX_GENERATIONS = 5;
export const ADULT_AGE = 18;

export const FUND_KINDS = ['GENERAL', 'EDUCATION', 'APPEAL'] as const;
export type FundKind = (typeof FUND_KINDS)[number];

export const PAYMENT_METHODS = ['MPESA', 'BANK', 'CASH'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CONTRIBUTION_FREQUENCIES = ['MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export type ContributionFrequency = (typeof CONTRIBUTION_FREQUENCIES)[number];

export const EXEMPTION_REASONS = ['IN_SCHOOL', 'HARDSHIP', 'OTHER'] as const;
export type ExemptionReason = (typeof EXEMPTION_REASONS)[number];

export const INCOME_KINDS = ['OPENING_BALANCE', 'INTEREST', 'OTHER'] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number];

export const APPEAL_KINDS = ['MEDICAL', 'FUNERAL', 'OTHER'] as const;
export type AppealKind = (typeof APPEAL_KINDS)[number];

export const EXPENSE_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAID'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** Transfers and reversals take effect as soon as they have enough approvals. */
export const REQUEST_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_KINDS = ['expense', 'transfer', 'reversal'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** Only a bursary can be put off for later. */
export const DECISIONS = ['APPROVE', 'REJECT', 'DEFER'] as const;
export type Decision = (typeof DECISIONS)[number];

export const LEDGER_KINDS = ['CONTRIBUTION', 'INCOME', 'EXPENSE', 'TRANSFER', 'REVERSAL', 'BURSARY'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

/** How a member stands for one fund and year. */
export const CONTRIBUTION_STATES = ['PAID', 'PART', 'UNPAID', 'EXEMPT'] as const;
export type ContributionState = (typeof CONTRIBUTION_STATES)[number];

/** Whole cents. Larger than any real amount, and still exact in JavaScript. */
export const MAX_CENTS = 1_000_000_000_000;

export const SCHOOL_STATES = ['IN_SCHOOL', 'OUT_OF_SCHOOL', 'COMPLETED'] as const;
export type SchoolState = (typeof SCHOOL_STATES)[number];

export const BURSARY_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'DEFERRED',
  'APPROVED',
  'REJECTED',
  'DISBURSED',
  'CONFIRMED',
  'CANCELLED',
] as const;
export type BursaryStatus = (typeof BURSARY_STATUSES)[number];

/** What a scoring rule looks at. The system suggests points for all but MANUAL. */
export const SCORING_MEASURES = ['MANUAL', 'ORPHAN', 'FEE_BALANCE', 'PREVIOUS_SUPPORT'] as const;
export type ScoringMeasure = (typeof SCORING_MEASURES)[number];

export const PAYEE_KINDS = ['SCHOOL', 'FAMILY'] as const;
export type PayeeKind = (typeof PAYEE_KINDS)[number];

export const WELFARE_KINDS = ['ILLNESS', 'DISABILITY', 'BEREAVEMENT', 'UNEMPLOYMENT', 'ELDERLY_CARE', 'ORPHANED', 'OTHER'] as const;
export type WelfareKind = (typeof WELFARE_KINDS)[number];

export const CASE_STATUSES = ['OPEN', 'CLOSED'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CHECK_IN_REASONS = ['ELDERLY', 'WIDOWED', 'ORPHANED', 'UNWELL'] as const;
export type CheckInReason = (typeof CHECK_IN_REASONS)[number];

export const CHECK_IN_RESULTS = ['WELL', 'NEEDS_HELP', 'NOT_REACHED'] as const;
export type CheckInResult = (typeof CHECK_IN_RESULTS)[number];

export const HELP_KINDS = ['MENTORSHIP', 'JOBS', 'SCHOOL_GUIDANCE'] as const;
export type HelpKind = (typeof HELP_KINDS)[number];

export const EVENT_KINDS = ['MEETING', 'CELEBRATION', 'FUNERAL', 'OTHER'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const ATTENDANCE_STATUSES = ['PRESENT', 'APOLOGY'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const MESSAGE_KINDS = ['BIRTHDAY', 'CONTRIBUTION', 'SCHOOL_UPDATE', 'MEETING'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const MESSAGE_CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

/** WhatsApp has to approve each text, so it carries only these. */
export const WHATSAPP_KINDS: readonly MessageKind[] = ['CONTRIBUTION', 'MEETING'];
export const canCarry = (channel: MessageChannel, kind: MessageKind) => channel !== 'WHATSAPP' || WHATSAPP_KINDS.includes(kind);

export const MESSAGE_STATUSES = ['QUEUED', 'SENDING', 'SENT', 'FAILED', 'TEST'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const REPORT_KINDS = ['MEMBERS', 'NON_MEMBERS', 'CONTRIBUTIONS', 'FUNDS', 'BURSARIES', 'STUDENTS', 'ANNUAL'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Who may open each report. The server checks this, and the screens use it to show only what will open. */
export const REPORT_ROLES: Record<ReportKind, readonly Role[]> = {
  MEMBERS: ['ADMIN', 'CLERK'],
  NON_MEMBERS: ['ADMIN', 'CLERK'],
  CONTRIBUTIONS: ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR'],
  FUNDS: ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR'],
  BURSARIES: ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR'],
  STUDENTS: ['ADMIN', 'CLERK'],
  ANNUAL: ['ADMIN'],
};
