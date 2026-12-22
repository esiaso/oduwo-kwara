import type { BursaryBrief, BursaryPage, BursaryStart, MyStudent } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople, FINANCE_VIEWERS, hasRole } from '../common/actor.js';
import { today } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { StudentsService, thisYear } from '../education/students.service.js';
import { RequestsService } from '../expenses/requests.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import type { BursaryApplication, Prisma } from '../generated/prisma/client.js';
import { cents, FundsService, money } from '../money/funds.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { BursaryAppealDto, BursaryDto, BursaryFieldsDto, BursaryQuery } from './bursaries.dto.js';

export const briefInclude = {
  membership: true,
  school: true,
  disbursements: { where: { reversedAt: null }, select: { amountCents: true } },
} satisfies Prisma.BursaryApplicationInclude;
type BriefRow = Prisma.BursaryApplicationGetPayload<{ include: typeof briefInclude }>;

/** Statuses in which the award is final. */
export const AWARDED = ['APPROVED', 'DISBURSED', 'CONFIRMED', 'CANCELLED'] as const;
export const isAwarded = (row: Pick<BursaryApplication, 'status'>) => (AWARDED as readonly string[]).includes(row.status);

export type BursaryPaper = 'fee-structure' | 'report-card';

/** Applying for a bursary: what the student's family or a clerk does. */
@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly funds: FundsService,
    private readonly settings: SettingsService,
    private readonly students: StudentsService,
    private readonly requests: RequestsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, query: BursaryQuery): Promise<BursaryPage> {
    const pageSize = 50;
    const family = await this.family.snapshot();
    const contains = query.search && { contains: query.search, mode: 'insensitive' as const };
    const where: Prisma.BursaryApplicationWhereInput = {
      AND: [
        visibleTo(actor, family),
        {
          ...(query.status && { status: query.status }),
          ...(query.year && { year: query.year }),
          ...(query.person && { membership: { personId: query.person } }),
          ...(contains && {
            OR: [{ refNo: contains }, { membership: { person: { fullName: contains } } }, { school: { name: contains } }],
          }),
        },
      ],
    };
    const [total, rows, funds] = await Promise.all([
      this.prisma.bursaryApplication.count({ where }),
      this.prisma.bursaryApplication.findMany({
        where,
        include: briefInclude,
        orderBy: [{ year: 'desc' }, { refNo: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
      hasRole(actor, ...FINANCE_VIEWERS) ? this.funds.balances() : [],
    ]);
    return {
      total,
      page: query.page,
      pageSize,
      items: rows.map((row) => bursaryBrief(actor, family, row)),
      fund: funds.find((fund) => fund.kind === 'EDUCATION') ?? null,
    };
  }

  /** The people this user can apply for as family: themselves and their children. */
  async myStudents(actor: Actor): Promise<MyStudent[]> {
    const family = await this.family.snapshot();
    return family.people
      .filter((person) => !person.archivedAt && !person.isDeceased && family.isOwnOrChild(actor, person.id))
      .map((person) => ({ person: family.brief(actor, person.id), blocked: inactiveReason(family, person.id) }));
  }

  /** What the form starts with, taken from the school records. */
  async start(actor: Actor, personId: string, year: number): Promise<BursaryStart> {
    const family = await this.family.snapshot();
    requireMayApply(actor, family, personId);
    const [records, existing, limit] = await Promise.all([
      this.students.records(actor, personId),
      this.prisma.bursaryApplication.findFirst({
        where: { membership: { personId }, year, appealOfId: null, status: { not: 'CANCELLED' } },
      }),
      this.yearlyLimit(this.prisma),
    ]);
    return {
      person: family.brief(actor, personId),
      year,
      record: records.find((record) => record.year === year) ?? records.find((record) => record.year === year - 1) ?? null,
      limitCents: limit,
      blocked:
        inactiveReason(family, personId) ??
        (existing ? `There is already an application for ${year}, number ${existing.refNo}` : null),
    };
  }

  async create(actor: Actor, dto: BursaryDto): Promise<{ id: string }> {
    const { personId, year, ...fields } = dto;
    if (year < thisYear() || year > thisYear() + 1) throw new BadRequestException('Choose this year or next year');
    return this.prisma.$transaction(async (tx) => {
      const family = await this.family.snapshot(tx);
      requireMayApply(actor, family, personId);
      requireActiveStudent(family, personId);
      await this.requireSchool(tx, fields.schoolId);
      const membership = await tx.membership.findUniqueOrThrow({ where: { personId } });
      const refNo = await bursaryNumber(tx);
      const { id } = await tx.bursaryApplication.create({
        data: { ...columns(fields), refNo, year, membershipId: membership.id, createdById: actor.userId },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'bursary',
        entityId: id,
        summary: `Started bursary application ${refNo} for ${family.get(personId).fullName}, ${money(fields.requestedCents)}`,
        new: { year, ...auditValues(fields) },
      });
      return { id };
    });
  }

  /** Changing an application after it was submitted sends it back to the start of review. */
  async update(actor: Actor, id: string, dto: BursaryFieldsDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await lockOwn(tx, actor, id);
      if (!isOpen(before)) throw new ConflictException('This has been decided, so it cannot be changed');
      if (dto.schoolId !== before.schoolId) await this.requireSchool(tx, dto.schoolId);
      const wasSubmitted = before.status !== 'DRAFT';
      await tx.bursaryApplication.update({
        where: { id },
        data: { ...columns(dto), status: 'DRAFT', awardCents: null, round: before.round + (wasSubmitted ? 1 : 0) },
      });
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `Changed bursary application ${before.refNo}${wasSubmitted ? ', which has to be submitted again' : ''}`,
        old: {
          status: before.status,
          ...auditValues({
            ...before,
            feeBalanceCents: cents(before.feeBalanceCents),
            requestedCents: cents(before.requestedCents),
          }),
        },
        new: { status: 'DRAFT', ...auditValues(dto) },
      });
    });
  }

  async submit(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const application = await lockOwn(tx, actor, id);
      if (application.status !== 'DRAFT') throw new ConflictException('This has already been submitted');
      const { personId } = await tx.membership.findUniqueOrThrow({ where: { id: application.membershipId } });
      requireActiveStudent(await this.family.snapshot(tx), personId);
      await tx.bursaryApplication.update({
        where: { id },
        data: { status: 'SUBMITTED', submittedAt: new Date(), approvalsNeeded: await this.requests.approvalsNeeded(tx) },
      });
      await this.audit.record(tx, actor, {
        action: 'SUBMIT',
        entity: 'bursary',
        entityId: id,
        summary: `Submitted bursary application ${application.refNo}`,
      });
    });
  }

  /** Only for a draft that was never submitted. */
  async discard(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const application = await lockOwn(tx, actor, id);
      if (application.submittedAt || application.status !== 'DRAFT') {
        throw new ConflictException('This was submitted before, so it has to be kept');
      }
      await tx.bursaryApplication.delete({ where: { id } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'bursary',
        entityId: id,
        summary: `Discarded the draft bursary application ${application.refNo}`,
        old: { year: application.year, requestedCents: cents(application.requestedCents) },
      });
    });
  }

  /** One appeal, after a refusal or an award below what was asked for. It starts as a copy that can be changed. */
  async appeal(actor: Actor, id: string, dto: BursaryAppealDto): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const first = await lockBursary(tx, id);
      const { personId } = await tx.membership.findUniqueOrThrow({ where: { id: first.membershipId } });
      const family = await this.family.snapshot(tx);
      requireMayApply(actor, family, personId);
      if (!canAppeal(first)) throw new ConflictException('Only a refusal or a part award can be appealed, and only once');
      requireActiveStudent(family, personId);
      if (await tx.bursaryApplication.findUnique({ where: { appealOfId: id } })) {
        throw new ConflictException('There is already an appeal for this application');
      }
      const refNo = await bursaryNumber(tx);
      const { schoolId, className, feeBalanceCents, household, otherSupport, membershipId, year } = first;
      const appeal = await tx.bursaryApplication.create({
        data: {
          ...{ schoolId, className, feeBalanceCents, household, otherSupport, membershipId, year },
          ...dto,
          refNo,
          appealOfId: id,
          createdById: actor.userId,
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'bursary',
        entityId: appeal.id,
        summary: `Started appeal ${refNo} against the decision on ${first.refNo}`,
        new: { requestedCents: dto.requestedCents, supportReason: dto.reason },
      });
      return { id: appeal.id };
    });
  }

  async attach(actor: Actor, id: string, paper: BursaryPaper, upload: Buffer): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const application = await lockOwn(tx, actor, id);
      if (application.status !== 'DRAFT') throw new ConflictException('Papers can only be added before you submit');
      const fileId = await this.files.saveDocument(tx, actor, upload, 'EDUCATION');
      const data = paper === 'fee-structure' ? { feeStructureFileId: fileId } : { reportCardFileId: fileId };
      await tx.bursaryApplication.update({ where: { id }, data });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'bursary',
        entityId: id,
        summary: `Attached a ${paper === 'fee-structure' ? 'fee structure' : 'report card'} to ${application.refNo}`,
        new: data,
      });
    });
  }

  // Shared rules -------------------------------------------------------------

  /** Null when there is no limit. */
  async yearlyLimit(db: Tx): Promise<number | null> {
    return Number((await this.settings.values(today(), db))['bursary.yearlyLimit']) || null;
  }

  /** What the student may still be given for the year, not counting this application. */
  async limitLeft(db: Tx, application: Pick<BursaryApplication, 'id' | 'membershipId' | 'year'>): Promise<number | null> {
    const limit = await this.yearlyLimit(db);
    if (limit === null) return null;
    const others = await db.bursaryApplication.findMany({
      where: {
        membershipId: application.membershipId,
        year: application.year,
        id: { not: application.id },
        status: { in: ['APPROVED', 'DISBURSED', 'CONFIRMED'] },
      },
      include: { disbursements: { where: { reversedAt: null } } },
    });
    const given = others.reduce((sum, row) => sum + (row.releasedAt ? paidOf(row) : cents(row.awardCents)), 0);
    return Math.max(0, limit - given);
  }

  private async requireSchool(tx: Tx, id: string) {
    const school = await tx.school.findUniqueOrThrow({ where: { id } });
    if (!school.isActive) throw new ConflictException(`${school.name} is no longer on the list of schools`);
  }
}

