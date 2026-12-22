import type {
  AppealKind,
  AttendanceStatus,
  CaseStatus,
  CheckInReason,
  CheckInResult,
  EventKind,
  HelpKind,
  MessageChannel,
  MessageKind,
  MessageStatus,
  ReportKind,
  WelfareKind,
  ConsentCapacity,
  ConsentMethod,
  ContributionFrequency,
  ContributionState,
  DatePrecision,
  Decision,
  ExemptionReason,
  ExpenseStatus,
  FlagKind,
  FundKind,
  Gender,
  IncomeKind,
  LedgerKind,
  MarriageStatus,
  MarriageType,
  MembershipStatus,
  ParentKind,
  PaymentMethod,
  Placement,
  RequestKind,
  RequestStatus,
  Role,
  BursaryStatus,
  PayeeKind,
  SchoolState,
  ScoringMeasure,
} from './enums.js';
import type { SettingDefinition, SettingValue } from './settings.js';

/** Dates without a time travel as YYYY-MM-DD. */
export type IsoDate = string;

export interface Me {
  id: string;
  displayName: string;
  personId: string | null;
  roles: Role[];
  stage: 'ENROL_TWO_FACTOR' | 'VERIFY_TWO_FACTOR' | 'FULL';
  twoFactorEnabled: boolean;
  familyName: string;
  /** Is the contact person for a welfare case, or was asked to check in on someone */
  helpsMembers: boolean;
}

export interface PersonBrief {
  id: string;
  refNo: string;
  fullName: string;
  gender: Gender;
  generation: number | null;
  placement: Placement;
  isDeceased: boolean;
  isArchived: boolean;
  isMinor: boolean;
  memberNo: string | null;
  membershipStatus: MembershipStatus | null;
  /** Only when the viewer may see the photo. */
  photoFileId: string | null;
  /** Birth year, only when the viewer may see it. Tells namesakes apart. */
  birthYear: number | null;
}

