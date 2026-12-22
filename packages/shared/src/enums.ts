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