export async function lockBursary(tx: Tx, id: string): Promise<BursaryApplication> {
  await tx.$queryRaw`SELECT 1 FROM bursary_applications WHERE id = ${id}::uuid FOR UPDATE`;
  const application = await tx.bursaryApplication.findUnique({ where: { id } });
  if (!application) throw new NotFoundException('There is no such application');
  return application;
}

async function lockOwn(tx: Tx, actor: Actor, id: string): Promise<BursaryApplication> {
  const application = await lockBursary(tx, id);
  if (application.createdById !== actor.userId) {
    throw new ForbiddenException('Only the person who entered this application can do that');
  }
  return application;
}

async function bursaryNumber(tx: Tx): Promise<string> {
  return `B-${String(await nextNumber(tx, 'bursary_no')).padStart(4, '0')}`;
}

/** Still in the hands of the applicant or the committee. */
export function isOpen(application: Pick<BursaryApplication, 'status'>): boolean {
  return ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DEFERRED'].includes(application.status);
}

export function canAppeal(application: BursaryApplication): boolean {
  if (application.appealOfId) return false;
  if (application.status === 'REJECTED') return true;
  const wasPaid = ['APPROVED', 'DISBURSED', 'CONFIRMED'].includes(application.status);
  return wasPaid && application.awardCents! < application.requestedCents;
}

