import type { FlagKind, ParentKind } from '@family/shared';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { parseDate, today } from '../common/dates.js';
import type { Tx } from '../common/prisma.service.js';
import type { MarriageFieldsDto } from '../people/people.dto.js';
import { SettingsService } from '../settings/settings.service.js';
import { FamilyService, type FamilySnapshot } from './family.service.js';
import { type AgeLimits, checkParentAges } from './rules.js';

/**
 * Creates the links between people. Registration, editing and import all go
 * through here, so the same checks apply however a link is made.
 */
@Injectable()
export class LinksService {
  constructor(
    private readonly family: FamilyService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async addParent(tx: Tx, actor: Actor, childId: string, parentId: string, kind: ParentKind) {
    if (childId === parentId) throw new BadRequestException('A person cannot be their own parent');
    const [child, parent] = await this.pair(tx, childId, parentId);
    if (parent.archivedAt) throw new ConflictException(`${parent.fullName}'s record is archived`);
    const check = checkParentAges(parent, child, kind, await this.limits(tx));
    if (check.block) throw new ConflictException(check.block);

    // If the child's other parent is married to this one, note which marriage the child belongs to.
    const others = await tx.parentChild.findMany({ where: { childId, kind } });
    const marriage = await tx.marriage.findFirst({
      where: {
        OR: others.flatMap((other) => [
          { partnerAId: parentId, partnerBId: other.parentId },
          { partnerAId: other.parentId, partnerBId: parentId },
        ]),
      },
      orderBy: { startDate: 'desc' },
    });
    const link = await tx.parentChild.create({ data: { childId, parentId, kind, marriageId: marriage?.id } });
    if (marriage) {
      await tx.parentChild.updateMany({
        where: {
          childId,
          kind,
          marriageId: null,
          parentId: { in: [marriage.partnerAId, marriage.partnerBId] },
        },
        data: { marriageId: marriage.id },
      });
    }
    for (const flag of check.flags) await this.flag(tx, flag.kind, childId, parentId, flag.detail);
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'parent_child',
      entityId: childId,
      summary: `Recorded ${parent.fullName} as a parent of ${child.fullName}`,
      new: { parent: parent.refNo, child: child.refNo, kind },
    });
    return link;
  }

  /** Checks every parent and child of someone again after their details change. */
  async recheck(tx: Tx, personId: string) {
    const limits = await this.limits(tx);
    const links = await tx.parentChild.findMany({
      where: { OR: [{ parentId: personId }, { childId: personId }] },
      include: { parent: true, child: true },
    });
    for (const { parent, child, kind } of links) {
      const check = checkParentAges(parent, child, kind, limits);
      if (check.block) throw new ConflictException(check.block);
      await this.closeFlags(tx, child.id, parent.id, 'The dates were corrected');
      for (const flag of check.flags) await this.flag(tx, flag.kind, child.id, parent.id, flag.detail);
    }
  }

  /** An import passes in the family it has already loaded, because loading it for every row is slow. */
  async addMarriage(tx: Tx, actor: Actor, aId: string, bId: string, fields: MarriageFieldsDto, loaded?: FamilySnapshot) {
    if (aId === bId) throw new BadRequestException('A person cannot be married to themselves');
    const [a, b] = await this.pair(tx, aId, bId);
    if (a.archivedAt || b.archivedAt) throw new ConflictException('One of these records is archived');
    const data = this.checkMarriage(fields, a.isDeceased || b.isDeceased);

    const blood = (loaded ?? (await this.family.snapshot(tx))).kinship.bloodTerm(aId, bId);
    const marriage = await tx.marriage.create({ data: { partnerAId: aId, partnerBId: bId, ...data } });
    if (blood && !blood.includes('cousin')) {
      await this.flag(tx, 'CLOSE_RELATIVES', aId, bId, `${a.fullName} is also recorded as the ${blood} of ${b.fullName}.`);
    }
    await this.linkSharedChildren(tx, marriage.id, aId, bId);
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'marriage',
      entityId: marriage.id,
      summary: `Recorded the marriage of ${a.fullName} and ${b.fullName}`,
      new: { partners: [a.refNo, b.refNo], ...fields },
    });
    return marriage;
  }

  checkMarriage(fields: MarriageFieldsDto, oneHasDied: boolean) {
    if (oneHasDied && (fields.status === 'MARRIED' || fields.status === 'SEPARATED')) {
      throw new BadRequestException('One of them has died. Choose "widowed", or "divorced" if it ended before then');
    }
    if (!oneHasDied && fields.status === 'WIDOWED') {
      throw new BadRequestException('Neither of them is recorded as deceased. Record the death first');
    }
    if (fields.endDate && (fields.status === 'MARRIED' || fields.status === 'SEPARATED')) {
      throw new BadRequestException('A marriage with an end date must be divorced or widowed');
    }
    if (fields.startDate && fields.endDate && fields.endDate < fields.startDate) {
      throw new BadRequestException('The end date cannot be before the start date');
    }
    return {
      type: fields.type,
      status: fields.status,
      startDate: fields.startDate ? parseDate(fields.startDate) : null,
      endDate: fields.endDate ? parseDate(fields.endDate) : null,
    };
  }

  async flag(tx: Tx, kind: FlagKind, personId: string, otherPersonId: string | null, detail: string) {
    const open = await tx.reviewFlag.count({ where: { kind, personId, otherPersonId, detail, resolvedAt: null } });
    if (open === 0) await tx.reviewFlag.create({ data: { kind, personId, otherPersonId, detail } });
  }

  /** Closes age questions about a parent and child that no longer apply. */
  async closeFlags(tx: Tx, childId: string, parentId: string, note: string) {
    await tx.reviewFlag.updateMany({
      where: {
        personId: childId,
        otherPersonId: parentId,
        kind: { in: ['AGE_GAP', 'UNCLEAR_AGE'] },
        resolvedAt: null,
      },
      data: { resolvedAt: new Date(), resolutionNote: note },
    });
  }

  private async linkSharedChildren(tx: Tx, marriageId: string, aId: string, bId: string) {
    const links = await tx.parentChild.findMany({
      where: { parentId: { in: [aId, bId] }, marriageId: null, kind: { in: ['BIOLOGICAL', 'ADOPTIVE'] } },
    });
    for (const link of links) {
      const shared = links.some((other) => other.childId === link.childId && other.parentId !== link.parentId);
      if (shared) await tx.parentChild.update({ where: { id: link.id }, data: { marriageId } });
    }
  }

  private async pair(tx: Tx, firstId: string, secondId: string) {
    const people = await tx.person.findMany({ where: { id: { in: [firstId, secondId] } } });
    const first = people.find((person) => person.id === firstId);
    const second = people.find((person) => person.id === secondId);
    if (!first || !second) throw new BadRequestException('That person is not in the family tree');
    return [first, second] as const;
  }

  private async limits(tx: Tx): Promise<AgeLimits> {
    const values = await this.settings.values(today(), tx);
    return {
      minimumParentAge: Number(values['checks.minimumParentAge']),
      maximumMotherAge: Number(values['checks.maximumMotherAge']),
      maximumFatherAge: Number(values['checks.maximumFatherAge']),
    };
  }
}
