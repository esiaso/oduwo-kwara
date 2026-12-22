import type { CaseBrief, CaseView, NeedView, Page } from '@family/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople } from '../common/actor.js';
import { CryptoService } from '../common/crypto.service.js';
import { formatDate, formatOptional, parseDate, today } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import type { Prisma, WelfareNeed } from '../generated/prisma/client.js';
import { cents } from '../money/funds.service.js';
import { NoticesService } from '../notices/notices.module.js';
import { ContactsService, contactView } from './contacts.service.js';
import { requireSupportAllowed, supportBlocked } from './eligibility.js';
import type { CaseDto, CaseFieldsDto, CaseQuery, CloseCaseDto, NeedDto, SupportDto } from './welfare.dto.js';

const include = { membership: true, contact: true } satisfies Prisma.WelfareCaseInclude;
type CaseRow = Prisma.WelfareCaseGetPayload<{ include: typeof include }>;

/**
 * The log never holds what a note says or whom it is about, only the case number
 * and that something changed. Auditors read the log, and may not read these notes.
 */
@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly contacts: ContactsService,
    private readonly crypto: CryptoService,
    private readonly notices: NoticesService,
    private readonly audit: AuditService,
  ) {}

  // Needs --------------------------------------------------------------------

  async needs(personId: string): Promise<NeedView[]> {
    const rows = await this.prisma.welfareNeed.findMany({ where: { membership: { personId } }, orderBy: { since: 'desc' } });
    return rows.map((row) => this.needView(row)).sort((a, b) => Number(a.endedOn !== null) - Number(b.endedOn !== null));
  }

  async addNeed(actor: Actor, dto: NeedDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const membershipId = await this.activeMembership(tx, dto.personId);
      const { id } = await tx.welfareNeed.create({
        data: {
          membershipId,
          kind: dto.kind,
          noteEncrypted: dto.note ? this.crypto.encrypt(dto.note) : null,
          since: parseDate(dto.since),
          recordedById: actor.userId,
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'welfare_need',
        entityId: id,
        summary: 'Recorded a welfare need',
        new: { welfareKind: dto.kind, since: dto.since },
      });
    });
  }

  async endNeed(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.welfareNeed.update({ where: { id, endedOn: null }, data: { endedOn: today() } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'welfare_need',
        entityId: id,
        summary: 'Marked a welfare need as over',
        new: { endedOn: formatDate(today()) },
      });
    });
  }

  // Cases --------------------------------------------------------------------

  async list(actor: Actor, query: CaseQuery): Promise<Page<CaseBrief>> {
    const pageSize = 50;
    const where: Prisma.WelfareCaseWhereInput = { ...visibleTo(actor), ...(query.status && { status: query.status }) };
    const [family, total, rows] = await Promise.all([
      this.family.snapshot(),
      this.prisma.welfareCase.count({ where }),
      this.prisma.welfareCase.findMany({
        where,
        include,
        orderBy: [{ status: 'asc' }, { followUpOn: { sort: 'asc', nulls: 'last' } }, { openedOn: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page: query.page, pageSize, items: rows.map((row) => brief(actor, family, row)) };
  }

  async ofPerson(actor: Actor, personId: string): Promise<CaseBrief[]> {
    const [family, rows] = await Promise.all([
      this.family.snapshot(),
      this.prisma.welfareCase.findMany({
        where: { membership: { personId } },
        include,
        orderBy: [{ status: 'asc' }, { openedOn: 'desc' }],
      }),
    ]);
    return rows.map((row) => brief(actor, family, row));
  }

  /** Open cases whose follow-up date has come. For clerks, everyone's; for others, their own. */
  countDue(actor: Actor, onlyOwn = false, where: Prisma.WelfareCaseWhereInput = {}): Promise<number> {
    return this.prisma.welfareCase.count({
      where: { ...where, ...(onlyOwn ? { contactId: actor.userId } : visibleTo(actor)), status: 'OPEN', followUpOn: { lte: today() } },
    });
  }

  async view(actor: Actor, id: string): Promise<CaseView> {
    const row = await this.prisma.welfareCase.findFirst({
      where: { id, ...visibleTo(actor) },
      include: {
        ...include,
        openedBy: true,
        support: { include: { recordedBy: true }, orderBy: [{ givenOn: 'desc' }, { id: 'desc' }] },
      },
    });
    if (!row) throw new NotFoundException('There is no such case');
    const [family, payments] = await Promise.all([
      this.family.snapshot(),
      this.prisma.expense.findMany({
        where: {
          beneficiaryId: row.membershipId,
          status: 'PAID',
          reversedAt: null,
          paidOn: { gte: row.openedOn, ...(row.closedOn && { lte: row.closedOn }) },
        },
        orderBy: { paidOn: 'desc' },
      }),
    ]);
    const isOpen = row.status === 'OPEN';
    const blocked = isOpen ? supportBlocked(family, row.membership.personId) : null;
    return {
      ...brief(actor, family, row),
      summary: this.crypto.decrypt(row.summaryEncrypted),
      outcome: row.outcomeEncrypted && this.crypto.decrypt(row.outcomeEncrypted),
      openedBy: row.openedBy.displayName,
      support: row.support.map((entry) => ({
        id: entry.id,
        givenOn: formatDate(entry.givenOn),
        note: this.crypto.decrypt(entry.noteEncrypted),
        valueCents: entry.valueCents === null ? null : cents(entry.valueCents),
        recordedBy: entry.recordedBy.displayName,
      })),
      payments: payments.map((expense) => ({
        id: expense.id,
        refNo: expense.refNo,
        paidOn: formatDate(expense.paidOn!),
        amountCents: cents(expense.amountCents),
        description: expense.description,
      })),
      blocked,
      canEdit: isOpen && canManagePeople(actor),
      canSupport: isOpen && !blocked,
    };
  }

  async open(actor: Actor, dto: CaseDto): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const membershipId = await this.activeMembership(tx, dto.personId);
      await this.contacts.require(tx, dto.contactId, dto.personId);
      const refNo = `W-${String(await nextNumber(tx, 'case_no')).padStart(4, '0')}`;
      const { id } = await tx.welfareCase.create({
        data: { ...this.columns(dto), refNo, membershipId, openedOn: today(), openedById: actor.userId },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'welfare_case',
        entityId: id,
        summary: `Opened welfare case ${refNo}`,
        new: { welfareKind: dto.kind, contactId: dto.contactId, followUpOn: dto.followUpOn ?? null },
      });
      await this.tellContact(tx, actor, dto.contactId, refNo, id);
      return { id };
    });
  }

  async update(actor: Actor, id: string, dto: CaseFieldsDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockOpen(tx, actor, id);
      if (dto.contactId !== before.contactId) await this.contacts.require(tx, dto.contactId, before.membership.personId);
      await tx.welfareCase.update({ where: { id }, data: this.columns(dto) });
      const rewritten = this.crypto.decrypt(before.summaryEncrypted) !== dto.summary;
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'welfare_case',
        entityId: id,
        summary: `Changed welfare case ${before.refNo}`,
        old: { welfareKind: before.kind, contactId: before.contactId, followUpOn: formatOptional(before.followUpOn) },
        new: {
          welfareKind: dto.kind,
          contactId: dto.contactId,
          followUpOn: dto.followUpOn ?? null,
          ...(rewritten && { notes: 'changed' }),
        },
      });
      if (dto.contactId !== before.contactId) await this.tellContact(tx, actor, dto.contactId, before.refNo, id);
    });
  }

  async addSupport(actor: Actor, id: string, dto: SupportDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const own = await this.lockOpen(tx, actor, id);
      requireSupportAllowed(await this.family.snapshot(tx), own.membership.personId);
      if (parseDate(dto.givenOn) < own.openedOn) throw new ConflictException('That is before the case was opened');
      await tx.caseSupport.create({
        data: {
          caseId: id,
          givenOn: parseDate(dto.givenOn),
          noteEncrypted: this.crypto.encrypt(dto.note),
          valueCents: dto.valueCents ?? null,
          recordedById: actor.userId,
        },
      });
      await tx.welfareCase.update({ where: { id }, data: { followUpOn: dto.followUpOn ? parseDate(dto.followUpOn) : null } });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'welfare_case',
        entityId: id,
        summary: `Recorded support given in welfare case ${own.refNo}`,
        new: { givenOn: dto.givenOn, valueCents: dto.valueCents ?? null, followUpOn: dto.followUpOn ?? null },
      });
    });
  }

  /** Allowed even when the membership has lapsed, because nothing is given. */
  async close(actor: Actor, id: string, dto: CloseCaseDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const own = await this.lockOpen(tx, actor, id);
      await tx.welfareCase.update({
        where: { id },
        data: { status: 'CLOSED', closedOn: today(), followUpOn: null, outcomeEncrypted: this.crypto.encrypt(dto.outcome) },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'welfare_case',
        entityId: id,
        summary: `Closed welfare case ${own.refNo}`,
        old: { status: 'OPEN' },
        new: { status: 'CLOSED', closedOn: formatDate(today()) },
      });
    });
  }

  // Helpers ------------------------------------------------------------------

  private async activeMembership(tx: Tx, personId: string): Promise<string> {
    requireSupportAllowed(await this.family.snapshot(tx), personId);
    return (await tx.membership.findUniqueOrThrow({ where: { personId } })).id;
  }

  private async lockOpen(tx: Tx, actor: Actor, id: string): Promise<CaseRow> {
    await tx.$queryRaw`SELECT 1 FROM welfare_cases WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.welfareCase.findFirst({ where: { id, ...visibleTo(actor) }, include });
    if (!row) throw new NotFoundException('There is no such case');
    if (row.status !== 'OPEN') throw new ConflictException('This case is closed');
    return row;
  }

  private columns(dto: CaseFieldsDto) {
    return {
      kind: dto.kind,
      summaryEncrypted: this.crypto.encrypt(dto.summary),
      contactId: dto.contactId,
      followUpOn: dto.followUpOn ? parseDate(dto.followUpOn) : null,
    };
  }

  private tellContact(tx: Tx, actor: Actor, userId: string, refNo: string, caseId: string) {
    return this.notices.tellUsers(tx, actor, [userId], `You are the contact person for welfare case ${refNo}`, `/welfare/cases/${caseId}`);
  }

  private needView(row: WelfareNeed): NeedView {
    return {
      id: row.id,
      kind: row.kind,
      note: row.noteEncrypted && this.crypto.decrypt(row.noteEncrypted),
      since: formatDate(row.since),
      endedOn: formatOptional(row.endedOn),
    };
  }
}

/** Clerks and administrators see every case. Anyone else sees those they are the contact person for. */
function visibleTo(actor: Actor): Prisma.WelfareCaseWhereInput {
  return canManagePeople(actor) ? {} : { contactId: actor.userId };
}

function brief(actor: Actor, family: FamilySnapshot, row: CaseRow): CaseBrief {
  return {
    id: row.id,
    refNo: row.refNo,
    person: family.brief(actor, row.membership.personId),
    kind: row.kind,
    status: row.status,
    contact: contactView(row.contact),
    openedOn: formatDate(row.openedOn),
    closedOn: formatOptional(row.closedOn),
    followUpOn: formatOptional(row.followUpOn),
    isDue: row.status === 'OPEN' && row.followUpOn !== null && row.followUpOn <= today(),
  };
}
