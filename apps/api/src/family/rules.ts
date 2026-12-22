import type { FlagKind, Gender, ParentKind } from '@family/shared';
import { addDays, assumedBirthDate, type BirthInfo, birthRange, yearsBetween } from '../common/dates.js';
import { isDescentKind } from './placement.js';

export interface AgeLimits {
  minimumParentAge: number;
  maximumMotherAge: number;
  maximumFatherAge: number;
}

interface PersonForRules extends BirthInfo {
  fullName: string;
  gender: Gender;
  deathDate: Date | null;
}

export interface RuleResult {
  /** The link must be refused, for this reason. */
  block: string | null;
  /** The link can be saved, but someone should check these. */
  flags: { kind: FlagKind; detail: string }[];
}

/** Checks the ages of a parent and child against each other. */
export function checkParentAges(
  parent: PersonForRules,
  child: PersonForRules,
  kind: ParentKind,
  limits: AgeLimits,
): RuleResult {
  const result: RuleResult = { block: null, flags: [] };
  const parentRange = birthRange(parent);
  const childRange = birthRange(child);
  if (!parentRange || !childRange) return result;

  // A step-parent or guardian can be younger, so only descent is refused.
  const definitelyNotOlder = childRange.latest <= parentRange.earliest;
  if (definitelyNotOlder && isDescentKind(kind)) {
    result.block = `${child.fullName} cannot be older than their parent ${parent.fullName}. Check both dates of birth.`;
    return result;
  }
  if (childRange.earliest <= parentRange.latest) {
    result.flags.push({
      kind: 'UNCLEAR_AGE',
      detail: `The recorded dates do not show clearly that ${parent.fullName} is older than ${child.fullName}.`,
    });
    return result;
  }
  if (kind !== 'BIOLOGICAL') return result;

  const parentAge = yearsBetween(assumedBirthDate(parent)!, assumedBirthDate(child)!);
  const maximum = parent.gender === 'FEMALE' ? limits.maximumMotherAge : limits.maximumFatherAge;
  if (parentAge < limits.minimumParentAge || parentAge > maximum) {
    result.flags.push({
      kind: 'AGE_GAP',
      detail: `${parent.fullName} would have been about ${parentAge} when ${child.fullName} was born.`,
    });
  }
  // A father can have died up to about ten months before the birth.
  if (parent.deathDate) {
    const lastPossible = parent.gender === 'FEMALE' ? parent.deathDate : addDays(parent.deathDate, 300);
    if (childRange.earliest > lastPossible) {
      result.flags.push({
        kind: 'AGE_GAP',
        detail: `${child.fullName} is recorded as born after ${parent.fullName} died.`,
      });
    }
  }
  return result;
}
