import type {
  ConsentCapacity,
  ConsentMethod,
  DatePrecision,
  FlagKind,
  Gender,
  MarriageStatus,
  MarriageType,
  MembershipStatus,
  ParentKind,
  Placement,
  Role,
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

export interface HomeSummary {
  people: number;
  living: number;
  members: number;
  tasks: { label: string; count: number; href: string }[];
}
