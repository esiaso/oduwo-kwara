import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, parseDate, today } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { type FamilySnapshot, FamilyService } from '../family/family.service.js';
import type { MembershipStatus } from '../generated/prisma/client.js';
import { ChargesService } from '../money/charges.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { ChangeMembershipDto } from './memberships.dto.js';

const ALLOWED_CHANGES: Record<MembershipStatus, MembershipStatus[]> = {
  ACTIVE: ['SUSPENDED', 'ENDED'],
  SUSPENDED: ['ACTIVE', 'ENDED'],
  ENDED: ['ACTIVE'],
};

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly charges: ChargesService,
  ) {}

  /** Why this person may not be registered, or null if they may. */
  ineligibleReason(family: FamilySnapshot, personId: string): string | null {
    const person = family.get(personId);
    if (person.isDeceased) return `${person.fullName} is recorded as deceased`;
    if (person.archivedAt) return `${person.fullName}'s record is archived`;
    const { placement } = family.position(personId);
    if (placement === 'UNCONNECTED') return `${person.fullName} is not yet connected to the family tree`;
    if (placement === 'SPOUSE' && family.marriagesOf(personId).every((marriage) => marriage.status === 'DIVORCED')) {
      return `${person.fullName} is no longer married into the family`;
    }
    return null;
  }

  async register(actor: Actor, personId: string, registeredOn: string | null): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.registerIn(tx, actor, personId, registeredOn);
      await this.charges.bringUpToDate(tx);
    });
  }

  /** Registers one person. A spouse or child is never registered along with them. */
  async registerIn(
    tx: Tx,
    actor: Actor,
    personId: string,
    registeredOn: string | null,
    loaded?: FamilySnapshot,
  ): Promise<string> {
    const family = loaded ?? (await this.family.snapshot(tx));
    const person = family.get(personId);
    if (person.membership) {
      throw new ConflictException(`${person.fullName} already has the member number ${person.membership.memberNo}`);
    }
    const reason = this.ineligibleReason(family, personId);
    if (reason) throw new ConflictException(`${reason}, so cannot be registered as a member`);
    await this.requireConsent(tx, personId, person.fullName);

    const date = registeredOn ? parseDate(registeredOn) : today();
    if (person.birthPrecision === 'EXACT' && person.birthDate && date < person.birthDate) {
      throw new BadRequestException('The registration date is before the date of birth');
    }
    const prefix = String((await this.settings.values(today(), tx))['membership.numberPrefix']);
    const memberNo = `${prefix}-${String(await nextNumber(tx, 'member_no')).padStart(4, '0')}`;
    const membership = await tx.membership.create({ data: { personId, memberNo, registeredOn: date } });
    await tx.membershipEvent.create({
      data: {
        membershipId: membership.id,
        toStatus: 'ACTIVE',
        effectiveOn: date,
        reason: 'Registered',
        recordedById: actor.userId,
      },
    });
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'membership',
      entityId: personId,
      summary: `Registered ${person.fullName} as member ${memberNo}`,
      new: { memberNo, status: 'ACTIVE', registeredOn: formatDate(date) },
    });
    return memberNo;
  }

  async change(actor: Actor, personId: string, dto: ChangeMembershipDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (dto.status === 'ACTIVE') {
        const family = await this.family.snapshot(tx);
        const reason = this.ineligibleReason(family, personId);
        if (reason) throw new ConflictException(`${reason}, so the membership cannot be made active`);
        await this.requireConsent(tx, personId, family.get(personId).fullName);
      }
      await this.changeIn(tx, actor, personId, dto.status, parseDate(dto.effectiveOn), dto.reason);
      await this.charges.bringUpToDate(tx);
    });
  }

  async changeIn(tx: Tx, actor: Actor, personId: string, status: MembershipStatus, on: Date, reason: string) {
    // Locks the row, so two changes at once are handled one after the other.
    await tx.$queryRaw`SELECT 1 FROM memberships WHERE person_id = ${personId}::uuid FOR UPDATE`;
    const membership = await tx.membership.findUnique({
      where: { personId },
      include: { person: true, events: { orderBy: { effectiveOn: 'desc' }, take: 1 } },
    });
    if (!membership) throw new ConflictException('This person is not a registered member');
    if (!ALLOWED_CHANGES[membership.status].includes(status)) {
      throw new ConflictException(`This membership is ${membership.status.toLowerCase()} and cannot become ${status.toLowerCase()}`);
    }
    const last = membership.events[0]!.effectiveOn;
    if (on < last) {
      throw new BadRequestException(`The date cannot be before the last change, on ${formatDate(last)}`);
    }
    await tx.membership.update({ where: { id: membership.id }, data: { status } });
    await tx.membershipEvent.create({
      data: {
        membershipId: membership.id,
        fromStatus: membership.status,
        toStatus: status,
        effectiveOn: on,
        reason,
        recordedById: actor.userId,
      },
    });
    await this.audit.record(tx, actor, {
      action: 'UPDATE',
      entity: 'membership',
      entityId: personId,
      summary: `Changed ${membership.person.fullName}'s membership to ${status.toLowerCase()}`,
      old: { status: membership.status },
      new: { status, effectiveOn: formatDate(on), reason },
    });
  }

  private async requireConsent(tx: Tx, personId: string, name: string) {
    const consents = await tx.consent.count({ where: { personId, withdrawnOn: null } });
    if (consents === 0) {
      throw new ConflictException(`Record consent for ${name} before registering them as a member`);
    }
  }
}
