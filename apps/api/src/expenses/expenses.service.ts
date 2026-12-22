import type { ExpenseListItem, ExpenseView, Page } from '@family/shared';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole } from '../common/actor.js';
import { formatDate, formatOptional, parseDate } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { cleanReference, reversalBrief } from '../contributions/payments.service.js';
import { FamilyService } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import type { Expense, ExpenseCategory, Fund, Prisma } from '../generated/prisma/client.js';
import { cents, FundsService, fundView, money } from '../money/funds.service.js';
import type { ExpenseDto, ExpenseQuery, PayExpenseDto } from './expenses.dto.js';
import { approvalView, lapsedMembership, RequestsService } from './requests.service.js';

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly requests: RequestsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ExpenseQuery): Promise<Page<ExpenseListItem>> {
    const pageSize = 50;
    const contains = query.search && { contains: query.search, mode: 'insensitive' as const };
    const where: Prisma.ExpenseWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.fundId && { fundId: query.fundId }),
      ...(contains && { OR: [{ refNo: contains }, { payeeName: contains }, { description: contains }] }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.expense.count({ where }),
      this.prisma.expense.findMany({
        where,
        include: { category: true, fund: true },
        orderBy: [{ expenseOn: 'desc' }, { refNo: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page: query.page, pageSize, items: rows.map(listItem) };
  }

  async view(actor: Actor, id: string): Promise<ExpenseView> {
    const row = await this.prisma.expense.findUnique({
      where: { id },
      include: {
        category: true,
        fund: true,
        beneficiary: true,
        requestedBy: true,
        paidBy: true,
        approvals: { include: { user: true }, orderBy: { createdAt: 'asc' } },
        reversals: { where: { status: { not: 'REJECTED' } } },
      },
    });
    if (!row) throw new NotFoundException('There is no such expense');
    const treasurer = hasRole(actor, 'TREASURER');
    const own = treasurer && row.requestedById === actor.userId;
    const current = row.approvals.filter((approval) => approval.round === row.round);
    const approvedIt = current.some((approval) => approval.userId === actor.userId);
    const cannotPay =
      treasurer && row.status === 'APPROVED' && approvedIt ? 'You approved this, so another treasurer has to pay it' : null;
    return {
      ...listItem(row),
      categoryId: row.categoryId,
      payee: row.payeePersonId ? (await this.family.snapshot()).brief(actor, row.payeePersonId) : null,
      beneficiary: row.beneficiary ? (await this.family.snapshot()).brief(actor, row.beneficiary.personId) : null,
      description: row.description,
      hasReceipt: row.receiptFileId !== null,
      request: row.submittedAt && row.status !== 'DRAFT' ? await this.requests.expenseRequest(actor, id) : null,
      earlierApprovals: row.approvals.filter((approval) => approval.round < row.round).map(approvalView),
      requestedBy: row.requestedBy.displayName,
      paidOn: formatOptional(row.paidOn),
      paidMethod: row.paidMethod,
      paidReference: row.paidReference,
      paidBy: row.paidBy?.displayName ?? null,
      reversal: reversalBrief(row.reversals),
      can: {
        edit: own && row.status !== 'PAID',
        submit: own && row.status === 'DRAFT',
        discard: own && row.status === 'DRAFT' && row.submittedAt === null,
        pay: treasurer && row.status === 'APPROVED' && !cannotPay,
        attach: treasurer && (row.status !== 'PAID' || row.receiptFileId === null),
        reverse: treasurer && row.status === 'PAID' && row.reversals.length === 0,
      },
      cannotPay,
    };
  }

  async create(actor: Actor, dto: ExpenseDto): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const category = await this.activeCategory(tx, dto.categoryId);
      const refNo = `E-${String(await nextNumber(tx, 'expense_no')).padStart(4, '0')}`;
      const { id } = await tx.expense.create({ data: { refNo, ...(await this.columns(tx, dto)), requestedById: actor.userId } });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'expense',
        entityId: id,
        summary: `Drafted expense ${refNo}, ${money(dto.amountCents)} to ${dto.payeeName}`,
        new: { ...dto, category: category.name },
      });
      return { id };
    });
  }

  /** Changing an expense after it was submitted cancels its approvals. */
  async update(actor: Actor, id: string, dto: ExpenseDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockOwn(tx, actor, id);
      if (before.status === 'PAID') throw new ConflictException('This has been paid, so it cannot be changed. Reverse it instead');
      if (dto.categoryId !== before.categoryId) await this.activeCategory(tx, dto.categoryId);
      const wasSubmitted = before.status !== 'DRAFT';
      await tx.expense.update({
        where: { id },
        data: { ...(await this.columns(tx, dto)), status: 'DRAFT', round: before.round + (wasSubmitted ? 1 : 0) },
      });
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'expense',
        entityId: id,
        summary: `Changed expense ${before.refNo}${wasSubmitted ? ', which cancelled its approvals' : ''}`,
        old: {
          ...before,
          beneficiaryPersonId: before.beneficiary?.personId ?? null,
          amountCents: cents(before.amountCents),
          expenseOn: formatDate(before.expenseOn),
        },
        new: { ...dto, status: 'DRAFT' },
      });
    });
  }

  async submit(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const expense = await this.lockOwn(tx, actor, id);
      if (expense.status !== 'DRAFT') throw new ConflictException('This has already been submitted');
      await this.requireActiveBeneficiary(tx, expense);
      await this.funds.requireAvailable(tx, expense.fundId, cents(expense.amountCents));
      await tx.expense.update({
        where: { id },
        data: { status: 'SUBMITTED', submittedAt: new Date(), approvalsNeeded: await this.requests.approvalsNeeded(tx) },
      });
      await this.audit.record(tx, actor, {
        action: 'SUBMIT',
        entity: 'expense',
        entityId: id,
        summary: `Submitted expense ${expense.refNo} for approval`,
      });
    });
  }

  /** Only for a draft that was never submitted. */
  async discard(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const expense = await this.lockOwn(tx, actor, id);
      if (expense.submittedAt) throw new ConflictException('This was submitted before, so it has to be kept');
      await tx.expense.delete({ where: { id } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'expense',
        entityId: id,
        summary: `Discarded the draft expense ${expense.refNo}`,
        old: { payeeName: expense.payeeName, amountCents: cents(expense.amountCents), description: expense.description },
      });
    });
  }

  async pay(actor: Actor, id: string, dto: PayExpenseDto): Promise<void> {
    const reference = cleanReference(dto.method, dto.reference);
    await this.prisma.$transaction(async (tx) => {
      const expense = await lockExpense(tx, id);
      if (expense.status !== 'APPROVED') throw new ConflictException('Only an approved expense can be paid');
      const approved = await tx.approval.count({
        where: { expenseId: id, round: expense.round, userId: actor.userId, decision: 'APPROVE' },
      });
      if (approved > 0) throw new ForbiddenException('You approved this, so another treasurer has to pay it');
      await this.requireActiveBeneficiary(tx, expense);
      const amount = cents(expense.amountCents);
      await this.funds.requireAvailable(tx, expense.fundId, amount, amount);
      const paidOn = parseDate(dto.paidOn);
      await tx.expense.update({
        where: { id },
        data: { status: 'PAID', paidOn, paidMethod: dto.method, paidReference: reference, paidById: actor.userId },
      });
      await this.funds.post(tx, expense.fundId, paidOn, 'EXPENSE', -amount, { expenseId: id });
      await this.audit.record(tx, actor, {
        action: 'PAY',
        entity: 'expense',
        entityId: id,
        summary: `Paid expense ${expense.refNo}, ${money(amount)} to ${expense.payeeName}`,
        new: { paidOn: dto.paidOn, method: dto.method, reference },
      });
    });
  }

  // Receipts -----------------------------------------------------------------

  async attachReceipt(actor: Actor, id: string, upload: Buffer): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const expense = await lockExpense(tx, id);
      if (expense.status === 'PAID' && expense.receiptFileId) {
        throw new ConflictException('This has been paid and its receipt cannot be replaced');
      }
      const receiptFileId = await this.files.saveDocument(tx, actor, upload, 'FINANCE');
      await tx.expense.update({ where: { id }, data: { receiptFileId } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'expense',
        entityId: id,
        summary: `Attached a receipt to expense ${expense.refNo}`,
        old: { receiptFileId: expense.receiptFileId },
        new: { receiptFileId },
      });
    });
  }

  async receipt(id: string) {
    const expense = await this.prisma.expense.findUnique({ where: { id }, include: { receipt: true } });
    if (!expense?.receipt) throw new NotFoundException('There is no receipt for this expense');
    return { mimeType: expense.receipt.mimeType, stream: this.files.openDocument(expense.receipt.storageKey) };
  }

  // Checks -------------------------------------------------------------------

  private async lockOwn(tx: Tx, actor: Actor, id: string): Promise<LockedExpense> {
    const expense = await lockExpense(tx, id);
    if (expense.requestedById !== actor.userId) throw new ForbiddenException('Only the person who entered this expense can do that');
    return expense;
  }

  private async activeCategory(tx: Tx, id: string): Promise<ExpenseCategory> {
    const category = await tx.expenseCategory.findUniqueOrThrow({ where: { id } });
    if (!category.isActive) throw new ConflictException(`The category "${category.name}" is no longer used`);
    return category;
  }

  private async requireActiveBeneficiary(tx: Tx, { fundId, beneficiary }: LockedExpense) {
    const paysFrom = await tx.fund.findUniqueOrThrow({
      where: { id: fundId },
      include: { appeal: { include: { beneficiary: { include: { person: true } } } } },
    });
    const lapsed = lapsedMembership({ kind: 'expense', paysFrom, beneficiary });
    if (lapsed) throw new ConflictException(lapsed);
  }

  private async columns(tx: Tx, { beneficiaryPersonId, ...dto }: ExpenseDto) {
    const beneficiary = beneficiaryPersonId
      ? await tx.membership.findUnique({ where: { personId: beneficiaryPersonId } })
      : null;
    if (beneficiaryPersonId && beneficiary?.status !== 'ACTIVE') {
      throw new ConflictException('Only active members can receive support. Choose an active member');
    }
    return {
      ...dto,
      expenseOn: parseDate(dto.expenseOn),
      payeePersonId: dto.payeePersonId ?? null,
      beneficiaryId: beneficiary?.id ?? null,
    };
  }
}

const withBeneficiary = { beneficiary: { include: { person: true } } } as const;
type LockedExpense = Prisma.ExpenseGetPayload<{ include: typeof withBeneficiary }>;

async function lockExpense(tx: Tx, id: string): Promise<LockedExpense> {
  await tx.$queryRaw`SELECT 1 FROM expenses WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.expense.findUniqueOrThrow({ where: { id }, include: withBeneficiary });
}

function listItem(row: Expense & { category: ExpenseCategory; fund: Fund }): ExpenseListItem {
  return {
    id: row.id,
    refNo: row.refNo,
    expenseOn: formatDate(row.expenseOn),
    category: row.category.name,
    fund: fundView(row.fund),
    payeeName: row.payeeName,
    amountCents: cents(row.amountCents),
    status: row.status,
    isReversed: row.reversedAt !== null,
  };
}
