import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople } from '../common/actor.js';
import { formatDate, parseDate } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { cleanReference } from '../contributions/payments.service.js';
import { FamilyService } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import type { BursaryApplication } from '../generated/prisma/client.js';
import { cents, FundsService, money } from '../money/funds.service.js';
import { NoticesService } from '../notices/notices.module.js';
import { lockBursary, paidOf, requireActiveStudent } from './applications.service.js';
import type { DisbursementDto } from './bursaries.dto.js';

/** Paying what was awarded: what the treasurer does, and the family's confirmation. */
@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly files: FilesService,
    private readonly notices: NoticesService,
    private readonly audit: AuditService,
  ) {}

  /** Posts one instalment. The award may be paid in as many as needed. */
  async pay(actor: Actor, id: string, dto: DisbursementDto, proof: Buffer): Promise<void> {
    const reference = cleanReference(dto.method, dto.reference);
    const payeeReason = dto.payeeKind === 'FAMILY' ? (dto.payeeReason ?? null) : null;
    if (dto.payeeKind === 'FAMILY' && !payeeReason) {
      throw new BadRequestException('Say why the money did not go straight to the school');
    }
    await this.prisma.$transaction(async (tx) => {
      const { application, personId, left } = await this.lockApproved(tx, id);
      if (await approvedBy(tx, application, actor.userId)) {
        throw new ForbiddenException('You approved this bursary, so another treasurer has to pay it');
      }
      requireActiveStudent(await this.family.snapshot(tx), personId);
      if (dto.amountCents > left) throw new ConflictException(`Only ${money(left)} of the award is left to pay`);
      const education = await this.funds.byKind('EDUCATION', tx);
      await this.funds.requireAvailable(tx, education.id, dto.amountCents, left);
      const paidOn = parseDate(dto.paidOn);
      const refNo = `D-${String(await nextNumber(tx, 'disbursement_no')).padStart(4, '0')}`;
      const { amountCents, method, payeeKind, payeeName } = dto;
      const payment = await tx.bursaryDisbursement.create({
        data: {
          ...{ refNo, applicationId: id, amountCents, paidOn, method, reference, payeeKind, payeeName, payeeReason },
          proofFileId: await this.files.saveDocument(tx, actor, proof, 'FINANCE'),
          paidById: actor.userId,
        },
      });
      await this.funds.post(tx, education.id, paidOn, 'BURSARY', -amountCents, { disbursementId: payment.id });
      const isLast = amountCents === left;
      if (isLast) await tx.bursaryApplication.update({ where: { id }, data: { status: 'DISBURSED' } });
      await this.audit.record(tx, actor, {
        action: 'PAY',
        entity: 'bursary',
        entityId: id,
        summary: `Paid ${money(amountCents)} of bursary ${application.refNo} to ${payeeName} (${refNo})`,
        new: { amountCents, paidOn: formatDate(paidOn), method, reference, payeeKind, payeeName, payeeReason },
      });
      const rest = isLast ? 'Please confirm that it arrived' : `${money(left - amountCents)} is still to come`;
      await this.tell(tx, actor, application, personId, `${money(amountCents)} was paid to ${payeeName}. ${rest}`);
    });
  }

  /** Gives up the unpaid part of an award, so that the fund can use it for something else. */
  async release(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { application, personId, left, paid } = await this.lockApproved(tx, id);
      await tx.bursaryApplication.update({
        where: { id },
        data: { status: paid > 0 ? 'DISBURSED' : 'CANCELLED', releasedAt: new Date(), releaseReason: reason },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `Returned the unpaid ${money(left)} of bursary ${application.refNo} to the fund`,
        new: { reason },
      });
      await this.tell(tx, actor, application, personId, `the remaining ${money(left)} will not be paid. Open it to see why`);
    });
  }

  async confirm(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const application = await lockBursary(tx, id);
      const { personId } = await tx.membership.findUniqueOrThrow({ where: { id: application.membershipId } });
      const isTheirs =
        canManagePeople(actor) ||
        application.createdById === actor.userId ||
        (await this.family.snapshot(tx)).isOwnOrChild(actor, personId);
      if (!isTheirs) throw new ForbiddenException('Only the student’s family or a clerk can confirm this');
      if (application.status !== 'DISBURSED') throw new ConflictException('There is nothing to confirm yet');
      if ((await tx.bursaryDisbursement.count({ where: { applicationId: id, paidById: actor.userId } })) > 0) {
        throw new ForbiddenException('You made the payment, so someone else has to confirm that it arrived');
      }
      await tx.bursaryApplication.update({
        where: { id },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), confirmedById: actor.userId },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `Confirmed that the money for bursary ${application.refNo} arrived`,
      });
    });
  }

  async proof(id: string, paymentId: string) {
    const payment = await this.prisma.bursaryDisbursement.findFirst({
      where: { id: paymentId, applicationId: id },
      include: { proof: true },
    });
    if (!payment) throw new NotFoundException('There is no such payment');
    return { mimeType: payment.proof.mimeType, stream: this.files.openDocument(payment.proof.storageKey) };
  }

  private async lockApproved(tx: Tx, id: string) {
    const application = await lockBursary(tx, id);
    if (application.status !== 'APPROVED') throw new ConflictException('Only an approved bursary with money left to pay can be changed');
    const { personId } = await tx.membership.findUniqueOrThrow({ where: { id: application.membershipId } });
    const paid = paidOf({ disbursements: await tx.bursaryDisbursement.findMany({ where: { applicationId: id } }) });
    return { application, personId, paid, left: cents(application.awardCents) - paid };
  }

  private async tell(tx: Tx, actor: Actor, application: BursaryApplication, personId: string, text: string) {
    const about = { personId, userIds: [application.createdById] };
    await this.notices.tell(tx, actor, about, `Bursary ${application.refNo}: ${text}.`, `/bursaries/${application.id}`);
  }
}

/** People who approved a bursary may not also pay it. */
export async function approvedBy(db: Tx, application: BursaryApplication, userId: string): Promise<boolean> {
  const where = { bursaryId: application.id, round: application.round, userId, decision: 'APPROVE' as const };
  return (await db.approval.count({ where })) > 0;
}
