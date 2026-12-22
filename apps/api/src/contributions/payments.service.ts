import type { IncomeView, Page, PaymentListItem, PaymentMethod, PaymentView, ReversalBrief } from '@family/shared';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole, PAYMENT_VIEWERS } from '../common/actor.js';
import { formatDate, parseDate } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import type { Prisma, Reversal } from '../generated/prisma/client.js';
import { ChargesService } from '../money/charges.service.js';
import { cents, FundsService, fundView, money } from '../money/funds.service.js';
import type { IncomeDto, PaymentDto } from './contributions.dto.js';
import { ContributionsService } from './contributions.service.js';

const withDetails = {
  payer: true,
  recordedBy: true,
  allocations: { include: { membership: { include: { person: true } }, fund: true } },
  reversals: { where: { status: { not: 'REJECTED' } } },
} satisfies Prisma.PaymentInclude;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof withDetails }>;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly charges: ChargesService,
    private readonly contributions: ContributionsService,
    private readonly audit: AuditService,
  ) {}

  async record(actor: Actor, dto: PaymentDto): Promise<{ id: string }> {
    return this.prisma.$transaction((tx) => this.recordIn(tx, actor, dto));
  }

  /**
   * Posts a payment, its split and its ledger entries together. An automatic
   * M-Pesa import would call this too, with its own `source`.
   */
  async recordIn(tx: Tx, actor: Actor, dto: PaymentDto, source = 'MANUAL'): Promise<{ id: string }> {
    if (dto.id && (await tx.payment.count({ where: { id: dto.id, recordedById: actor.userId } })) > 0) return { id: dto.id };
    const split = dto.lines.reduce((sum, line) => sum + line.amountCents, 0);
    if (split !== dto.amountCents) {
      throw new BadRequestException(`The parts add up to ${money(split)}, but ${money(dto.amountCents)} was paid`);
    }
    const reference = cleanReference(dto.method, dto.reference);
    if (reference) {
      const used = await tx.payment.findFirst({ where: { method: dto.method, reference, reversedAt: null } });
      if (used) throw new ConflictException(`${reference} was already recorded, on receipt ${used.receiptNo}`);
    }
    if (dto.payerPersonId && dto.payerName) throw new BadRequestException('Choose the payer or type a name, not both');

    // So that someone registered a moment ago already has their charges.
    await this.charges.bringUpToDate(tx);
    const seen = new Set<string>();
    const allocations = [];
    for (const line of dto.lines) {
      const key = `${line.personId}:${line.fundId}`;
      if (seen.has(key)) throw new BadRequestException('The same member and fund are listed twice. Add the amounts together');
      seen.add(key);
      const membershipId = await this.requireMayContribute(tx, line);
      allocations.push({ membershipId, fundId: line.fundId, amountCents: line.amountCents });
    }

    const paidOn = parseDate(dto.paidOn);
    const receiptNo = `R-${String(await nextNumber(tx, 'receipt_no')).padStart(5, '0')}`;
    const { id } = await tx.payment.create({
      data: {
        ...(dto.id && { id: dto.id }),
        receiptNo,
        paidOn,
        amountCents: dto.amountCents,
        method: dto.method,
        reference,
        source,
        payerPersonId: dto.payerPersonId ?? null,
        payerName: dto.payerName ?? null,
        note: dto.note ?? null,
        recordedById: actor.userId,
      },
    });
    await tx.paymentAllocation.createMany({ data: allocations.map((allocation) => ({ ...allocation, paymentId: id })) });
    for (const [fundId, amountCents] of totals(allocations)) {
      await this.funds.post(tx, fundId, paidOn, 'CONTRIBUTION', amountCents, { paymentId: id });
    }
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'payment',
      entityId: id,
      summary: `Recorded ${money(dto.amountCents)} on receipt ${receiptNo}`,
      new: { paidOn: dto.paidOn, amountCents: dto.amountCents, method: dto.method, reference, source, split: allocations },
    });
    return { id };
  }

  async list(search: string | undefined, page: number): Promise<Page<PaymentListItem>> {
    const pageSize = 50;
    const contains = search && { contains: search, mode: 'insensitive' as const };
    const where: Prisma.PaymentWhereInput = contains
      ? {
          OR: [
            { receiptNo: contains },
            { reference: contains },
            { payerName: contains },
            { payer: { fullName: contains } },
            { allocations: { some: { membership: { OR: [{ memberNo: contains }, { person: { fullName: contains } }] } } } },
          ],
        }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        include: withDetails,
        orderBy: [{ paidOn: 'desc' }, { receiptNo: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page, pageSize, items: rows.map(listItem) };
  }

  /** The receipt. A member sees it if they paid, or the part that is for them or their young children. */
  async view(actor: Actor, id: string): Promise<PaymentView> {
    const [family, payment] = await Promise.all([
      this.family.snapshot(),
      this.prisma.payment.findUnique({ where: { id }, include: withDetails }),
    ]);
    if (!payment) throw new NotFoundException('There is no such receipt');
    const seesAll = hasRole(actor, ...PAYMENT_VIEWERS) || (actor.personId !== null && payment.payerPersonId === actor.personId);
    const lines = payment.allocations.filter((line) => seesAll || family.isOwnOrMinorChild(actor, line.membership.personId));
    if (lines.length === 0) throw new NotFoundException('There is no such receipt');
    const isPartial = lines.length < payment.allocations.length;
    return {
      ...listItem({ ...payment, allocations: lines }),
      ...(isPartial && { amountCents: lines.reduce((sum, line) => sum + cents(line.amountCents), 0) }),
      note: seesAll ? payment.note : null,
      recordedBy: payment.recordedBy.displayName,
      recordedAt: payment.createdAt.toISOString(),
      lines: lines.map((line) => ({
        person: family.brief(actor, line.membership.personId),
        fund: fundView(line.fund),
        amountCents: cents(line.amountCents),
      })),
      isPartial,
      reversal: reversalBrief(payment.reversals),
      canReverse: hasRole(actor, 'TREASURER') && !payment.reversedAt && payment.reversals.length === 0,
    };
  }

  // Other income ------------------------------------------------------------

  async addIncome(actor: Actor, dto: IncomeDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const fund = await tx.fund.findUniqueOrThrow({ where: { id: dto.fundId } });
      if (fund.kind === 'APPEAL') {
        throw new ConflictException('Record money for an appeal as a payment, so that it is credited to a member');
      }
      if (dto.kind === 'OPENING_BALANCE') {
        const existing = await tx.otherIncome.count({
          where: { fundId: fund.id, kind: 'OPENING_BALANCE', reversedAt: null },
        });
        if (existing > 0) throw new ConflictException(`The ${fund.name} already has an opening balance`);
      }
      const receivedOn = parseDate(dto.receivedOn);
      const { id } = await tx.otherIncome.create({
        data: { ...dto, receivedOn, recordedById: actor.userId },
      });
      await this.funds.post(tx, fund.id, receivedOn, 'INCOME', dto.amountCents, { incomeId: id });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'income',
        entityId: id,
        summary: `Recorded ${money(dto.amountCents)} of other income in the ${fund.name}`,
        new: { ...dto },
      });
    });
  }

  async income(): Promise<IncomeView[]> {
    const rows = await this.prisma.otherIncome.findMany({
      include: { fund: true, recordedBy: true, reversals: { where: { status: { not: 'REJECTED' } } } },
      orderBy: [{ receivedOn: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    return rows.map((row) => ({
      id: row.id,
      fund: fundView(row.fund),
      kind: row.kind,
      amountCents: cents(row.amountCents),
      receivedOn: formatDate(row.receivedOn),
      description: row.description,
      recordedBy: row.recordedBy.displayName,
      isReversed: row.reversedAt !== null,
      reversal: reversalBrief(row.reversals),
    }));
  }

  /** Only members contribute. Someone no longer active may still clear what they owed. */
  private async requireMayContribute(tx: Tx, line: PaymentDto['lines'][number]): Promise<string> {
    const [person, fund] = await Promise.all([
      tx.person.findUniqueOrThrow({ where: { id: line.personId }, include: { membership: true } }),
      tx.fund.findUniqueOrThrow({ where: { id: line.fundId }, include: { appeal: true } }),
    ]);
    const { membership } = person;
    if (!membership) {
      throw new ConflictException(
        `${person.fullName} is not a registered member, so money cannot be credited to them. Record them as the payer, and choose the member it is for`,
      );
    }
    if (fund.appeal?.closedAt) throw new ConflictException(`The appeal "${fund.name}" has closed`);
    if (membership.status !== 'ACTIVE') {
      const state = person.isDeceased ? 'has died' : `has a membership that is ${membership.status.toLowerCase()}`;
      const owed = fund.appeal ? 0 : await this.contributions.owedIn(tx, membership.id, fund.id);
      if (line.amountCents > owed) {
        throw new ConflictException(
          `${person.fullName} ${state}, so only money already owed can be paid. For the ${fund.name} that is ${money(owed)}`,
        );
      }
    }
    return membership.id;
  }
}

export function reversalBrief(reversals: Reversal[]): ReversalBrief | null {
  const reversal = reversals[0];
  return reversal ? { id: reversal.id, refNo: reversal.refNo, reason: reversal.reason, status: reversal.status } : null;
}

export function cleanReference(method: PaymentMethod, typed: string | null | undefined): string | null {
  const reference = typed?.replace(/\s+/g, '').toUpperCase() || null;
  if (method === 'MPESA' && !/^[A-Z0-9]{8,12}$/.test(reference ?? '')) {
    throw new BadRequestException('Enter the M-Pesa code from the message, such as SLK4H7R2TQ');
  }
  if (method === 'BANK' && !reference) throw new BadRequestException('Enter the bank reference');
  return reference;
}

function totals(allocations: { fundId: string; amountCents: number }[]): Map<string, number> {
  const sums = new Map<string, number>();
  for (const { fundId, amountCents } of allocations) sums.set(fundId, (sums.get(fundId) ?? 0) + amountCents);
  return sums;
}

function listItem(payment: Pick<PaymentRow, Exclude<keyof PaymentRow, 'recordedBy' | 'reversals'>>): PaymentListItem {
  const members = [...new Set(payment.allocations.map((line) => line.membership.person.fullName))];
  return {
    id: payment.id,
    receiptNo: payment.receiptNo,
    paidOn: formatDate(payment.paidOn),
    amountCents: cents(payment.amountCents),
    method: payment.method,
    reference: payment.reference,
    payer: payment.payer?.fullName ?? payment.payerName ?? members[0]!,
    members,
    isReversed: payment.reversedAt !== null,
  };
}
