import type {
  ContributionRow,
  ContributionState,
  ContributionStatusPage,
  ExemptionReason,
  ExemptionView,
  FundStanding,
  MemberStatement,
  Owing,
  StatementLine,
} from '@family/shared';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole, PAYMENT_VIEWERS } from '../common/actor.js';
import { formatDate, today } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import type { Fund } from '../generated/prisma/client.js';
import { ChargesService } from '../money/charges.service.js';
import { periodsOf, yearEnd } from '../money/financial-year.js';
import { cents, fundView } from '../money/funds.service.js';
import type { ExemptionDto, StatusQuery } from './contributions.dto.js';
import { type ChargeLine, notChargedReason, overdue, type Settlement, settle, stateFor } from './standing.js';

const REASONS: Record<ExemptionReason, string> = {
  IN_SCHOOL: 'In school',
  HARDSHIP: 'Hardship',
  OTHER: 'Excused',
};

interface MemberAccount {
  membershipId: string;
  personId: string;
  events: { toStatus: 'ACTIVE' | 'SUSPENDED' | 'ENDED'; effectiveOn: Date }[];
  settlement: (fundId: string) => Settlement;
}

@Injectable()
export class ContributionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly charges: ChargesService,
    private readonly audit: AuditService,
  ) {}

  // Standing ----------------------------------------------------------------

  async status(actor: Actor, query: StatusQuery): Promise<ContributionStatusPage> {
    const pageSize = 50;
    const rows = await this.standings(actor, query);
    const field = query.fund === 'EDUCATION' ? 'education' : 'general';
    const counts: Record<ContributionState, number> = { PAID: 0, PART: 0, UNPAID: 0, EXEMPT: 0 };
    for (const row of rows) counts[row[field].state] += 1;
    const shown = query.state ? rows.filter((row) => row[field].state === query.state) : rows;
    return {
      total: shown.length,
      page: query.page,
      pageSize,
      items: shown.slice((query.page - 1) * pageSize, query.page * pageSize),
      counts,
      dueCents: rows.reduce((sum, row) => sum + row[field].dueCents, 0),
      paidCents: rows.reduce((sum, row) => sum + row[field].paidCents, 0),
    };
  }

  /** How every member stands for one year, in order of name. */
  async standings(
    actor: Actor,
    query: { year: number; branch?: string; generation?: number; search?: string | null },
  ): Promise<ContributionRow[]> {
    const [family, accounts, funds, start, rules] = await Promise.all([
      this.family.snapshot(),
      this.accounts(this.prisma),
      this.mainFunds(this.prisma),
      this.charges.yearStart(),
      this.prisma.contributionRule.findMany({ where: { year: query.year } }),
    ]);
    const now = today();
    const lastDay = yearEnd(query.year, start);

    const standing = (account: MemberAccount, fund: Fund): FundStanding => {
      const result = stateFor(account.settlement(fund.id), query.year);
      if (result.state !== 'EXEMPT' || result.reason) return result;
      const rule = rules.find((entry) => entry.fundId === fund.id);
      const first = rule && periodsOf(rule)[0]!;
      const history = { ...family.get(account.personId), events: account.events };
      return { ...result, reason: rule && first ? notChargedReason(history, rule, first, now) : 'Nothing asked for' };
    };

    const rows: ContributionRow[] = [];
    for (const account of accounts.values()) {
      const person = family.get(account.personId);
      const position = family.position(person.id);
      const settled = funds.map((fund) => account.settlement(fund.id));
      const charged = settled.some((entry) => entry.charges.some((charge) => charge.year === query.year));
      // Someone who left before the year, or joined after it, does not belong on its list.
      const belongs = account.events[0]!.effectiveOn <= lastDay && person.membership!.status !== 'ENDED';
      if (!charged && !belongs) continue;
      if (query.branch && !position.branchIds.includes(query.branch)) continue;
      if (query.generation && position.generation !== query.generation) continue;
      if (query.search && !matches(query.search, person.fullName, person.membership!.memberNo)) continue;
      rows.push({
        person: family.brief(actor, person.id),
        general: standing(account, funds[0]!),
        education: standing(account, funds[1]!),
        overdueCents: settled.reduce((sum, entry) => sum + overdue(entry, now), 0),
      });
    }
    return rows.sort((a, b) => a.person.fullName.localeCompare(b.person.fullName));
  }

  /** What one member owes now, shown while a payment is being recorded. */
  async owing(actor: Actor, personId: string): Promise<Owing> {
    const [family, funds] = await Promise.all([this.family.snapshot(), this.mainFunds(this.prisma)]);
    const account = await this.accountOf(this.prisma, family, personId);
    return {
      person: family.brief(actor, personId),
      funds: funds.map((fund) => {
        const { owedCents, creditCents } = account.settlement(fund.id);
        return { fund: fundView(fund), owedCents, creditCents };
      }),
    };
  }

  async statement(actor: Actor, personId: string): Promise<MemberStatement> {
    const family = await this.family.snapshot();
    const person = family.get(personId);
    if (!hasRole(actor, ...PAYMENT_VIEWERS) && !family.isOwnOrMinorChild(actor, personId)) {
      throw new ForbiddenException('You can only see your own statement and your young children’s');
    }
    if (!person.membership) throw new NotFoundException(`${person.fullName} is not a registered member`);
    const [account, funds, allocations] = await Promise.all([
      this.accountOf(this.prisma, family, personId),
      this.mainFunds(this.prisma),
      this.prisma.paymentAllocation.findMany({
        where: { membership: { personId } },
        include: { fund: true, payment: { include: { reversals: { where: { status: 'APPROVED' } } } } },
        orderBy: { payment: { paidOn: 'asc' } },
      }),
    ]);

    return {
      person: family.brief(actor, personId),
      funds: funds.map((fund) => {
        const settlement = account.settlement(fund.id);
        const lines: Omit<StatementLine, 'balanceCents'>[] = settlement.charges.map((charge) => ({
          on: formatDate(charge.dueOn),
          label: `Due for ${charge.year}`,
          chargedCents: charge.amountCents,
          paidCents: null,
          exempt: charge.exempt,
          paymentId: null,
        }));
        for (const { payment, amountCents, fundId } of allocations) {
          if (fundId !== fund.id) continue;
          const line = { chargedCents: null, exempt: null, paymentId: payment.id };
          const paid = cents(amountCents);
          lines.push({ ...line, on: formatDate(payment.paidOn), label: `Paid, receipt ${payment.receiptNo}`, paidCents: paid });
          if (payment.reversedAt) {
            const on = formatDate(payment.reversedAt);
            lines.push({ ...line, on, label: `Receipt ${payment.receiptNo} reversed`, paidCents: -paid });
          }
        }
        lines.sort((a, b) => a.on.localeCompare(b.on));
        let balance = 0;
        return {
          fund: fundView(fund),
          owedCents: settlement.owedCents,
          overdueCents: overdue(settlement, today()),
          creditCents: settlement.creditCents,
          lines: lines.map((line) => {
            balance += (line.exempt ? 0 : (line.chargedCents ?? 0)) - (line.paidCents ?? 0);
            return { ...line, balanceCents: balance };
          }),
        };
      }),
      appeals: allocations
        .filter(({ fund, payment }) => fund.kind === 'APPEAL' && !payment.reversedAt)
        .map(({ fund, payment, amountCents }) => ({
          name: fund.name,
          on: formatDate(payment.paidOn),
          amountCents: cents(amountCents),
          paymentId: payment.id,
        })),
    };
  }

  /** How much of a fund's charges one member still owes. */
  async owedIn(tx: Tx, membershipId: string, fundId: string): Promise<number> {
    const account = (await this.accounts(tx, membershipId)).get(membershipId);
    return account?.settlement(fundId).owedCents ?? 0;
  }

  /** Contributions that are past their due date, for each of these people who is a member. */
  async overdueOf(personIds: string[]): Promise<Map<string, number>> {
    const members = await this.prisma.membership.findMany({ where: { personId: { in: personIds } } });
    const funds = await this.mainFunds(this.prisma);
    const totals = await Promise.all(
      members.map(async ({ id, personId }) => {
        const account = (await this.accounts(this.prisma, id)).get(id)!;
        return [personId, funds.reduce((sum, fund) => sum + overdue(account.settlement(fund.id), today()), 0)] as const;
      }),
    );
    return new Map(totals);
  }

  /** For each member with something unpaid: what is late, and the next amount due between two days. */
  async unpaid(from: Date, until: Date): Promise<Map<string, { lateCents: number; soon: { dueOn: Date; amountCents: number } | null }>> {
    const [accounts, funds] = await Promise.all([this.accounts(this.prisma), this.mainFunds(this.prisma)]);
    const result = new Map<string, { lateCents: number; soon: { dueOn: Date; amountCents: number } | null }>();
    for (const account of accounts.values()) {
      const settled = funds.map((fund) => account.settlement(fund.id));
      const lateCents = settled.reduce((sum, entry) => sum + overdue(entry, from), 0);
      const open = settled
        .flatMap((entry) => entry.charges)
        .filter((charge) => !charge.exempt && charge.paidCents < charge.amountCents && charge.dueOn >= from && charge.dueOn <= until)
        .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
      const dueOn = open[0]?.dueOn;
      const amountCents = open
        .filter((charge) => charge.dueOn.getTime() === dueOn?.getTime())
        .reduce((sum, charge) => sum + charge.amountCents - charge.paidCents, 0);
      if (lateCents > 0 || dueOn) result.set(account.personId, { lateCents, soon: dueOn ? { dueOn, amountCents } : null });
    }
    return result;
  }

  // Exemptions --------------------------------------------------------------

  async exemptions(actor: Actor, year: number): Promise<ExemptionView[]> {
    const [family, rows] = await Promise.all([
      this.family.snapshot(),
      this.prisma.exemption.findMany({
        where: { year, revokedAt: null },
        include: { membership: true, fund: true, createdBy: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    // Notes may describe hardship, so only those who manage exemptions read them.
    const canReadNotes = hasRole(actor, 'ADMIN', 'TREASURER');
    return rows.map((row) => ({
      id: row.id,
      person: family.brief(actor, row.membership.personId),
      year: row.year,
      fund: row.fund && fundView(row.fund),
      reason: row.reason,
      note: canReadNotes ? row.note : null,
      createdBy: row.createdBy.displayName,
    }));
  }

  async addExemption(actor: Actor, dto: ExemptionDto): Promise<void> {
    if (actor.personId === dto.personId) throw new ForbiddenException('You cannot excuse yourself. Ask someone else to do it');
    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.membership.findUnique({ where: { personId: dto.personId }, include: { person: true } });
      if (!membership) throw new ConflictException('Only registered members are charged, so there is nothing to excuse');
      if (dto.fundId) {
        const fund = await tx.fund.findUniqueOrThrow({ where: { id: dto.fundId } });
        if (fund.kind === 'APPEAL') throw new ConflictException('Giving to an appeal is a choice, so there is nothing to excuse');
      }
      const overlap = await tx.exemption.count({
        where: {
          membershipId: membership.id,
          year: dto.year,
          revokedAt: null,
          ...(dto.fundId && { OR: [{ fundId: null }, { fundId: dto.fundId }] }),
        },
      });
      if (overlap > 0) throw new ConflictException(`${membership.person.fullName} is already excused for ${dto.year}`);
      await tx.exemption.create({
        data: {
          membershipId: membership.id,
          year: dto.year,
          fundId: dto.fundId ?? null,
          reason: dto.reason,
          note: dto.note ?? null,
          createdById: actor.userId,
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'exemption',
        entityId: dto.personId,
        summary: `Excused ${membership.person.fullName} from contributions for ${dto.year}`,
        new: { year: dto.year, exemptionReason: dto.reason, exemptionNote: dto.note },
      });
    });
  }

  async endExemption(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const exemption = await tx.exemption.update({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: actor.userId },
        include: { membership: { include: { person: true } } },
      });
      const { person } = exemption.membership;
      if (actor.personId === person.id) throw new ForbiddenException('You cannot change your own exemption');
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'exemption',
        entityId: person.id,
        summary: `Ended ${person.fullName}'s exemption for ${exemption.year}`,
        new: { reason },
      });
    });
  }

  // Shared calculations ------------------------------------------------------

  private async mainFunds(db: Tx): Promise<[Fund, Fund]> {
    const funds = await db.fund.findMany({ where: { code: { in: ['GENERAL', 'EDUCATION'] } } });
    return [funds.find((fund) => fund.code === 'GENERAL')!, funds.find((fund) => fund.code === 'EDUCATION')!];
  }

  private async accountOf(db: Tx, family: FamilySnapshot, personId: string): Promise<MemberAccount> {
    const person = family.get(personId);
    const membership = await db.membership.findUnique({ where: { personId } });
    if (!membership) throw new NotFoundException(`${person.fullName} is not a registered member`);
    return (await this.accounts(db, membership.id)).get(membership.id)!;
  }

  /** Every member's charges, exemptions and payments, ready to be settled. */
  private async accounts(db: Tx, membershipId?: string): Promise<Map<string, MemberAccount>> {
    const only = membershipId ? { membershipId } : {};
    const [members, charges, exemptions, paid, students] = await Promise.all([
      db.membership.findMany({
        where: membershipId ? { id: membershipId } : {},
        select: {
          id: true,
          personId: true,
          events: { select: { toStatus: true, effectiveOn: true }, orderBy: [{ effectiveOn: 'asc' }, { id: 'asc' }] },
        },
      }),
      db.charge.findMany({ where: only }),
      db.exemption.findMany({ where: { ...only, revokedAt: null } }),
      db.paymentAllocation.groupBy({
        by: ['membershipId', 'fundId'],
        where: { ...only, payment: { reversedAt: null } },
        _sum: { amountCents: true },
      }),
      db.schoolRecord.findMany({
        where: { ...only, state: { in: ['IN_SCHOOL', 'COMPLETED'] } },
        select: { membershipId: true, year: true },
      }),
    ]);
    const excused = new Map(
      exemptions.map((row) => [`${row.membershipId}:${row.year}:${row.fundId ?? 'ALL'}`, REASONS[row.reason]]),
    );
    // A school record for a year excuses that year, without anyone having to enter it again.
    for (const { membershipId: id, year } of students) {
      const key = `${id}:${year}:ALL`;
      if (!excused.has(key)) excused.set(key, REASONS.IN_SCHOOL);
    }
    const lines = new Map<string, ChargeLine[]>();
    for (const charge of charges) {
      const key = `${charge.membershipId}:${charge.fundId}`;
      const exempt =
        excused.get(`${charge.membershipId}:${charge.year}:ALL`) ??
        excused.get(`${charge.membershipId}:${charge.year}:${charge.fundId}`) ??
        null;
      const line = { year: charge.year, period: charge.period, dueOn: charge.dueOn, amountCents: cents(charge.amountCents), exempt };
      const own = lines.get(key);
      if (own) own.push(line);
      else lines.set(key, [line]);
    }
    const received = new Map(paid.map((row) => [`${row.membershipId}:${row.fundId}`, cents(row._sum.amountCents)]));
    return new Map(
      members.map((member) => [
        member.id,
        {
          membershipId: member.id,
          personId: member.personId,
          events: member.events,
          settlement: (fundId) =>
            settle(lines.get(`${member.id}:${fundId}`) ?? [], received.get(`${member.id}:${fundId}`) ?? 0),
        },
      ]),
    );
  }
}

function matches(search: string, name: string, memberNo: string): boolean {
  const words = search.toLowerCase().split(/\s+/);
  const text = `${name} ${memberNo}`.toLowerCase();
  return words.every((word) => text.includes(word));
}
