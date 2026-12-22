import type { Role } from '@family/shared';

/** The signed-in user on whose behalf a request runs. */
export interface Actor {
  userId: string;
  sessionId: string;
  displayName: string;
  personId: string | null;
  roles: Role[];
  stage: 'ENROL_TWO_FACTOR' | 'VERIFY_TWO_FACTOR' | 'FULL';
  ip: string | null;
}

/** For work the system does by itself, which has to look at every record. It cannot save anything. */
export const SYSTEM_CLERK: Actor = {
  userId: '',
  sessionId: '',
  displayName: 'The system',
  personId: null,
  roles: ['CLERK'],
  stage: 'FULL',
  ip: null,
};

export function hasRole(actor: Actor, ...roles: Role[]): boolean {
  return roles.some((role) => actor.roles.includes(role));
}

export function canManagePeople(actor: Actor): boolean {
  return hasRole(actor, 'ADMIN', 'CLERK');
}

/** Who may see fund balances, expenses and how contributions stand. */
export const FINANCE_VIEWERS: Role[] = ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR'];
/** Who may see every member's payments and statement. */
export const PAYMENT_VIEWERS: Role[] = ['ADMIN', 'TREASURER', 'AUDITOR'];
