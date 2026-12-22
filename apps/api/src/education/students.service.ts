import type { SchoolRecordView, StudentPage, StudentRow } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople, hasRole } from '../common/actor.js';
import { ageOf, today } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { cents } from '../money/funds.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { SchoolRecordDto, StudentFilter, StudentQuery } from './education.dto.js';
import { schoolView } from './schools.service.js';

const include = { school: true, level: true, updatedBy: true, membership: true } satisfies Prisma.SchoolRecordInclude;
type RecordRow = Prisma.SchoolRecordGetPayload<{ include: typeof include }>;

const FILTERS: Record<StudentFilter, (row: StudentRow) => boolean> = {
  MISSING: (row) => !row.record,
  IN_SCHOOL: (row) => row.record?.state === 'IN_SCHOOL',
  NEEDS_SUPPORT: (row) => row.record?.needsSupport === true,
  OUT_OF_SCHOOL: (row) => row.record?.state === 'OUT_OF_SCHOOL',
  COMPLETED: (row) => row.record?.state === 'COMPLETED',
};

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  /** Everyone with a record for the year, and everyone who should have one but does not. */
  async list(actor: Actor, query: StudentQuery): Promise<StudentPage> {
    const pageSize = 50;
    const { family, rows } = await this.studentsOf(actor, query.year);
    const words = (query.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const matching = rows.filter(({ person, record, previous }) => {
      if (query.branch && !family.position(person.id).branchIds.includes(query.branch)) return false;
      if (query.level && (record ?? previous)?.level?.id !== query.level) return false;
      const text = `${person.fullName} ${person.memberNo} ${record?.school?.name ?? ''}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const count = (filter: StudentFilter) => matching.filter(FILTERS[filter]).length;
    const shown = query.show ? matching.filter(FILTERS[query.show]) : matching;
    return {
      total: shown.length,
      page: query.page,
      pageSize,
      items: shown.slice((query.page - 1) * pageSize, query.page * pageSize),
      counts: {
        all: matching.length,
        missing: count('MISSING'),
        inSchool: count('IN_SCHOOL'),
        needsSupport: count('NEEDS_SUPPORT'),
        out: count('OUT_OF_SCHOOL'),
        completed: count('COMPLETED'),
      },
    };
  }

  async countMissing(actor: Actor): Promise<number> {
    return (await this.missing(actor, thisYear())).length;
  }

  /** Members of school age whose record for the year has not been made. */
  async missing(actor: Actor, year: number): Promise<string[]> {
    return (await this.studentsOf(actor, year)).rows.filter(FILTERS.MISSING).map((row) => row.person.id);
  }

  async records(actor: Actor, personId: string): Promise<SchoolRecordView[]> {
    const rows = await this.prisma.schoolRecord.findMany({
      where: { membership: { personId } },
      include,
      orderBy: { year: 'desc' },
    });
    return rows.map((row) => recordView(actor, row));
  }

  /** Clerks, the student, a minor's parents, and committee members once there is an application to judge. */
  async requireAccess(actor: Actor, personId: string): Promise<FamilySnapshot> {
    const family = await this.family.snapshot();
    if (family.hasFullAccess(actor, personId)) return family;
    const applied =
      hasRole(actor, 'COMMITTEE') &&
      (await this.prisma.bursaryApplication.count({ where: { membership: { personId }, submittedAt: { not: null } } })) > 0;
    if (!applied) throw new ForbiddenException('You can only see your own school records and your young children’s');
    return family;
  }

  async save(actor: Actor, personId: string, year: number, dto: SchoolRecordDto): Promise<void> {
    if (year > thisYear() + 1) throw new BadRequestException('That year is too far ahead');
    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.membership.findUnique({ where: { personId }, include: { person: true } });
      if (!membership) throw new ConflictException('Register this person as a member first');
      const { person } = membership;
      if (person.archivedAt) throw new ConflictException(`${person.fullName}'s record is archived`);
      if (person.isDeceased && !(person.deathDate && person.deathDate.getUTCFullYear() >= year)) {
        throw new ConflictException(`${person.fullName} has died`);
      }
      const key = { membershipId_year: { membershipId: membership.id, year } };
      const before = await tx.schoolRecord.findUnique({ where: key });
      const data = columns(dto);
      await this.requireInUse(tx, data, before);
      const { id } = await tx.schoolRecord.upsert({
        where: key,
        create: { ...data, membershipId: membership.id, year, updatedById: actor.userId },
        update: { ...data, updatedById: actor.userId },
      });
      await this.audit.recordChange(tx, actor, {
        action: before ? 'UPDATE' : 'CREATE',
        entity: 'school_record',
        entityId: id,
        summary: `${before ? 'Changed' : 'Added'} the ${year} school record of ${person.fullName}`,
        old: before ? plain(before) : {},
        new: data,
      });
    });
  }

  async attachReportCard(actor: Actor, personId: string, year: number, upload: Buffer): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const record = await this.find(tx, personId, year);
      const reportCardFileId = await this.files.saveDocument(tx, actor, upload, 'EDUCATION');
      await tx.schoolRecord.update({ where: { id: record.id }, data: { reportCardFileId, updatedById: actor.userId } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'school_record',
        entityId: record.id,
        summary: `Attached a report card to the ${year} school record of ${record.membership.person.fullName}`,
        old: { reportCardFileId: record.reportCardFileId },
        new: { reportCardFileId },
      });
    });
  }

  async reportCard(actor: Actor, personId: string, year: number) {
    await this.requireAccess(actor, personId);
    const { reportCard } = await this.find(this.prisma, personId, year);
    if (!reportCard) throw new NotFoundException('There is no report card for that year');
    return { mimeType: reportCard.mimeType, stream: this.files.openDocument(reportCard.storageKey) };
  }

  private async find(db: Tx, personId: string, year: number) {
    const record = await db.schoolRecord.findFirst({
      where: { year, membership: { personId } },
      include: { reportCard: true, membership: { include: { person: true } } },
    });
    if (!record) throw new NotFoundException('There is no school record for that year');
    return record;
  }

  /** Old records keep a school or level that is no longer used, but new ones cannot choose it. */
  private async requireInUse(
    tx: Tx,
    data: { schoolId: string | null; levelId: string | null },
    before: { schoolId: string | null; levelId: string | null } | null,
  ) {
    if (data.schoolId && data.schoolId !== before?.schoolId) {
      const school = await tx.school.findUniqueOrThrow({ where: { id: data.schoolId } });
      if (!school.isActive) throw new ConflictException(`${school.name} is no longer on the list of schools`);
    }
    if (data.levelId && data.levelId !== before?.levelId) {
      const level = await tx.educationLevel.findUniqueOrThrow({ where: { id: data.levelId } });
      if (!level.isActive) throw new ConflictException(`"${level.name}" is no longer used`);
    }
  }

  private async studentsOf(actor: Actor, year: number): Promise<{ family: FamilySnapshot; rows: StudentRow[] }> {
    const [family, records, earlier, settings] = await Promise.all([
      this.family.snapshot(),
      this.prisma.schoolRecord.findMany({ where: { year }, include }),
      this.prisma.schoolRecord.findMany({
        where: { year: { lt: year } },
        distinct: ['membershipId'],
        orderBy: { year: 'desc' },
        include,
      }),
      this.settings.values(),
    ]);
    const current = new Map(records.map((row) => [row.membership.personId, row]));
    const last = new Map(earlier.map((row) => [row.membership.personId, row]));
    const youngest = Number(settings['education.minimumAge']);
    const oldest = Number(settings['education.maximumAge']);

    const rows: StudentRow[] = [];
    for (const person of family.people) {
      const record = current.get(person.id);
      const previous = last.get(person.id);
      if (!record) {
        if (person.membership?.status !== 'ACTIVE' || person.isDeceased || person.archivedAt) continue;
        if (previous?.state === 'COMPLETED') continue;
        const age = ageOf(person);
        const ageThen = age === null ? null : age - (thisYear() - year);
        const isSchoolAge = ageThen !== null && ageThen >= youngest && ageThen <= oldest;
        const wasInSchool = previous?.state === 'IN_SCHOOL' && previous.year === year - 1;
        if (!isSchoolAge && !wasInSchool) continue;
      }
      rows.push({
        person: family.brief(actor, person.id),
        age: ageOf(person),
        record: record ? recordView(actor, record) : null,
        previous: previous ? recordView(actor, previous) : null,
      });
    }
    rows.sort((a, b) => a.person.fullName.localeCompare(b.person.fullName));
    return { family, rows };
  }
}

