import { ConflictException } from '@nestjs/common';
import type { FamilySnapshot } from '../family/family.service.js';

/** Why this person cannot receive support, or null if they can. */
export function supportBlocked(family: FamilySnapshot, personId: string): string | null {
  const { fullName, isDeceased, archivedAt, membership } = family.get(personId);
  if (isDeceased) return `${fullName} has died. Their history is kept, but no new support can be recorded`;
  if (archivedAt) return `${fullName}'s record is archived`;
  if (!membership) return `${fullName} is not a registered member. Only active members can receive support`;
  if (membership.status === 'ACTIVE') return null;
  return `${fullName}'s membership is ${membership.status.toLowerCase()}. Only active members can receive support`;
}

export function requireSupportAllowed(family: FamilySnapshot, personId: string): void {
  const reason = supportBlocked(family, personId);
  if (reason) throw new ConflictException(reason);
}