export interface PersonListItem extends PersonBrief {
  parentNames: string[];
  branchNames: string[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ParentLinkView {
  linkId: string;
  kind: ParentKind;
  person: PersonBrief;
}

export interface MarriageView {
  id: string;
  type: MarriageType;
  status: MarriageStatus;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  spouse: PersonBrief;
}

export interface MembershipView {
  memberNo: string;
  status: MembershipStatus;
  registeredOn: IsoDate;
  events: {
    fromStatus: MembershipStatus | null;
    toStatus: MembershipStatus;
    effectiveOn: IsoDate;
    reason: string;
    recordedBy: string | null;
  }[];
}

export interface ConsentView {
  id: string;
  givenBy: string;
  capacity: ConsentCapacity;
  method: ConsentMethod;
  purpose: string;
  givenOn: IsoDate;
  withdrawnOn: IsoDate | null;
}

/** 'full' for the person, their parents (if a minor) and clerks; 'limited' for everyone else. */
export interface PersonProfile extends PersonBrief {
  access: 'full' | 'limited';
  /** May open this member's contribution statement. */
  canSeeStatement: boolean;
  canSeeSchool: boolean;
  canEdit: boolean;
  age: number | null;
  ageIsApproximate: boolean;
  branches: PersonBrief[];
  parents: ParentLinkView[];
  children: ParentLinkView[];
  marriages: MarriageView[];
  deathDate: IsoDate | null;
  burialPlace: string | null;
  tribute: string | null;
  details: PersonDetails | null;
}

export interface PersonDetails {
  otherNames: string | null;
  birthDate: IsoDate | null;
  birthPrecision: DatePrecision;
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  residence: string | null;
  occupation: string | null;
  isFounder: boolean;
  parentUnknownNote: string | null;
  archiveReason: string | null;
  skills: string[];
  nextOfKin: { name: string; relation: string | null; phone: string | null }[];
  membership: MembershipView | null;
  consents: ConsentView[];
  flags: FlagView[];
}

export interface FlagView {
  id: string;
  kind: FlagKind;
  detail: string;
  createdAt: string;
  person: PersonBrief;
  otherPerson: PersonBrief | null;
}

export interface DuplicateMatch {
  person: PersonBrief;
  parentNames: string[];
  reasons: string[];
}

export interface TreeNode extends PersonBrief {
  branchIds: string[];
}

export interface TreeData {
  people: TreeNode[];
  parentLinks: { parentId: string; childId: string; kind: ParentKind }[];
  marriages: { id: string; a: string; b: string; status: MarriageStatus }[];
  branches: { id: string; name: string }[];
  /** The viewer's own place in the tree. */
  selfId: string | null;
}

export interface RelationshipResult {
  a: PersonBrief;
  b: PersonBrief;
  /** For example "Akinyi is Otieno's aunt". Null when no link is recorded. */
  sentence: string | null;
  /** People from a to b, with how each is related to the one before. */
  path: { person: PersonBrief; step: string | null }[];
}

export interface UserView {
  id: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  roles: Role[];
  person: { id: string; fullName: string } | null;
  state: 'INVITED' | 'ACTIVE' | 'LOCKED' | 'DISABLED';
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
}

export interface SetupLink {
  url: string;
  expiresAt: string;
}

export interface SettingView {
  definition: SettingDefinition;
  value: SettingValue;
  effectiveFrom: IsoDate | null;
  upcoming: { value: SettingValue; effectiveFrom: IsoDate }[];
}

export interface AuditEntry {
  id: string;
  at: string;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
}

export interface ImportRowView {
  rowNo: number;
  fullName: string;
  data: Record<string, string>;
  errors: string[];
  warnings: string[];
}

export interface ImportBatchView {
  id: string;
  fileName: string;
  status: 'PREVIEW' | 'COMMITTED' | 'CANCELLED';
  createdAt: string;
  uploadedBy: string;
  rowCount: number;
  errorCount: number;
  warningCount: number;
  rows: ImportRowView[];
}

export interface NoticeView {
  id: string;
  text: string;
  href: string | null;
  at: string;
  isRead: boolean;
}

export interface HomeSummary {
  people: number;
  living: number;
  members: number;
  tasks: { label: string; count: number; href: string }[];
  announcements: AnnouncementView[];
  /** The next few that are not cancelled */
  events: EventBrief[];
}

// Money: every amount is whole cents.

export interface FundView {
  id: string;
  name: string;
  kind: FundKind;
}

export interface FundBalance extends FundView {
  balanceCents: number;
  /** Approved but not yet paid */
  committedCents: number;
  availableCents: number;
  /** False for an appeal that has closed */
  isOpen: boolean;
}

export interface LedgerRow {
  id: string;
  on: IsoDate;
  kind: LedgerKind;
  description: string;
  amountCents: number;
  /** The page with the details, when there is one */
  href: string | null;
}

export interface LedgerPage extends Page<LedgerRow> {
  fund: FundBalance;
}

export interface ContributionRuleView {
  fund: FundView;
  amountCents: number;
  frequency: ContributionFrequency;
  dueOn: IsoDate;
  minimumAge: number;
  exemptFromAge: number;
}

export interface ContributionYear {
  year: number;
  startsOn: IsoDate;
  endsOn: IsoDate;
  isOpen: boolean;
  /** What each fund asks for. For a year not yet opened, what it would ask for. */
  rules: ContributionRuleView[];
}

export interface FundStanding {
  state: ContributionState;
  /** Why they are exempt */
  reason: string | null;
  dueCents: number;
  paidCents: number;
}

export interface ContributionRow {
  person: PersonBrief;
  general: FundStanding;
  education: FundStanding;
  /** Past the due date and unpaid, for both funds and every year */
  overdueCents: number;
}

export interface ContributionStatusPage extends Page<ContributionRow> {
  counts: Record<ContributionState, number>;
  dueCents: number;
  paidCents: number;
}

export interface Owing {
  person: PersonBrief;
  funds: { fund: FundView; owedCents: number; creditCents: number }[];
}

export interface StatementLine {
  on: IsoDate;
  label: string;
  /** Null for a payment */
  chargedCents: number | null;
  /** Null for a charge. Negative when a payment was reversed. */
  paidCents: number | null;
  /** Owed after this line. Negative means credit. */
  balanceCents: number;
  /** The charge does not count, for this reason */
  exempt: string | null;
  paymentId: string | null;
}

export interface MemberStatement {
  person: PersonBrief;
  funds: {
    fund: FundView;
    owedCents: number;
    overdueCents: number;
    creditCents: number;
    lines: StatementLine[];
  }[];
  appeals: { name: string; on: IsoDate; amountCents: number; paymentId: string }[];
}

export interface ExemptionView {
  id: string;
  person: PersonBrief;
  year: number;
  /** Null means both funds */
  fund: FundView | null;
  reason: ExemptionReason;
  note: string | null;
  createdBy: string;
}

export interface PaymentListItem {
  id: string;
  receiptNo: string;
  paidOn: IsoDate;
  amountCents: number;
  method: PaymentMethod;
  reference: string | null;
  payer: string;
  members: string[];
  isReversed: boolean;
}

export interface PaymentView extends PaymentListItem {
  note: string | null;
  recordedBy: string;
  recordedAt: string;
  lines: { person: PersonBrief; fund: FundView; amountCents: number }[];
  /** True when the viewer sees only their own part of a shared payment */
  isPartial: boolean;
  reversal: ReversalBrief | null;
  canReverse: boolean;
}

export interface ReversalBrief {
  id: string;
  refNo: string;
  reason: string;
  status: RequestStatus;
}

export interface IncomeView {
  id: string;
  fund: FundView;
  kind: IncomeKind;
  amountCents: number;
  receivedOn: IsoDate;
  description: string;
  recordedBy: string;
  isReversed: boolean;
  reversal: ReversalBrief | null;
}

export interface AppealView {
  id: string;
  fund: FundView;
  kind: AppealKind;
  beneficiary: PersonBrief;
  description: string;
  targetCents: number;
  raisedCents: number;
  /** Still held. Only for people who may see fund balances. */
  balanceCents: number | null;
  openedOn: IsoDate;
  isOpen: boolean;
}

export interface CategoryView {
  id: string;
  name: string;
  isActive: boolean;
}

export interface BudgetRow {
  category: CategoryView;
  fund: FundView;
  budgetCents: number;
  spentCents: number;
  committedCents: number;
}

export interface ApprovalView {
  name: string;
  decision: Decision;
  comment: string | null;
  at: string;
}

/** Anything the committee decides on. */
export interface RequestView {
  kind: RequestKind;
  id: string;
  refNo: string;
  title: string;
  detail: string;
  amountCents: number;
  funds: FundView[];
  status: ExpenseStatus | RequestStatus;
  requestedBy: string;
  requestedAt: string;
  approvalsNeeded: number;
  approvals: ApprovalView[];
  canDecide: boolean;
  /** Why a committee member may not decide on this one */
  cannotDecide: string | null;
  /** Something that will stop it from being approved */
  warning: string | null;
  href: string | null;
}

export interface ExpenseListItem {
  id: string;
  refNo: string;
  expenseOn: IsoDate;
  category: string;
  fund: FundView;
  payeeName: string;
  amountCents: number;
  status: ExpenseStatus;
  isReversed: boolean;
}

export interface ExpenseView extends ExpenseListItem {
  categoryId: string;
  payee: PersonBrief | null;
  /** The member whose welfare this money is for */
  beneficiary: PersonBrief | null;
  description: string;
  hasReceipt: boolean;
  request: RequestView | null;
  /** Decisions made before the expense was changed. They no longer count. */
  earlierApprovals: ApprovalView[];
  requestedBy: string;
  paidOn: IsoDate | null;
  paidMethod: PaymentMethod | null;
  paidReference: string | null;
  paidBy: string | null;
  reversal: ReversalBrief | null;
  can: { edit: boolean; submit: boolean; discard: boolean; pay: boolean; attach: boolean; reverse: boolean };
  /** Why it cannot be paid by this treasurer now */
  cannotPay: string | null;
}

// Schools and bursaries

export interface LevelView {
  id: string;
  name: string;
  isActive: boolean;
}

export interface SchoolView {
  id: string;
  name: string;
  place: string | null;
  /** Only for people who pay bursaries or manage the list */
  paymentDetails: string | null;
  isActive: boolean;
}

export interface SchoolRecordView {
  id: string;
  year: number;
  state: SchoolState;
  school: SchoolView | null;
  level: LevelView | null;
  className: string | null;
  admissionNo: string | null;
  isBoarding: boolean;
  feesCents: number | null;
  feeBalanceCents: number | null;
  performanceNote: string | null;
  hasReportCard: boolean;
  needsSupport: boolean;
  supportReason: string | null;
  supportCents: number | null;
  /** Why they are out of school, or what they completed */
  outcomeNote: string | null;
  updatedBy: string;
  updatedAt: string;
}

export interface SchoolHistory {
  person: PersonBrief;
  records: SchoolRecordView[];
  canEdit: boolean;
  /** An active member, so a clerk or their family can apply for them */
  canApply: boolean;
}

export interface StudentRow {
  person: PersonBrief;
  age: number | null;
  /** Null when this year has not been updated yet */
  record: SchoolRecordView | null;
  /** The latest earlier year, to copy from */
  previous: SchoolRecordView | null;
}

export interface StudentPage extends Page<StudentRow> {
  counts: { all: number; missing: number; inSchool: number; needsSupport: number; out: number; completed: number };
}

export interface BursaryBrief {
  id: string;
  refNo: string;
  student: PersonBrief;
  year: number;
  school: string;
  isAppeal: boolean;
  status: BursaryStatus;
  requestedCents: number;
  /** Null until the committee has agreed */
  awardCents: number | null;
  paidCents: number;
  submittedAt: string | null;
}

export interface BursaryPage extends Page<BursaryBrief> {
  fund: FundBalance | null;
}

export interface CriterionView {
  id: string;
  name: string;
  guidance: string;
  maxPoints: number;
  measure: ScoringMeasure;
  isActive: boolean;
}

export interface ScoreView {
  criterion: CriterionView;
  points: number | null;
  /** What the records point to. Null when it needs a person's judgement. */
  suggested: number | null;
  suggestedBecause: string | null;
  scoredBy: string | null;
}

export interface BursaryReview {
  scores: ScoreView[];
  totalPoints: number;
  maxPoints: number;
  /** The amount the first approval put forward */
  proposedCents: number | null;
  approvals: BursaryDecisionView[];
  /** Decisions before the application or the amount changed */
  earlier: BursaryDecisionView[];
  approvalsNeeded: number;
  orphan: 'NONE' | 'ONE_PARENT' | 'BOTH_PARENTS';
  /** Overdue contributions of the student and their parents. For information only. */
  arrears: { person: PersonBrief; overdueCents: number }[];
  earlierAwards: BursaryBrief[];
  /** The most that can still be awarded this year. Null when there is no limit. */
  limitLeftCents: number | null;
  availableCents: number;
  warning: string | null;
}

export interface BursaryDecisionView extends ApprovalView {
  amountCents: number | null;
}

export interface DisbursementView {
  id: string;
  refNo: string;
  amountCents: number;
  paidOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  payeeKind: PayeeKind;
  payeeName: string;
  payeeReason: string | null;
  paidBy: string;
  isReversed: boolean;
  reversal: ReversalBrief | null;
  canReverse: boolean;
}

export interface BursaryView extends BursaryBrief {
  schoolId: string;
  className: string;
  /** The family's own words and papers. Hidden from people who only handle payment. */
  details: {
    feeBalanceCents: number;
    reason: string;
    household: string;
    otherSupport: string | null;
    hasFeeStructure: boolean;
    hasReportCard: boolean;
  } | null;
  createdBy: string;
  /** Why it was turned down or put off, shown to the applicant */
  decisionReason: string | null;
  appealOf: { id: string; refNo: string } | null;
  appeal: { id: string; refNo: string } | null;
  releaseReason: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  /** Null for people who may not see how it was judged */
  review: BursaryReview | null;
  schoolPaymentDetails: string | null;
  payments: DisbursementView[];
  can: {
    edit: boolean;
    submit: boolean;
    discard: boolean;
    appeal: boolean;
    startReview: boolean;
    score: boolean;
    decide: boolean;
    pay: boolean;
    release: boolean;
    confirm: boolean;
  };
  /** Why this committee member cannot decide */
  cannotDecide: string | null;
  /** Why this treasurer cannot pay it now */
  cannotPay: string | null;
}

/** Filled in for the applicant when they start. */
export interface BursaryStart {
  person: PersonBrief;
  year: number;
  record: SchoolRecordView | null;
  limitCents: number | null;
  /** Why no application can be made, or null */
  blocked: string | null;
}

/** Someone this user may apply for */
export interface MyStudent {
  person: PersonBrief;
  blocked: string | null;
}

// Well-being

/** Someone with a login who can look after a case or make check-ins */
export interface ContactView {
  id: string;
  name: string;
}

export interface NeedView {
  id: string;
  kind: WelfareKind;
  note: string | null;
  since: IsoDate;
  endedOn: IsoDate | null;
}

export interface CaseBrief {
  id: string;
  refNo: string;
  person: PersonBrief;
  kind: WelfareKind;
  status: CaseStatus;
  contact: ContactView;
  openedOn: IsoDate;
  closedOn: IsoDate | null;
  followUpOn: IsoDate | null;
  /** An open case whose follow-up date has come */
  isDue: boolean;
}

export interface CaseView extends CaseBrief {
  summary: string;
  outcome: string | null;
  openedBy: string;
  support: { id: string; givenOn: IsoDate; note: string; valueCents: number | null; recordedBy: string }[];
  /** Money spent on this member's welfare from a fund since the case was opened */
  payments: { id: string; refNo: string; paidOn: IsoDate; amountCents: number; description: string }[];
  /** Why no more support can be given, for example a lapsed membership */
  blocked: string | null;
  canEdit: boolean;
  canSupport: boolean;
}

export interface CheckInView {
  id: string;
  doneOn: IsoDate;
  result: CheckInResult;
  note: string | null;
  doneBy: string;
}

export interface CheckInPlanView {
  id: string;
  person: PersonBrief;
  /** So that whoever checks in can call */
  phone: string | null;
  reason: CheckInReason;
  everyDays: number;
  assignedTo: ContactView;
  nextDueOn: IsoDate;
  isOverdue: boolean;
  endedOn: IsoDate | null;
  /** Newest first */
  checkIns: CheckInView[];
  canRecord: boolean;
  canEdit: boolean;
}

export interface CheckInSuggestion {
  person: PersonBrief;
  age: number | null;
  reason: CheckInReason;
}

export interface MemberWelfare {
  person: PersonBrief;
  needs: NeedView[];
  cases: CaseBrief[];
  plans: CheckInPlanView[];
  blocked: string | null;
}

export interface DirectoryRow {
  person: PersonBrief;
  skills: string[];
  occupation: string | null;
  residence: string | null;
  helpsWith: HelpKind[];
  about: string | null;
  /** Only when they agreed to share them */
  phone: string | null;
  email: string | null;
}

export interface DirectoryPage extends Page<DirectoryRow> {
  skills: string[];
}

export interface DirectoryEntryView {
  person: PersonBrief;
  isListed: boolean;
  /** Why this person cannot be listed */
  blocked: string | null;
  helpsWith: HelpKind[];
  about: string | null;
  showsContact: boolean;
  skills: string[];
}

// Events, announcements and messages

export interface EventBrief {
  id: string;
  kind: EventKind;
  title: string;
  startsAt: string;
  place: string | null;
  isPast: boolean;
  isCancelled: boolean;
}

export interface EventView extends EventBrief {
  details: string | null;
  minutes: string | null;
  hasMinutesFile: boolean;
  cancelReason: string | null;
  attendance: { person: PersonBrief; status: AttendanceStatus }[];
  canEdit: boolean;
}

export interface AnnouncementView {
  id: string;
  title: string;
  body: string;
  postedOn: IsoDate;
  postedBy: string;
  showUntil: IsoDate | null;
  /** False once it is taken down or its last day has passed */
  isShown: boolean;
}

export interface MessageView {
  id: string;
  person: PersonBrief;
  kind: MessageKind;
  channel: MessageChannel;
  sentTo: string;
  subject: string;
  text: string;
  status: MessageStatus;
  error: string | null;
  at: string;
}

export interface MessagePage extends Page<MessageView> {
  /** False while messages on that channel are only written down and not sent */
  isConnected: Record<MessageChannel, boolean>;
}

/** What one person has agreed to receive */
export interface MessageChoices {
  name: string;
  phone: string | null;
  email: string | null;
  /** Kinds and channels that are turned off */
  off: { kind: MessageKind; channel: MessageChannel }[];
}

// Dashboard and reports

export interface CountRow {
  label: string;
  count: number;
}

export interface Dashboard {
  year: number;
  /** For administrators and clerks */
  people: {
    total: number;
    living: number;
    deceased: number;
    activeMembers: number;
    nonMembers: number;
    byGeneration: CountRow[];
    byGender: CountRow[];
    byAge: CountRow[];
    studentsNeedingSupport: number;
    overdueCheckIns: number;
    casesToFollowUp: number;
  } | null;
  /** For everyone who may see fund balances */
  money: {
    collection: { fund: FundView; dueCents: number; paidCents: number }[];
    funds: FundBalance[];
    /** Expenses, transfers and corrections */
    pendingApprovals: number;
    pendingBursaries: number;
  } | null;
}

export type ReportCell = string | number | null;

export interface ReportTable {
  title: string | null;
  /** Money is whole cents. A date is YYYY-MM-DD. */
  columns: { label: string; type: 'text' | 'number' | 'money' | 'date' }[];
  rows: ReportCell[][];
  total: ReportCell[] | null;
}

export interface ReportView {
  kind: ReportKind;
  title: string;
  /** What was asked for: the year, branch and generation */
  scope: string;
  notes: string[];
  tables: ReportTable[];
}
