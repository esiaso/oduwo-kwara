import { ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatOptional } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import { LinksService } from '../family/links.service.js';
import type { MarriageFieldsDto } from '../people/people.dto.js';
import type { CreateMarriageDto } from './marriages.dto.js';

const withPartners = { partnerA: { include: { membership: true } }, partnerB: { include: { membership: true } } } as const;

@Injectable()
export class MarriagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly links: LinksService,
    private readonly family: FamilyService,
    private readonly audit: AuditService,
  ) {}

  /** For two people who are both already recorded. Neither is copied. */
  async create(actor: Actor, dto: CreateMarriageDto): Promise<void> {
    await this.prisma.$transaction((tx) => this.links.addMarriage(tx, actor, dto.partnerAId, dto.partnerBId, dto));
  }

  async update(actor: Actor, id: string, dto: MarriageFieldsDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.marriage.findUniqueOrThrow({ where: { id }, include: withPartners });
      const { partnerA, partnerB } = before;
      const data = this.links.checkMarriage(dto, partnerA.isDeceased || partnerB.isDeceased);
      await tx.marriage.update({ where: { id }, data });

      if (data.status === 'DIVORCED' && before.status !== 'DIVORCED') {
        // Divorce does not end a membership. It asks the clerk to look at it.
        const family = await this.family.snapshot(tx);
        for (const person of [partnerA, partnerB]) {
          if (person.membership && person.membership.status !== 'ENDED' && family.position(person.id).placement === 'SPOUSE') {
            await this.links.flag(
              tx,
              'MEMBERSHIP_REVIEW',
              person.id,
              null,
              `${person.fullName} has divorced. Decide whether their membership should continue.`,
            );
          }
        }
      }
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'marriage',
        entityId: id,
        summary: `Changed the marriage of ${partnerA.fullName} and ${partnerB.fullName}`,
        old: {
          type: before.type,
          status: before.status,
          startDate: formatOptional(before.startDate),
          endDate: formatOptional(before.endDate),
        },
        new: {
          type: data.type,
          status: data.status,
          startDate: formatOptional(data.startDate),
          endDate: formatOptional(data.endDate),
        },
      });
    });
  }

  /** Only for a marriage entered by mistake. One that ended is marked divorced or widowed. */
  async remove(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const marriage = await tx.marriage.findUniqueOrThrow({
        where: { id },
        include: { ...withPartners, _count: { select: { children: true } } },
      });
      if (marriage._count.children > 0) {
        throw new ConflictException('Children are linked to this marriage. Correct their parents first');
      }
      await tx.marriage.delete({ where: { id } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'marriage',
        entityId: id,
        summary: `Removed the marriage of ${marriage.partnerA.fullName} and ${marriage.partnerB.fullName}`,
        old: { type: marriage.type, status: marriage.status, startDate: formatOptional(marriage.startDate) },
        new: { reason },
      });
    });
  }
}
