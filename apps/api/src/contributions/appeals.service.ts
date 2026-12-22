import type { AppealView } from '@family/shared';
import { ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, FINANCE_VIEWERS, hasRole } from '../common/actor.js';
import { formatDate } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import { cents, FundsService, fundView, money } from '../money/funds.service.js';
import type { AppealDto, AppealFieldsDto } from './contributions.dto.js';

@Injectable()
export class AppealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor): Promise<AppealView[]> {
    const [family, appeals, raised, balances] = await Promise.all([
      this.family.snapshot(),
      this.prisma.appeal.findMany({ include: { fund: true, beneficiary: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.paymentAllocation.groupBy({
        by: ['fundId'],
        where: { fund: { kind: 'APPEAL' }, payment: { reversedAt: null } },
        _sum: { amountCents: true },
      }),
      this.funds.balances(),
    ]);
    const seesBalance = hasRole(actor, ...FINANCE_VIEWERS);
    return appeals.map((appeal) => ({
      id: appeal.id,
      fund: fundView(appeal.fund),
      kind: appeal.kind,
      beneficiary: family.brief(actor, appeal.beneficiary.personId),
      description: appeal.description,
      targetCents: cents(appeal.targetCents),
      raisedCents: cents(raised.find((row) => row.fundId === appeal.fundId)?._sum.amountCents),
      balanceCents: seesBalance ? balances.find((fund) => fund.id === appeal.fundId)!.balanceCents : null,
      openedOn: formatDate(appeal.createdAt),
      isOpen: appeal.closedAt === null,
    }));
  }

  /** Every appeal gets its own fund, so its money never mixes with the others. */
  async open(actor: Actor, dto: AppealDto): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({
        where: { id: dto.beneficiaryPersonId },
        include: { membership: true },
      });
      if (person.membership?.status !== 'ACTIVE') {
        throw new ConflictException(
          `An appeal can only help an active member, and ${person.fullName} is not one. For a funeral, choose the bereaved member`,
        );
      }
      const fund = await tx.fund.create({
        data: { code: `APPEAL-${(await tx.appeal.count()) + 1}`, name: dto.name, kind: 'APPEAL' },
      });
      const appeal = await tx.appeal.create({
        data: {
          fundId: fund.id,
          kind: dto.kind,
          beneficiaryId: person.membership.id,
          description: dto.description,
          targetCents: dto.targetCents,
          createdById: actor.userId,
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'appeal',
        entityId: appeal.id,
        summary: `Opened the appeal "${dto.name}" with a target of ${money(dto.targetCents)}`,
        new: { ...dto },
      });
      return { id: appeal.id };
    });
  }

  async update(actor: Actor, id: string, dto: AppealFieldsDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const appeal = await tx.appeal.findUniqueOrThrow({ where: { id }, include: { fund: true } });
      if (appeal.closedAt) throw new ConflictException('This appeal has closed');
      await tx.fund.update({ where: { id: appeal.fundId }, data: { name: dto.name } });
      await tx.appeal.update({ where: { id }, data: { description: dto.description, targetCents: dto.targetCents } });
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'appeal',
        entityId: id,
        summary: `Changed the appeal "${dto.name}"`,
        old: { name: appeal.fund.name, description: appeal.description, targetCents: cents(appeal.targetCents) },
        new: { ...dto },
      });
    });
  }

  async close(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const appeal = await tx.appeal.update({
        where: { id, closedAt: null },
        data: { closedAt: new Date() },
        include: { fund: true },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'appeal',
        entityId: id,
        summary: `Closed the appeal "${appeal.fund.name}"`,
      });
    });
  }
}
