import type { BursaryDecisionView, BursaryReview, CriterionView, ScoreView } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { ContributionsService } from '../contributions/contributions.service.js';
import { approvalView, conflictReason } from '../expenses/requests.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import type { BursaryApplication, Prisma, ScoringCriterion } from '../generated/prisma/client.js';
import { cents, FundsService, money } from '../money/funds.service.js';
import { NoticesService } from '../notices/notices.module.js';
import {
  ApplicationsService,
  briefInclude,
  bursaryBrief,
  inactiveReason,
  lockBursary,
  requireActiveStudent,
} from './applications.service.js';
import type { BursaryDecisionDto, CriterionDto, ScoresDto } from './bursaries.dto.js';
import { orphanStatus, suggest } from './scoring.js';

const approvals = { include: { user: true }, orderBy: { createdAt: 'asc' } } satisfies Prisma.ExpenseInclude['approvals'];
type ApprovalRow = Prisma.ApprovalGetPayload<{ include: { user: true } }>;
type Judged = Pick<BursaryApplication, 'createdById' | 'round'> & { approvals: ApprovalRow[] };

/** Judging applications: what the committee does. */
@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly contributions: ContributionsService,
    private readonly applications: ApplicationsService,
    private readonly notices: NoticesService,
    private readonly audit: AuditService,
  ) {}

  /** Applications this committee member could move forward now. */
  async countForReviewer(actor: Actor): Promise<number> {
    const [family, rows] = await Promise.all([
      this.family.snapshot(),
      this.prisma.bursaryApplication.findMany({
        where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
        include: { membership: true, approvals },
      }),
    ]);
    return rows.filter((row) => !reviewerConflict(family, actor, row, row.membership.personId)).length;
  }

  /** Also takes up an application that was put off, which starts the approvals again. */
  async start(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { application, personId } = await this.lock(tx, actor, id, ['SUBMITTED', 'DEFERRED'], { mayHaveDecided: true });
      const again = application.status === 'DEFERRED';
      await tx.bursaryApplication.update({
        where: { id },
        data: { status: 'UNDER_REVIEW', ...(again && { round: application.round + 1, awardCents: null }) },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `${again ? 'Took up' : 'Started reviewing'} ${application.refNo}${again ? ' again' : ''}`,
      });
      await this.tell(tx, actor, application, personId, 'is being reviewed by the committee');
    });
  }

  async score(actor: Actor, id: string, dto: ScoresDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { application } = await this.lock(tx, actor, id, ['UNDER_REVIEW'], { mayHaveDecided: true });
      const criteria = new Map((await tx.scoringCriterion.findMany()).map((row) => [row.id, row]));
      const before = new Map((await tx.bursaryScore.findMany({ where: { applicationId: id } })).map((row) => [row.criterionId, row]));
      const [old, changed]: Record<string, number | null>[] = [{}, {}];
      for (const { criterionId, points = null } of dto.scores) {
        const criterion = criteria.get(criterionId);
        if (!criterion) throw new BadRequestException('That scoring rule no longer exists');
        if (points !== null && points > criterion.maxPoints) {
          throw new BadRequestException(`"${criterion.name}" has at most ${criterion.maxPoints} points`);
        }
        const existing = before.get(criterionId)?.points ?? null;
        if (points === existing) continue;
        old![criterion.name] = existing;
        changed![criterion.name] = points;
        const key = { applicationId_criterionId: { applicationId: id, criterionId } };
        if (points === null) await tx.bursaryScore.delete({ where: key });
        else {
          await tx.bursaryScore.upsert({
            where: key,
            create: { applicationId: id, criterionId, points, scoredById: actor.userId },
            update: { points, scoredById: actor.userId },
          });
        }
      }
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `Scored ${application.refNo}`,
        old: old!,
        new: changed!,
      });
    });
  }

  /**
   * The first approval proposes an amount. It is final once enough people have
   * agreed to that same amount; a different amount starts the count again.
   */
  async decide(actor: Actor, id: string, dto: BursaryDecisionDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { application, personId, family } = await this.lock(tx, actor, id, ['UNDER_REVIEW']);
      const amount = dto.decision === 'APPROVE' ? dto.amountCents : null;
      let { round } = application;
      if (dto.decision === 'APPROVE') {
        if (!amount) throw new BadRequestException('Enter the amount to award');
        if (amount > cents(application.requestedCents)) {
          throw new BadRequestException(`The award cannot be more than the ${money(cents(application.requestedCents))} asked for`);
        }
        requireActiveStudent(family, personId);
        const education = await this.funds.byKind('EDUCATION', tx);
        // This also holds the fund, so that two awards to one student are counted one after the other.
        await this.funds.requireAvailable(tx, education.id, amount);
        const left = await this.applications.limitLeft(tx, application);
        if (left !== null && amount > left) {
          throw new ConflictException(`The yearly limit leaves ${money(left)} for this student`);
        }
        if (application.awardCents !== null && cents(application.awardCents) !== amount) round += 1;
        await tx.bursaryApplication.update({ where: { id }, data: { awardCents: amount, round } });
      }
      await tx.approval.create({
        data: { bursaryId: id, round, userId: actor.userId, decision: dto.decision, amountCents: amount, comment: dto.comment },
      });
      const words = { APPROVE: 'Approved', REJECT: 'Turned down', DEFER: 'Put off' }[dto.decision];
      await this.audit.record(tx, actor, {
        action: dto.decision,
        entity: 'bursary',
        entityId: id,
        summary: `${words} ${application.refNo}${amount ? ` for ${money(amount)}` : ''}`,
        new: { round, supportReason: dto.comment },
      });
      if (dto.decision !== 'APPROVE') {
        await tx.bursaryApplication.update({
          where: { id },
          data: { status: dto.decision === 'REJECT' ? 'REJECTED' : 'DEFERRED', awardCents: null },
        });
        const outcome = dto.decision === 'REJECT' ? 'was not approved. Open it to see why' : 'was put off for now. Open it to see why';
        return this.tell(tx, actor, application, personId, outcome);
      }
      const agreed = await tx.approval.count({ where: { bursaryId: id, round, decision: 'APPROVE' } });
      if (agreed < application.approvalsNeeded) return;
      await tx.bursaryApplication.update({ where: { id }, data: { status: 'APPROVED' } });
      await this.tell(tx, actor, application, personId, `was approved for ${money(amount!)}`);
    });
  }

  // Looking ------------------------------------------------------------------

  async review(
    actor: Actor,
    family: FamilySnapshot,
    row: BursaryApplication & Judged & { membership: { personId: string } },
  ): Promise<BursaryReview> {
    const { personId } = row.membership;
    const { year } = row;
    const [criteria, scores, awards, limitLeft, balances, record, committee] = await Promise.all([
      this.prisma.scoringCriterion.findMany({ orderBy: { position: 'asc' } }),
      this.prisma.bursaryScore.findMany({ where: { applicationId: row.id }, include: { scoredBy: true } }),
      this.prisma.bursaryApplication.findMany({
        where: { membershipId: row.membershipId, id: { not: row.id }, status: { in: ['APPROVED', 'DISBURSED', 'CONFIRMED'] } },
        include: briefInclude,
        orderBy: [{ year: 'desc' }, { refNo: 'desc' }],
      }),
      this.applications.limitLeft(this.prisma, row),
      this.funds.balances(),
      this.prisma.schoolRecord.findUnique({ where: { membershipId_year: { membershipId: row.membershipId, year } } }),
      this.prisma.user.findMany({ where: { disabledAt: null, roles: { some: { role: 'COMMITTEE' } } } }),
    ]);
    const parents = family.parentsOf(personId).map((link) => link.parentId);
    const overdue = await this.contributions.overdueOf([personId, ...parents]);
    const facts = {
      orphan: orphanStatus(family, personId),
      feesCents: record?.feesCents ? cents(record.feesCents) : null,
      feeBalanceCents: cents(row.feeBalanceCents),
      yearsHelped: new Set(awards.filter((award) => award.year < year && award.year >= year - 3).map((award) => award.year)).size,
    };
    const scoreViews = criteria
      .map((criterion): ScoreView => {
        const score = scores.find((entry) => entry.criterionId === criterion.id);
        const suggestion = suggest(criterion.measure, criterion.maxPoints, facts);
        return {
          criterion: criterionView(criterion),
          points: score?.points ?? null,
          suggested: suggestion?.points ?? null,
          suggestedBecause: suggestion?.because ?? null,
          scoredBy: score?.scoredBy.displayName ?? null,
        };
      })
      .filter((score) => score.criterion.isActive || score.points !== null);
    const current = row.approvals.filter((approval) => approval.round === row.round);
    const available = balances.find((fund) => fund.kind === 'EDUCATION')!.availableCents;
    const isWaiting = row.status === 'SUBMITTED' || row.status === 'UNDER_REVIEW';
    const free = committee.filter((user) => !reviewerConflict(family, { userId: user.id, personId: user.personId }, row, personId));
    return {
      scores: scoreViews,
      totalPoints: scoreViews.reduce((sum, score) => sum + (score.points ?? 0), 0),
      maxPoints: scoreViews.reduce((sum, score) => sum + score.criterion.maxPoints, 0),
      proposedCents: row.awardCents === null ? null : cents(row.awardCents),
      approvals: current.map(decisionView),
      earlier: row.approvals.filter((approval) => approval.round < row.round).map(decisionView),
      approvalsNeeded: row.approvalsNeeded,
      orphan: facts.orphan,
      arrears: [...overdue]
        .filter(([, overdueCents]) => overdueCents > 0)
        .map(([id, overdueCents]) => ({ person: family.brief(actor, id), overdueCents })),
      earlierAwards: awards.map((award) => bursaryBrief(actor, family, award)),
      limitLeftCents: limitLeft,
      availableCents: available,
      warning: isWaiting
        ? (inactiveReason(family, personId) ?? tooFewReviewers(free.length, row.approvalsNeeded - current.length))
        : null,
    };
  }

  // The scoring guide --------------------------------------------------------

  async criteria(): Promise<CriterionView[]> {
    return (await this.prisma.scoringCriterion.findMany({ orderBy: { position: 'asc' } })).map(criterionView);
  }

  async saveCriterion(actor: Actor, id: string | null, dto: CriterionDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const old = id ? await tx.scoringCriterion.findUniqueOrThrow({ where: { id } }) : {};
      const saved = id
        ? await tx.scoringCriterion.update({ where: { id }, data: dto })
        : await tx.scoringCriterion.create({ data: { ...dto, position: (await tx.scoringCriterion.count()) + 1 } });
      await this.audit.recordChange(tx, actor, {
        action: id ? 'UPDATE' : 'CREATE',
        entity: 'scoring_criterion',
        entityId: saved.id,
        summary: `${id ? 'Changed' : 'Added'} the scoring rule "${dto.name}"`,
        old,
        new: { ...dto },
      });
    });
  }

  // Checks -------------------------------------------------------------------

  private async lock(
    tx: Tx,
    actor: Actor,
    id: string,
    statuses: BursaryApplication['status'][],
    { mayHaveDecided = false } = {},
  ) {
    const application = await lockBursary(tx, id);
    const { personId } = await tx.membership.findUniqueOrThrow({ where: { id: application.membershipId } });
    const family = await this.family.snapshot(tx);
    const decided = mayHaveDecided ? [] : await tx.approval.findMany({ where: { bursaryId: id }, ...approvals });
    const conflict = reviewerConflict(family, actor, { ...application, approvals: decided }, personId);
    if (conflict) throw new ForbiddenException(conflict);
    if (!statuses.includes(application.status)) {
      throw new ConflictException(
        application.status === 'SUBMITTED' ? 'Start the review first' : 'This is not waiting for that. Reload the page to see where it stands',
      );
    }
    return { application, personId, family };
  }

  private async tell(tx: Tx, actor: Actor, application: BursaryApplication, personId: string, outcome: string) {
    const about = { personId, userIds: [application.createdById] };
    await this.notices.tell(tx, actor, about, `Bursary application ${application.refNo} ${outcome}.`, `/bursaries/${application.id}`);
  }
}

/** Nobody judges their own application, or one for their child, husband or wife. */
export function reviewerConflict(
  family: FamilySnapshot,
  reviewer: Pick<Actor, 'userId' | 'personId'>,
  application: Judged,
  studentId: string,
): string | null {
  return conflictReason(family, reviewer, {
    requestedById: application.createdById,
    recorders: [],
    people: [studentId],
    approvals: application.approvals.filter((approval) => approval.round === application.round),
  });
}

function tooFewReviewers(free: number, wanted: number): string | null {
  if (free >= wanted) return null;
  return `This needs ${wanted} more ${wanted === 1 ? 'approval' : 'approvals'}, but only ${free} committee ${free === 1 ? 'member is' : 'members are'} free to decide. Ask an administrator to add another`;
}

function decisionView(approval: ApprovalRow): BursaryDecisionView {
  return { ...approvalView(approval), amountCents: approval.amountCents === null ? null : cents(approval.amountCents) };
}

function criterionView({ id, name, guidance, maxPoints, measure, isActive }: ScoringCriterion): CriterionView {
  return { id, name, guidance, maxPoints, measure, isActive };
}
