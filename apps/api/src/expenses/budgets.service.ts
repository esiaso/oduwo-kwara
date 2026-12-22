import type { BudgetRow, CategoryView } from '@family/shared';
import { ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { PrismaService } from '../common/prisma.service.js';
import { ChargesService } from '../money/charges.service.js';
import { yearEnd, yearStart } from '../money/financial-year.js';
import { cents, fundView } from '../money/funds.service.js';
import type { BudgetDto, CategoryDto } from './expenses.dto.js';

@Injectable()
export class BudgetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly charges: ChargesService,
    private readonly audit: AuditService,
  ) {}

  categories(): Promise<CategoryView[]> {
    return this.prisma.expenseCategory.findMany({ orderBy: { name: 'asc' } });
  }

  async saveCategory(actor: Actor, id: string | null, dto: CategoryDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const same = await tx.expenseCategory.findFirst({ where: { name: { equals: dto.name, mode: 'insensitive' } } });
      if (same && same.id !== id) throw new ConflictException(`There is already a category called "${same.name}"`);
      const before = id ? await tx.expenseCategory.findUniqueOrThrow({ where: { id } }) : null;
      const saved = id
        ? await tx.expenseCategory.update({ where: { id }, data: { ...dto } })
        : await tx.expenseCategory.create({ data: { ...dto } });
      await this.audit.record(tx, actor, {
        action: id ? 'UPDATE' : 'CREATE',
        entity: 'category',
        entityId: saved.id,
        summary: `${id ? 'Changed' : 'Added'} the expense category "${dto.name}"`,
        old: before && { name: before.name, isActive: before.isActive },
        new: { ...dto },
      });
    });
  }

  /** Each budget beside what was spent, with any spending that had no budget. */
  async year(year: number): Promise<BudgetRow[]> {
    const start = await this.charges.yearStart();
    const within = { gte: yearStart(year, start), lte: yearEnd(year, start) };
    const [categories, funds, lines, spent, committed] = await Promise.all([
      this.categories(),
      this.prisma.fund.findMany({ where: { kind: { not: 'APPEAL' } }, orderBy: { kind: 'asc' } }),
      this.prisma.budgetLine.findMany({ where: { year } }),
      this.prisma.expense.groupBy({
        by: ['categoryId', 'fundId'],
        where: { status: 'PAID', reversedAt: null, paidOn: within },
        _sum: { amountCents: true },
      }),
      this.prisma.expense.groupBy({
        by: ['categoryId', 'fundId'],
        where: { status: 'APPROVED', expenseOn: within },
        _sum: { amountCents: true },
      }),
    ]);
    return funds.flatMap((fund) =>
      categories.flatMap((category) => {
        const own = (row: { categoryId: string; fundId: string }) => row.categoryId === category.id && row.fundId === fund.id;
        const row: BudgetRow = {
          category,
          fund: fundView(fund),
          budgetCents: cents(lines.find(own)?.amountCents),
          spentCents: cents(spent.find(own)?._sum.amountCents),
          committedCents: cents(committed.find(own)?._sum.amountCents),
        };
        return row.budgetCents + row.spentCents + row.committedCents > 0 ? [row] : [];
      }),
    );
  }

  async set(actor: Actor, dto: BudgetDto): Promise<void> {
    const { amountCents, ...key } = dto;
    await this.prisma.$transaction(async (tx) => {
      const [category, fund] = await Promise.all([
        tx.expenseCategory.findUniqueOrThrow({ where: { id: dto.categoryId } }),
        tx.fund.findUniqueOrThrow({ where: { id: dto.fundId } }),
      ]);
      if (fund.kind === 'APPEAL') throw new ConflictException('An appeal has a target instead of a budget');
      const where = { categoryId_fundId_year: { ...key } };
      const before = await tx.budgetLine.findUnique({ where });
      if (amountCents > 0) {
        await tx.budgetLine.upsert({ where, create: { ...dto }, update: { amountCents } });
      } else if (before) {
        await tx.budgetLine.delete({ where });
      }
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'budget',
        entityId: `${dto.year}`,
        summary: `Set the ${dto.year} budget for ${category.name} in the ${fund.name}`,
        old: { amountCents: cents(before?.amountCents) },
        new: { amountCents },
      });
    });
  }
}
