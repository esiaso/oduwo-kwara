import type { BursaryView } from '@family/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { type Actor, canManagePeople, hasRole } from '../common/actor.js';
import { formatDate } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { reversalBrief } from '../contributions/payments.service.js';
import { FamilyService } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import { cents } from '../money/funds.service.js';
import { type BursaryPaper, bursaryBrief, canAppeal, isAwarded, isOpen, mayApply, visibleTo } from './applications.service.js';
import { ReviewService, reviewerConflict } from './review.service.js';

/** One application as each kind of person may see it. */
@Injectable()
export class BursaryViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly files: FilesService,
    private readonly reviews: ReviewService,
  ) {}

  async view(actor: Actor, id: string): Promise<BursaryView> {
    const family = await this.family.snapshot();
    const row = await this.prisma.bursaryApplication.findFirst({
      where: { AND: [{ id }, visibleTo(actor, family)] },
      include: {
        membership: true,
        school: true,
        appealOf: true,
        appeal: true,
        createdBy: true,
        confirmedBy: true,
        approvals: { include: { user: true }, orderBy: { createdAt: 'asc' } },
        disbursements: {
          include: { paidBy: true, reversals: { where: { status: { not: 'REJECTED' } } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!row) throw new NotFoundException('There is no such application');

    const { personId } = row.membership;
    const { status } = row;
    const isMine = row.createdById === actor.userId;
    const isTheirFamily = isMine || family.isOwnOrChild(actor, personId);
    const [isCommittee, isTreasurer] = [hasRole(actor, 'COMMITTEE'), hasRole(actor, 'TREASURER')];
    const seesDetails = isTheirFamily || canManagePeople(actor) || hasRole(actor, 'COMMITTEE', 'AUDITOR');
    // Someone close to the student never sees how it was judged, whatever their role.
    const isInvolved = isMine || (actor.personId !== null && family.isSelfChildOrSpouse(actor.personId, personId));
    const seesReview = !isInvolved && row.submittedAt !== null && hasRole(actor, 'ADMIN', 'COMMITTEE', 'AUDITOR');

    const conflict = isCommittee ? reviewerConflict(family, actor, row, personId) : null;
    // Having decided once does not stop someone from scoring, or from taking up what was put off.
    const isFree = isCommittee && !reviewerConflict(family, actor, { ...row, approvals: [] }, personId);
    const canStart = status === 'SUBMITTED' || status === 'DEFERRED';
    const current = row.approvals.filter((approval) => approval.round === row.round);
    const approvedIt = current.some((approval) => approval.userId === actor.userId && approval.decision === 'APPROVE');
    const cannotPay =
      isTreasurer && status === 'APPROVED' && approvedIt
        ? 'You approved this bursary, so another treasurer has to pay it'
        : null;
    const lastWord = current.findLast((approval) => approval.decision !== 'APPROVE');
    const wasPaidByMe = row.disbursements.some((payment) => payment.paidById === actor.userId);

    return {
      ...bursaryBrief(actor, family, row),
      schoolId: row.schoolId,
      className: row.className,
      details: seesDetails
        ? {
            feeBalanceCents: cents(row.feeBalanceCents),
            reason: row.reason,
            household: row.household,
            otherSupport: row.otherSupport,
            hasFeeStructure: row.feeStructureFileId !== null,
            hasReportCard: row.reportCardFileId !== null,
          }
        : null,
      createdBy: row.createdBy.displayName,
      decisionReason: status === 'REJECTED' || status === 'DEFERRED' ? (lastWord?.comment ?? null) : null,
      appealOf: row.appealOf && { id: row.appealOf.id, refNo: row.appealOf.refNo },
      appeal: row.appeal && { id: row.appeal.id, refNo: row.appeal.refNo },
      releaseReason: row.releaseReason,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      confirmedBy: row.confirmedBy?.displayName ?? null,
      review: seesReview ? await this.reviews.review(actor, family, row) : null,
      schoolPaymentDetails: isTreasurer && isAwarded(row) ? row.school.paymentDetails : null,
      payments: row.disbursements.map((payment) => ({
        id: payment.id,
        refNo: payment.refNo,
        amountCents: cents(payment.amountCents),
        paidOn: formatDate(payment.paidOn),
        method: payment.method,
        reference: payment.reference,
        payeeKind: payment.payeeKind,
        payeeName: payment.payeeName,
        payeeReason: payment.payeeReason,
        paidBy: payment.paidBy.displayName,
        isReversed: payment.reversedAt !== null,
        reversal: reversalBrief(payment.reversals),
        canReverse: isTreasurer && payment.reversals.length === 0,
      })),
      can: {
        edit: isMine && isOpen(row),
        submit: isMine && status === 'DRAFT',
        discard: isMine && status === 'DRAFT' && row.submittedAt === null,
        appeal: mayApply(actor, family, personId) && canAppeal(row) && !row.appeal,
        startReview: isFree && canStart,
        decide: isCommittee && status === 'UNDER_REVIEW' && !conflict,
        score: isFree && status === 'UNDER_REVIEW',
        pay: isTreasurer && status === 'APPROVED' && !cannotPay,
        release: isTreasurer && status === 'APPROVED',
        confirm: status === 'DISBURSED' && !wasPaidByMe && (isTheirFamily || canManagePeople(actor)),
      },
      cannotDecide: status === 'UNDER_REVIEW' || (canStart && !isFree) ? conflict : null,
      cannotPay,
    };
  }

  async paper(actor: Actor, id: string, paper: BursaryPaper) {
    const view = await this.view(actor, id);
    if (!view.details) throw new NotFoundException('There is no such paper');
    const row = await this.prisma.bursaryApplication.findUniqueOrThrow({
      where: { id },
      include: { feeStructure: true, reportCard: true },
    });
    const file = paper === 'fee-structure' ? row.feeStructure : row.reportCard;
    if (!file) throw new NotFoundException('There is no such paper');
    return { mimeType: file.mimeType, stream: this.files.openDocument(file.storageKey) };
  }
}