export function paidOf(row: { disbursements: { amountCents: bigint; reversedAt?: Date | null }[] }): number {
  return row.disbursements.reduce((sum, entry) => sum + (entry.reversedAt ? 0 : cents(entry.amountCents)), 0);
}

/** Why this person cannot receive support now, or null if they can. */
export function inactiveReason(family: FamilySnapshot, personId: string): string | null {
  const { fullName, isDeceased, archivedAt, membership } = family.get(personId);
  if (isDeceased) return `${fullName} has died`;
  if (archivedAt) return `${fullName}'s record is archived`;
  if (!membership) {
    return `${fullName} is not a registered member. A parent's membership does not cover a child, so ask a clerk to register them first`;
  }
  if (membership.status === 'ACTIVE') return null;
  return `${fullName}'s membership is ${membership.status.toLowerCase()}. Only active members can receive a bursary`;
}

export function requireActiveStudent(family: FamilySnapshot, personId: string) {
  const reason = inactiveReason(family, personId);
  if (reason) throw new ConflictException(reason);
}

export function mayApply(actor: Actor, family: FamilySnapshot, personId: string): boolean {
  return canManagePeople(actor) || family.isOwnOrChild(actor, personId);
}

function requireMayApply(actor: Actor, family: FamilySnapshot, personId: string) {
  if (!mayApply(actor, family, personId)) {
    throw new ForbiddenException('You can only apply for yourself or your own child. A clerk can help with anyone else');
  }
}

/**
 * Members see their own applications, treasurers the ones that were approved,
 * and those who decide or keep records see them all. A draft is private to
 * the family and the clerks.
 */
export function visibleTo(actor: Actor, family: FamilySnapshot): Prisma.BursaryApplicationWhereInput {
  if (canManagePeople(actor)) return {};
  const own = family.people.filter((person) => family.isOwnOrMinorChild(actor, person.id)).map((person) => person.id);
  const rules: Prisma.BursaryApplicationWhereInput[] = [
    { createdById: actor.userId },
    { membership: { personId: { in: own } } },
  ];
  if (hasRole(actor, 'COMMITTEE', 'AUDITOR')) rules.push({ submittedAt: { not: null } });
  if (hasRole(actor, 'TREASURER')) rules.push({ status: { in: [...AWARDED] } });
  return { OR: rules };
}

export function bursaryBrief(actor: Actor, family: FamilySnapshot, row: BriefRow): BursaryBrief {
  return {
    id: row.id,
    refNo: row.refNo,
    student: family.brief(actor, row.membership.personId),
    year: row.year,
    school: row.school.name,
    isAppeal: row.appealOfId !== null,
    status: row.status,
    requestedCents: cents(row.requestedCents),
    awardCents: isAwarded(row) ? cents(row.awardCents) : null,
    paidCents: paidOf(row),
    submittedAt: row.submittedAt?.toISOString() ?? null,
  };
}

function columns(dto: BursaryFieldsDto) {
  const { schoolId, className, feeBalanceCents, requestedCents, reason, household, otherSupport } = dto;
  return { schoolId, className, feeBalanceCents, requestedCents, reason, household, otherSupport: otherSupport ?? null };
}

/** The reason is kept under a name that auditors see as hidden. */
function auditValues(fields: BursaryFieldsDto) {
  const { reason, ...rest } = columns(fields);
  return { ...rest, supportReason: reason };
}
