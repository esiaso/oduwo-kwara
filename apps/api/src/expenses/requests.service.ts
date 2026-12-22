import type { ApprovalView, ExpenseStatus, FundView, RequestKind, RequestStatus, RequestView } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole } from '../common/actor.js';
import { today } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import type { Fund, Prisma } from '../generated/prisma/client.js';
import { cents, FundsService, fundView, money } from '../money/funds.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { DecisionDto, ReversalDto, TransferDto } from './expenses.dto.js';

const approvals = { include: { user: true }, orderBy: { createdAt: 'asc' } } satisfies Prisma.ExpenseInclude['approvals'];
const fund = { include: { appeal: { include: { beneficiary: { include: { person: true } } } } } } as const;
const beneficiary = { include: { person: true } } as const;
const expenseInclude = { fund, beneficiary, requestedBy: true, category: true, approvals } satisfies Prisma.ExpenseInclude;
const transferInclude = { fromFund: fund, toFund: fund, requestedBy: true, approvals } satisfies Prisma.FundTransferInclude;
const reversalInclude = {
  requestedBy: true,
  approvals,
  payment: { include: { allocations: { include: { fund: true, membership: true } } } },
  income: { include: { fund: true } },
  expense: { include: { fund: true, beneficiary: true } },
  disbursement: { include: { application: { include: { membership: { include: { person: true } } } } } },
} satisfies Prisma.ReversalInclude;

type FundWithAppeal = Prisma.FundGetPayload<typeof fund>;
type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;
type TransferRow = Prisma.FundTransferGetPayload<{ include: typeof transferInclude }>;
type ReversalRow = Prisma.ReversalGetPayload<{ include: typeof reversalInclude }>;
type ApprovalRow = ExpenseRow['approvals'][number];

/** One shape for expenses, transfers and reversals, so that a single set of approval rules covers them all. */
interface MoneyRequest {
  kind: RequestKind;
  id: string;
  refNo: string;
  title: string;
  detail: string;
  amountCents: number;
  funds: FundView[];
  status: ExpenseStatus | RequestStatus;
  requestedById: string;
  requestedBy: string;
  requestedAt: Date;
  round: number;
  approvalsNeeded: number;
  /** Decisions on the current version only */
  approvals: ApprovalRow[];
  /** Users who recorded the payment in question */
  recorders: string[];
  /** People who gain or lose by it */
  people: string[];
  /** The fund that must be able to pay */
  paysFrom: FundWithAppeal | null;
  /** The member whose welfare it is for */
  beneficiary: Beneficiary | null;
  href: string | null;
}

type Beneficiary = Prisma.MembershipGetPayload<typeof beneficiary>;

interface Approver {
  userId: string;
  personId: string | null;
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  // Looking ------------------------------------------------------------------