/** Academic years are named after the calendar year they start in. */
export function thisYear(): number {
  return today().getUTCFullYear();
}

export function recordView(actor: Actor, row: RecordRow): SchoolRecordView {
  return {
    id: row.id,
    year: row.year,
    state: row.state,
    school: row.school && schoolView(actor, row.school),
    level: row.level && { id: row.level.id, name: row.level.name, isActive: row.level.isActive },
    className: row.className,
    admissionNo: row.admissionNo,
    isBoarding: row.isBoarding,
    feesCents: optionalCents(row.feesCents),
    feeBalanceCents: optionalCents(row.feeBalanceCents),
    performanceNote: row.performanceNote,
    hasReportCard: row.reportCardFileId !== null,
    needsSupport: row.needsSupport,
    supportReason: row.supportReason,
    supportCents: optionalCents(row.supportCents),
    outcomeNote: row.outcomeNote,
    updatedBy: row.updatedBy.displayName,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const optionalCents = (value: bigint | null) => (value === null ? null : cents(value));

/** Checks what each state needs, and clears what does not apply to it. */
function columns(dto: SchoolRecordDto) {
  const needsSupport = dto.needsSupport ?? false;
  if (needsSupport && !dto.supportReason) throw new BadRequestException('Say why support is needed');
  const support = {
    needsSupport,
    supportReason: needsSupport ? dto.supportReason! : null,
    supportCents: needsSupport ? (dto.supportCents ?? null) : null,
  };
  if (dto.state !== 'IN_SCHOOL') {
    if (!dto.outcomeNote) {
      throw new BadRequestException(dto.state === 'COMPLETED' ? 'Say what they completed' : 'Say why they are out of school');
    }
    return {
      state: dto.state,
      schoolId: null,
      levelId: dto.levelId ?? null,
      className: null,
      admissionNo: null,
      isBoarding: false,
      feesCents: null,
      feeBalanceCents: null,
      performanceNote: null,
      outcomeNote: dto.outcomeNote,
      ...support,
    };
  }
  if (!dto.schoolId) throw new BadRequestException('Choose the school');
  if (!dto.levelId) throw new BadRequestException('Choose the level');
  if (!dto.className) throw new BadRequestException('Enter the class or year of study');
  return {
    state: dto.state,
    schoolId: dto.schoolId,
    levelId: dto.levelId,
    className: dto.className,
    admissionNo: dto.admissionNo ?? null,
    isBoarding: dto.isBoarding ?? false,
    feesCents: dto.feesCents ?? null,
    feeBalanceCents: dto.feeBalanceCents ?? null,
    performanceNote: dto.performanceNote ?? null,
    outcomeNote: null,
    ...support,
  };
}

function plain<T extends object>(row: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'bigint' ? cents(value) : value]));
}
