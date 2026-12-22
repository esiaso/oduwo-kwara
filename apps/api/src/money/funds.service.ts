import { type FundBalance, type FundView, type LedgerKind, type LedgerPage, MAX_CENTS } from '@family/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { formatDate } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { Fund, Prisma } from '../generated/prisma/client.js';

type Source = Pick<
  Prisma.LedgerEntryUncheckedCreateInput,
  'paymentId' | 'incomeId' | 'expenseId' | 'transferId' | 'reversalId' | 'disbursementId'
>;

export function fundView(fund: Fund): FundView {
  return { id: fund.id, name: fund.name, kind: fund.kind };
}

/** Amounts are well inside what JavaScript holds exactly. */
export function cents(value: bigint | null | undefined): number {
  return Number(value ?? 0n);
}

/** For messages, such as "KES 1,500.00". Screens format amounts themselves. */
export function money(amountCents: number): string {
  return `KES ${(amountCents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

@Injectable()
export class FundsService {
  constructor(private readonly prisma: PrismaService) {}

  async byKind(kind: 'GENERAL' | 'EDUCATION', db: Tx = this.prisma): Promise<Fund> {
    return db.fund.findUniqueOrThrow({ where: { code: kind } });
  }

  async balances(db: Tx = this.prisma): Promise<FundBalance[]> {
    const [funds, held, promised] = await Promise.all([
      db.fund.findMany({ include: { appeal: true }, orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }] }),
      db.ledgerEntry.groupBy({ by: ['fundId'], _sum: { amountCents: true } }),
      this.committed(db),
    ]);
    const balance = new Map(held.map((row) => [row.fundId, cents(row._sum.amountCents)]));
    return funds.map((fund) => {
      const balanceCents = balance.get(fund.id) ?? 0;
      const committedCents = promised.get(fund.id) ?? 0;
      return {
        ...fundView(fund),
        balanceCents,
        committedCents,
        availableCents: balanceCents - committedCents,
        isOpen: !fund.appeal?.closedAt,
      };
    });
  }

  /**
   * Checks that a fund can afford something, holding the fund until the
   * transaction ends so that two payments cannot both use the same money.
   */
  async requireAvailable(tx: Tx, fundId: string, amountCents: number, alreadyCommittedCents = 0): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM funds WHERE id = ${fundId}::uuid FOR UPDATE`;
    const fund = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
    const shortfall = await this.shortfall(tx, fund, amountCents, alreadyCommittedCents);
    if (shortfall) throw new ConflictException(shortfall);
  }

  /** What to tell someone when a fund cannot afford this, or null if it can. */
  async shortfall(db: Tx, fund: Fund, amountCents: number, alreadyCommittedCents = 0): Promise<string | null> {
    const [held, promised] = await Promise.all([
      db.ledgerEntry.aggregate({ where: { fundId: fund.id }, _sum: { amountCents: true } }),
      this.committed(db),
    ]);
    const available = cents(held._sum.amountCents) - (promised.get(fund.id) ?? 0) + alreadyCommittedCents;
    if (amountCents <= available) return null;
    return `The ${fund.name} has ${money(available)} available, which is not enough for ${money(amountCents)}`;
  }

  /** Agreed but not yet paid, for each fund: approved expenses, and what is left of approved bursaries. */
  private async committed(db: Tx): Promise<Map<string, number>> {
    const [expenses, awards, paid, education] = await Promise.all([
      db.expense.groupBy({ by: ['fundId'], where: { status: 'APPROVED' }, _sum: { amountCents: true } }),
      db.bursaryApplication.aggregate({ where: { status: 'APPROVED' }, _sum: { awardCents: true } }),
      db.bursaryDisbursement.aggregate({
        where: { reversedAt: null, application: { status: 'APPROVED' } },
        _sum: { amountCents: true },
      }),
      this.byKind('EDUCATION', db),
    ]);
    const totals = new Map(expenses.map((row) => [row.fundId, cents(row._sum.amountCents)]));
    const bursaries = cents(awards._sum.awardCents) - cents(paid._sum.amountCents);
    return totals.set(education.id, (totals.get(education.id) ?? 0) + bursaries);
  }

  /** Adds one movement of money. Entries are never changed afterwards. */
  async post(tx: Tx, fundId: string, on: Date, kind: LedgerKind, amountCents: number, source: Source): Promise<void> {
    if (!Number.isSafeInteger(amountCents) || Math.abs(amountCents) > MAX_CENTS) throw new Error('Bad ledger amount');
    await tx.ledgerEntry.create({ data: { fundId, entryOn: on, kind, amountCents, ...source } });
  }

  async ledger(fundId: string, page: number): Promise<LedgerPage> {
    const pageSize = 50;
    const fund = (await this.balances()).find((entry) => entry.id === fundId);
    if (!fund) throw new NotFoundException('There is no such fund');
    const where = { fundId };
    const [total, entries] = await Promise.all([
      this.prisma.ledgerEntry.count({ where }),
      this.prisma.ledgerEntry.findMany({
        where,
        orderBy: [{ entryOn: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          payment: true,
          income: true,
          expense: true,
          transfer: true,
          reversal: true,
          disbursement: { include: { application: true } },
        },
      }),
    ]);
    return {
      fund,
      total,
      page,
      pageSize,
      items: entries.map((entry) => {
        const { payment, income, expense, transfer, disbursement, reversal } = entry;
        const [description, href] = payment
          ? [`Contribution, receipt ${payment.receiptNo}`, `/money/payments/${payment.id}`]
          : income
            ? [income.description, null]
            : expense
              ? [`${expense.refNo}: ${expense.description}`, `/money/expenses/${expense.id}`]
              : transfer
                ? [`${transfer.refNo}: ${transfer.reason}`, '/money/transfers']
                : disbursement
                  ? [`${disbursement.refNo}: bursary ${disbursement.application.refNo}`, `/bursaries/${disbursement.applicationId}`]
                  : [`${reversal!.refNo}: ${reversal!.reason}`, '/money/transfers'];
        return {
          id: entry.id,
          on: formatDate(entry.entryOn),
          kind: entry.kind,
          description,
          amountCents: cents(entry.amountCents),
          href,
        };
      }),
    };
  }
}
