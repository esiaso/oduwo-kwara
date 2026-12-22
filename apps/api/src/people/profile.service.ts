import type { FlagView, PersonProfile } from '@family/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { type Actor, canManagePeople, hasRole, PAYMENT_VIEWERS } from '../common/actor.js';
import { CryptoService } from '../common/crypto.service.js';
import { ageOf, formatDate, formatOptional } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import type { ReviewFlag } from '../generated/prisma/client.js';

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly crypto: CryptoService,
  ) {}

  /** Everyone sees a limited profile. The details are added only for those allowed to see them. */
  async profile(actor: Actor, id: string): Promise<PersonProfile> {
    const family = await this.family.snapshot();
    const person = family.get(id);
    const clerk = canManagePeople(actor);
    if (person.archivedAt && !clerk) throw new NotFoundException('That person is not in the family tree');
    const record = await this.prisma.person.findUniqueOrThrow({ where: { id } });
    const full = family.hasFullAccess(actor, id);
    const brief = family.brief(actor, id);
    const showLife = full || !brief.isMinor;
    const link = (linkId: string, personId: string, kind: (typeof family.links)[number]['kind']) => ({
      linkId,
      kind,
      person: family.brief(actor, personId),
    });
    return {
      ...brief,
      access: full ? 'full' : 'limited',
      canSeeStatement:
        family.get(id).membership !== null && (hasRole(actor, ...PAYMENT_VIEWERS) || family.isOwnOrMinorChild(actor, id)),
      canSeeSchool: family.get(id).membership !== null && full,
      canEdit: clerk,
      age: showLife && (full || person.isDeceased) ? ageOf(person) : null,
      ageIsApproximate: person.birthPrecision !== 'EXACT',
      branches: family.position(id).branchIds.map((branchId) => family.brief(actor, branchId)),
      parents: family.parentsOf(id).map((l) => link(l.id, l.parentId, l.kind)),
      children: family
        .childrenOf(id)
        .map((l) => link(l.id, l.childId, l.kind))
        .sort((a, b) => birthTime(family, a.person.id) - birthTime(family, b.person.id)),
      marriages: family.marriagesOf(id).map((marriage) => ({
        id: marriage.id,
        type: marriage.type,
        status: marriage.status,
        startDate: full ? formatOptional(marriage.startDate) : null,
        endDate: full ? formatOptional(marriage.endDate) : null,
        spouse: family.brief(actor, marriage.partnerAId === id ? marriage.partnerBId : marriage.partnerAId),
      })),
      deathDate: showLife ? formatOptional(record.deathDate) : null,
      burialPlace: showLife ? record.burialPlace : null,
      tribute: showLife ? record.tribute : null,
      details: full ? await this.details(actor, family, id) : null,
    };
  }

  private async details(actor: Actor, family: FamilySnapshot, id: string): Promise<PersonProfile['details']> {
    const person = await this.prisma.person.findUniqueOrThrow({
      where: { id },
      include: {
        skills: { include: { skill: true } },
        nextOfKin: true,
        consents: { include: { givenBy: true }, orderBy: { givenOn: 'desc' } },
        flags: { where: { resolvedAt: null } },
        membership: {
          include: { events: { include: { recordedBy: true }, orderBy: [{ effectiveOn: 'desc' }, { id: 'desc' }] } },
        },
      },
    });
    return {
      otherNames: person.otherNames,
      birthDate: formatOptional(person.birthDate),
      birthPrecision: person.birthPrecision,
      phone: person.phone,
      email: person.email,
      idNumber: person.idNumberEncrypted ? this.crypto.decrypt(person.idNumberEncrypted) : null,
      residence: person.residence,
      occupation: person.occupation,
      isFounder: person.isFounder,
      parentUnknownNote: person.parentUnknownNote,
      archiveReason: person.archiveReason,
      skills: person.skills.map((entry) => entry.skill.name).sort(),
      nextOfKin: person.nextOfKin.map(({ name, relation, phone }) => ({ name, relation, phone })),
      membership: person.membership && {
        memberNo: person.membership.memberNo,
        status: person.membership.status,
        registeredOn: formatDate(person.membership.registeredOn),
        events: person.membership.events.map((event) => ({
          fromStatus: event.fromStatus,
          toStatus: event.toStatus,
          effectiveOn: formatDate(event.effectiveOn),
          reason: event.reason,
          recordedBy: event.recordedBy?.displayName ?? null,
        })),
      },
      consents: person.consents.map((consent) => ({
        id: consent.id,
        givenBy: consent.givenBy.fullName,
        capacity: consent.capacity,
        method: consent.method,
        purpose: consent.purpose,
        givenOn: formatDate(consent.givenOn),
        withdrawnOn: formatOptional(consent.withdrawnOn),
      })),
      flags: canManagePeople(actor) ? person.flags.map((flag) => flagView(actor, family, flag)) : [],
    };
  }
}

export function flagView(actor: Actor, family: FamilySnapshot, flag: ReviewFlag): FlagView {
  return {
    id: flag.id,
    kind: flag.kind,
    detail: flag.detail,
    createdAt: flag.createdAt.toISOString(),
    person: family.brief(actor, flag.personId),
    otherPerson: flag.otherPersonId ? family.brief(actor, flag.otherPersonId) : null,
  };
}

function birthTime(family: FamilySnapshot, id: string): number {
  return family.get(id).birthDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
}
