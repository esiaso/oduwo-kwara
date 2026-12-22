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

export function hasRole(actor: Actor, ...roles: Role[]): boolean {
  return roles.some((role) => actor.roles.includes(role));
}

export function canManagePeople(actor: Actor): boolean {
  return hasRole(actor, 'ADMIN', 'CLERK');
}
