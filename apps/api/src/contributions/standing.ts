import type { ContributionState, DatePrecision, MembershipStatus } from '@family/shared';
import { assumedBirthDate, yearsBetween } from '../common/dates.js';
import type { Period } from '../money/financial-year.js';

// Pure calculations about who owes what. Nothing here reads or saves anything.

export interface MemberHistory {
  birthDate: Date | null;
  birthPrecision: DatePrecision;
  deathDate: Date | null;
  /** Oldest first */
  events: { toStatus: MembershipStatus; effectiveOn: Date }[];
}

interface AgeRule {
  startsOn: Date;
  minimumAge: number;
  /** 0 when no one is excused by age */
  exemptFromAge: number;
}

/** Age is checked once, on the first day of the financial year. */
export function excusedByAge(member: MemberHistory, rule: AgeRule): string | null {
  const born = assumedBirthDate(member);
  if (!born) return null;
  const age = yearsBetween(born, rule.startsOn);
  if (age < rule.minimumAge) return `Under ${rule.minimumAge} when the year began`;
  if (rule.exemptFromAge > 0 && age >= rule.exemptFromAge) return `Aged ${rule.exemptFromAge} or over`;
  return null;
}

/**
 * Why this member is not charged for a period, or null if they are.
 * Someone who joins during the period pays for all of it. Someone suspended
 * when it began is not charged for it, even if they return.
 */
export function notChargedReason(member: MemberHistory, rule: AgeRule, period: Period, today: Date): string | null {
  const before = member.events.filter((event) => event.effectiveOn <= period.startsOn).at(-1)?.toStatus;
  if (before === 'SUSPENDED') return 'Suspended';
  if (before !== 'ACTIVE') {
    const joined = member.events.some(
      (event) =>
        event.toStatus === 'ACTIVE' &&
        event.effectiveOn > period.startsOn &&
        event.effectiveOn <= period.endsOn &&
        event.effectiveOn <= today,
    );
    if (!joined) return 'Not a member then';
  }
  if (member.deathDate && member.deathDate < period.startsOn) return 'Not a member then';
  return excusedByAge(member, rule);
}

export interface ChargeLine {
  year: number;
  period: number;
  dueOn: Date;
  amountCents: number;
  /** Why it does not count, or null if it does */
  exempt: string | null;
}

export interface SettledCharge extends ChargeLine {
  paidCents: number;
}

export interface Settlement {
  charges: SettledCharge[];
  owedCents: number;
  creditCents: number;
}

/** Money pays the oldest charge first. Anything left over is credit. */
export function settle(charges: ChargeLine[], paidCents: number): Settlement {
  let left = paidCents;
  let owedCents = 0;
  const settled = [...charges]
    .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime() || a.year - b.year || a.period - b.period)
    .map((charge) => {
      if (charge.exempt) return { ...charge, paidCents: 0 };
      const paid = Math.min(left, charge.amountCents);
      left -= paid;
      owedCents += charge.amountCents - paid;
      return { ...charge, paidCents: paid };
    });
  return { charges: settled, owedCents, creditCents: left };
}

export function overdue(settlement: Settlement, today: Date): number {
  return settlement.charges
    .filter((charge) => !charge.exempt && charge.dueOn < today)
    .reduce((sum, charge) => sum + charge.amountCents - charge.paidCents, 0);
}

export function stateFor(settlement: Settlement, year: number): {
  state: ContributionState;
  reason: string | null;
  dueCents: number;
  paidCents: number;
} {
  const own = settlement.charges.filter((charge) => charge.year === year);
  const counted = own.filter((charge) => !charge.exempt);
  const dueCents = counted.reduce((sum, charge) => sum + charge.amountCents, 0);
  const paidCents = counted.reduce((sum, charge) => sum + charge.paidCents, 0);
  if (counted.length === 0) return { state: 'EXEMPT', reason: own[0]?.exempt ?? null, dueCents, paidCents };
  return { state: paidCents >= dueCents ? 'PAID' : paidCents > 0 ? 'PART' : 'UNPAID', reason: null, dueCents, paidCents };
}