  /** Everything waiting for the committee, oldest first. */
  async waiting(actor: Actor): Promise<RequestView[]> {
    const where = { status: 'SUBMITTED' as const };
    const [expenses, transfers, reversals, education] = await Promise.all([
      this.prisma.expense.findMany({ where, include: expenseInclude }),
      this.prisma.fundTransfer.findMany({ where, include: transferInclude }),
      this.prisma.reversal.findMany({ where, include: reversalInclude }),
      this.funds.byKind('EDUCATION'),
    ]);
    const requests = [...expenses.map(fromExpense), ...transfers.map(fromTransfer), ...reversals.map((row) => fromReversal(row, education))];
    return this.present(
      actor,
      requests.sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime()),
    );
  }

  /** Transfers and reversals, newest first. */
  async moves(actor: Actor): Promise<RequestView[]> {
    const latest = { orderBy: { createdAt: 'desc' as const }, take: 100 };
    const [transfers, reversals, education] = await Promise.all([
      this.prisma.fundTransfer.findMany({ ...latest, include: transferInclude }),
      this.prisma.reversal.findMany({ ...latest, include: reversalInclude }),
      this.funds.byKind('EDUCATION'),
    ]);
    const requests = [...transfers.map(fromTransfer), ...reversals.map((row) => fromReversal(row, education))];
    return this.present(
      actor,
      requests.sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime()),
    );
  }

  async expenseRequest(actor: Actor, id: string): Promise<RequestView> {
    const row = await this.prisma.expense.findUniqueOrThrow({ where: { id }, include: expenseInclude });
    return (await this.present(actor, [fromExpense(row)]))[0]!;
  }

  async countForApprover(actor: Actor): Promise<number> {
    if (!hasRole(actor, 'COMMITTEE')) return 0;
    return (await this.waiting(actor)).filter((request) => request.canDecide).length;
  }

  // Asking -------------------------------------------------------------------

  async requestTransfer(actor: Actor, dto: TransferDto): Promise<void> {
    if (dto.fromFundId === dto.toFundId) throw new BadRequestException('Choose two different funds');
    await this.prisma.$transaction(async (tx) => {
      const to = await tx.fund.findUniqueOrThrow({ where: { id: dto.toFundId }, include: { appeal: true } });
      if (to.appeal?.closedAt) throw new ConflictException(`The appeal "${to.name}" has closed`);
      await this.funds.requireAvailable(tx, dto.fromFundId, dto.amountCents);
      const refNo = `T-${String(await nextNumber(tx, 'transfer_no')).padStart(4, '0')}`;
      const { id } = await tx.fundTransfer.create({
        data: { ...dto, refNo, approvalsNeeded: await this.approvalsNeeded(tx), requestedById: actor.userId },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'transfer',
        entityId: id,
        summary: `Asked to move ${money(dto.amountCents)} between funds (${refNo})`,
        new: { ...dto },
      });
    });
  }

  async requestReversal(actor: Actor, dto: ReversalDto): Promise<void> {
    const { reason, ...source } = dto;
    if (Object.values(source).filter(Boolean).length !== 1) throw new BadRequestException('Choose one entry to reverse');
    await this.prisma.$transaction(async (tx) => {
      const record = dto.paymentId
        ? await tx.payment.findUniqueOrThrow({ where: { id: dto.paymentId } })
        : dto.incomeId
          ? await tx.otherIncome.findUniqueOrThrow({ where: { id: dto.incomeId } })
          : dto.disbursementId
            ? await tx.bursaryDisbursement.findUniqueOrThrow({ where: { id: dto.disbursementId } })
            : await tx.expense.findUniqueOrThrow({ where: { id: dto.expenseId } });
      if ('status' in record && record.status !== 'PAID') {
        throw new ConflictException('This expense has not been paid, so there is nothing to reverse');
      }
      if (record.reversedAt) throw new ConflictException('This has already been reversed');
      if ((await tx.reversal.count({ where: { ...source, status: 'SUBMITTED' } })) > 0) {
        throw new ConflictException('A reversal of this is already waiting for approval');
      }
      const refNo = `V-${String(await nextNumber(tx, 'reversal_no')).padStart(4, '0')}`;
      const { id } = await tx.reversal.create({ data: { ...source, reason, refNo, requestedById: actor.userId } });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'reversal',
        entityId: id,
        summary: `Asked to reverse an entry of ${money(cents(record.amountCents))} (${refNo})`,
        new: { ...dto },
      });
    });
  }

  async approvalsNeeded(tx: Tx): Promise<number> {
    return Number((await this.settings.values(today(), tx))['approvals.required']);
  }

  // Deciding -----------------------------------------------------------------

  async decide(actor: Actor, kind: RequestKind, id: string, dto: DecisionDto): Promise<void> {
    if (!hasRole(actor, 'COMMITTEE')) throw new ForbiddenException('Only committee members can decide on this');
    if (dto.decision === 'DEFER') throw new BadRequestException('Only a bursary can be put off');
    if (dto.decision === 'REJECT' && !dto.comment) throw new BadRequestException('Give a reason for rejecting it');
    await this.prisma.$transaction(async (tx) => {
      const request = await this.lock(tx, kind, id);
      if (request.status !== 'SUBMITTED') throw new ConflictException('This is no longer waiting for approval');
      const conflict = conflictReason(await this.family.snapshot(tx), { userId: actor.userId, personId: actor.personId }, request);
      if (conflict) throw new ForbiddenException(conflict);

      if (dto.decision === 'APPROVE') {
        const lapsed = lapsedMembership(request);
        if (lapsed) throw new ConflictException(lapsed);
        if (request.paysFrom) await this.funds.requireAvailable(tx, request.paysFrom.id, request.amountCents);
      }
      const target = { expense: { expenseId: id }, transfer: { transferId: id }, reversal: { reversalId: id } }[kind];
      await tx.approval.create({
        data: { ...target, round: request.round, userId: actor.userId, decision: dto.decision, comment: dto.comment ?? null },
      });
      await this.audit.record(tx, actor, {
        action: dto.decision,
        entity: kind,
        entityId: id,
        summary: `${dto.decision === 'APPROVE' ? 'Approved' : 'Rejected'} ${request.refNo}, ${money(request.amountCents)}`,
        new: { comment: dto.comment, round: request.round },
      });
      if (dto.decision === 'REJECT') return this.setStatus(tx, kind, id, 'REJECTED');
      if (request.approvals.length + 1 < request.approvalsNeeded) return;
      await this.setStatus(tx, kind, id, 'APPROVED');
      if (kind === 'transfer') await this.postTransfer(tx, id);
      if (kind === 'reversal') await this.postReversal(tx, id);
    });
  }

  /** Holds the request, so that two decisions at the same moment are counted one after the other. */
  private async lock(tx: Tx, kind: RequestKind, id: string): Promise<MoneyRequest> {
    if (kind === 'expense') {
      await tx.$queryRaw`SELECT 1 FROM expenses WHERE id = ${id}::uuid FOR UPDATE`;
      return fromExpense(await tx.expense.findUniqueOrThrow({ where: { id }, include: expenseInclude }));
    }
    if (kind === 'transfer') {
      await tx.$queryRaw`SELECT 1 FROM fund_transfers WHERE id = ${id}::uuid FOR UPDATE`;
      return fromTransfer(await tx.fundTransfer.findUniqueOrThrow({ where: { id }, include: transferInclude }));
    }
    if (kind === 'reversal') {
      await tx.$queryRaw`SELECT 1 FROM reversals WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.reversal.findUniqueOrThrow({ where: { id }, include: reversalInclude });
      return fromReversal(row, await this.funds.byKind('EDUCATION', tx));
    }
    throw new NotFoundException('There is no such request');
  }

  private async setStatus(tx: Tx, kind: RequestKind, id: string, status: 'APPROVED' | 'REJECTED') {
    if (kind === 'expense') await tx.expense.update({ where: { id }, data: { status } });
    else if (kind === 'transfer') await tx.fundTransfer.update({ where: { id }, data: { status } });
    else await tx.reversal.update({ where: { id }, data: { status } });
  }

  private async postTransfer(tx: Tx, id: string) {
    const transfer = await tx.fundTransfer.findUniqueOrThrow({ where: { id } });
    const amount = cents(transfer.amountCents);
    await this.funds.post(tx, transfer.fromFundId, today(), 'TRANSFER', -amount, { transferId: id });
    await this.funds.post(tx, transfer.toFundId, today(), 'TRANSFER', amount, { transferId: id });
  }

  /** Posts the opposite of every ledger entry the original made, and marks it as reversed. */
  private async postReversal(tx: Tx, id: string) {
    const reversal = await tx.reversal.findUniqueOrThrow({ where: { id } });
    const { paymentId, incomeId, expenseId, disbursementId } = reversal;
    const source = paymentId ? { paymentId } : incomeId ? { incomeId } : expenseId ? { expenseId } : { disbursementId };
    for (const entry of await tx.ledgerEntry.findMany({ where: source })) {
      await this.funds.post(tx, entry.fundId, today(), 'REVERSAL', -cents(entry.amountCents), { reversalId: id });
    }
    const data = { reversedAt: new Date() };
    if (paymentId) await tx.payment.update({ where: { id: paymentId }, data });
    if (incomeId) await tx.otherIncome.update({ where: { id: incomeId }, data });
    if (expenseId) await tx.expense.update({ where: { id: expenseId }, data });
    if (disbursementId) {
      const { applicationId } = await tx.bursaryDisbursement.update({ where: { id: disbursementId }, data });
      // The award stands, so it is waiting to be paid again.
      await tx.bursaryApplication.update({
        where: { id: applicationId },
        data: { status: 'APPROVED', confirmedAt: null, confirmedById: null, releasedAt: null, releaseReason: null },
      });
    }
  }

  private async present(actor: Actor, requests: MoneyRequest[]): Promise<RequestView[]> {
    const [family, committee] = await Promise.all([
      this.family.snapshot(),
      this.prisma.user.findMany({
        where: { disabledAt: null, roles: { some: { role: 'COMMITTEE' } } },
        select: { id: true, personId: true },
      }),
    ]);
    const approvers = committee.map((user): Approver => ({ userId: user.id, personId: user.personId }));
    return Promise.all(
      requests.map(async (request) => {
        const isWaiting = request.status === 'SUBMITTED';
        const reason = conflictReason(family, { userId: actor.userId, personId: actor.personId }, request);
        const isApprover = hasRole(actor, 'COMMITTEE');
        return {
          kind: request.kind,
          id: request.id,
          refNo: request.refNo,
          title: request.title,
          detail: request.detail,
          amountCents: request.amountCents,
          funds: request.funds,
          status: request.status,
          requestedBy: request.requestedBy,
          requestedAt: request.requestedAt.toISOString(),
          approvalsNeeded: request.approvalsNeeded,
          approvals: request.approvals.map(approvalView),
          canDecide: isWaiting && isApprover && !reason,
          cannotDecide: isWaiting && isApprover ? reason : null,
          warning: isWaiting ? await this.warning(family, approvers, request) : null,
          href: request.href,
        };
      }),
    );
  }

  private async warning(family: FamilySnapshot, approvers: Approver[], request: MoneyRequest): Promise<string | null> {
    const free = approvers.filter((approver) => !conflictReason(family, approver, request)).length;
    const wanted = request.approvalsNeeded - request.approvals.length;
    if (free < wanted) {
      return `This needs ${wanted} more ${wanted === 1 ? 'approval' : 'approvals'}, but only ${free} committee ${free === 1 ? 'member is' : 'members are'} free to decide. Ask an administrator to add another`;
    }
    const lapsed = lapsedMembership(request);
    if (lapsed) return lapsed;
    return request.paysFrom && this.funds.shortfall(this.prisma, request.paysFrom, request.amountCents);
  }
}

/** Why this person may not decide on a request, or null if they may. */
export function conflictReason(
  family: FamilySnapshot,
  approver: Approver,
  request: Pick<MoneyRequest, 'requestedById' | 'recorders' | 'people' | 'approvals'>,
): string | null {
  if (request.requestedById === approver.userId) return 'You asked for this, so someone else has to decide';
  if (request.recorders.includes(approver.userId)) return 'You recorded this payment, so someone else has to decide';
  if (request.approvals.some((approval) => approval.userId === approver.userId)) return 'You have already decided on this';
  if (request.people.length === 0) return null;
  const { personId } = approver;
  if (!personId) {
    return 'This involves someone in the family, and your login is not linked to your own record. Ask an administrator to link it';
  }
  if (request.people.includes(personId)) return 'This involves you, so someone else has to decide';
  return request.people.some((id) => family.isSelfChildOrSpouse(personId, id))
    ? 'This involves your child, husband or wife, so someone else has to decide'
    : null;
}

/** Appeal money and welfare support may only be spent while the person it is for is an active member. */
export function lapsedMembership(request: Pick<MoneyRequest, 'kind' | 'paysFrom' | 'beneficiary'>): string | null {
  if (request.kind !== 'expense') return null;
  const lapsed = (member: Beneficiary | null | undefined, what: string) => {
    if (!member || member.status === 'ACTIVE') return null;
    const state = member.person.isDeceased ? 'has died' : `has a membership that is ${member.status.toLowerCase()}`;
    return `This ${what} is for ${member.person.fullName}, who ${state}. Only active members can receive support`;
  };
  return lapsed(request.beneficiary, 'support') ?? lapsed(request.paysFrom?.appeal?.beneficiary, 'appeal');
}

export function approvalView(approval: ApprovalRow): ApprovalView {
  return {
    name: approval.user.displayName,
    decision: approval.decision,
    comment: approval.comment,
    at: approval.createdAt.toISOString(),
  };
}

const beneficiaries = (funds: FundWithAppeal[]) => funds.flatMap((entry) => entry.appeal?.beneficiary.personId ?? []);

function fromExpense(row: ExpenseRow): MoneyRequest {
  return {
    kind: 'expense',
    id: row.id,
    refNo: row.refNo,
    title: `${row.category.name}: ${row.payeeName}`,
    detail: row.beneficiary ? `Welfare support for ${row.beneficiary.person.fullName}. ${row.description}` : row.description,
    amountCents: cents(row.amountCents),
    funds: [fundView(row.fund)],
    status: row.status,
    requestedById: row.requestedById,
    requestedBy: row.requestedBy.displayName,
    requestedAt: row.submittedAt ?? row.createdAt,
    round: row.round,
    approvalsNeeded: row.approvalsNeeded,
    approvals: row.approvals.filter((approval) => approval.round === row.round),
    recorders: [],
    people: [
      ...(row.payeePersonId ? [row.payeePersonId] : []),
      ...(row.beneficiary ? [row.beneficiary.personId] : []),
      ...beneficiaries([row.fund]),
    ],
    paysFrom: row.fund,
    beneficiary: row.beneficiary,
    href: `/money/expenses/${row.id}`,
  };
}

function fromTransfer(row: TransferRow): MoneyRequest {
  return {
    kind: 'transfer',
    id: row.id,
    refNo: row.refNo,
    title: `Move money from ${row.fromFund.name} to ${row.toFund.name}`,
    detail: row.reason,
    amountCents: cents(row.amountCents),
    funds: [fundView(row.fromFund), fundView(row.toFund)],
    status: row.status,
    requestedById: row.requestedById,
    requestedBy: row.requestedBy.displayName,
    requestedAt: row.createdAt,
    round: 1,
    approvalsNeeded: row.approvalsNeeded,
    approvals: row.approvals,
    recorders: [],
    people: beneficiaries([row.fromFund, row.toFund]),
    paysFrom: row.fromFund,
    beneficiary: null,
    href: null,
  };
}

function fromReversal(row: ReversalRow, educationFund: Fund): MoneyRequest {
  const { payment, income, expense, disbursement } = row;
  const base = {
    kind: 'reversal' as const,
    id: row.id,
    refNo: row.refNo,
    detail: row.reason,
    status: row.status,
    requestedById: row.requestedById,
    requestedBy: row.requestedBy.displayName,
    requestedAt: row.createdAt,
    round: 1,
    // Undoing an entry needs one other person, whatever the setting for spending.
    approvalsNeeded: 1,
    approvals: row.approvals,
    paysFrom: null,
    beneficiary: null,
  };
  if (payment) {
    const funds = new Map(payment.allocations.map((line) => [line.fundId, fundView(line.fund)]));
    return {
      ...base,
      title: `Reverse receipt ${payment.receiptNo}`,
      amountCents: cents(payment.amountCents),
      funds: [...funds.values()],
      recorders: [payment.recordedById],
      people: [...new Set(payment.allocations.map((line) => line.membership.personId))],
      href: `/money/payments/${payment.id}`,
    };
  }
  if (income) {
    return {
      ...base,
      title: `Reverse other income: ${income.description}`,
      amountCents: cents(income.amountCents),
      funds: [fundView(income.fund)],
      recorders: [income.recordedById],
      people: [],
      href: null,
    };
  }
  if (disbursement) {
    const { application } = disbursement;
    return {
      ...base,
      title: `Reverse bursary payment ${disbursement.refNo}, for ${application.membership.person.fullName}`,
      amountCents: cents(disbursement.amountCents),
      funds: [fundView(educationFund)],
      recorders: [disbursement.paidById],
      people: [application.membership.personId],
      href: `/bursaries/${application.id}`,
    };
  }
  return {
    ...base,
    title: `Reverse expense ${expense!.refNo}`,
    amountCents: cents(expense!.amountCents),
    funds: [fundView(expense!.fund)],
    recorders: expense!.paidById ? [expense!.paidById] : [],
    people: [expense!.payeePersonId, expense!.beneficiary?.personId].filter((id) => typeof id === 'string'),
    href: `/money/expenses/${expense!.id}`,
  };
}
