import type { ScoringMeasure } from '@family/shared';
import type { FamilySnapshot } from '../family/family.service.js';

export type OrphanStatus = 'NONE' | 'ONE_PARENT' | 'BOTH_PARENTS';

/** Looks at the parents who raised them, by birth or adoption. */
export function orphanStatus(family: FamilySnapshot, personId: string): OrphanStatus {
  const parents = family
    .parentsOf(personId)
    .filter((link) => link.kind === 'BIOLOGICAL' || link.kind === 'ADOPTIVE')
    .map((link) => family.get(link.parentId));
  const died = parents.filter((parent) => parent.isDeceased).length;
  if (died === 0) return 'NONE';
  return parents.length > 1 && died === parents.length ? 'BOTH_PARENTS' : 'ONE_PARENT';
}

export interface Facts {
  orphan: OrphanStatus;
  feesCents: number | null;
  feeBalanceCents: number;
  /** How many of the last three years they were helped in */
  yearsHelped: number;
}

/** Points the records point to, and why. Null when only a person can judge. */
export function suggest(measure: ScoringMeasure, max: number, facts: Facts): { points: number; because: string } | null {
  switch (measure) {
    case 'MANUAL':
      return null;
    case 'ORPHAN':
      if (facts.orphan === 'BOTH_PARENTS') return { points: max, because: 'Both parents have died' };
      if (facts.orphan === 'ONE_PARENT') return { points: Math.round(max / 2), because: 'One parent has died' };
      return { points: 0, because: 'No parent is recorded as deceased' };
    case 'FEE_BALANCE': {
      if (!facts.feesCents) return null;
      const share = Math.min(1, facts.feeBalanceCents / facts.feesCents);
      return { points: Math.round(max * share), because: `${Math.round(share * 100)}% of the year's fees are unpaid` };
    }
    case 'PREVIOUS_SUPPORT': {
      const years = Math.min(3, facts.yearsHelped);
      return {
        points: Math.round((max * (3 - years)) / 3),
        because: years === 0 ? 'Not helped in the last three years' : `Helped in ${years} of the last three years`,
      };
    }
  }
}
