import type { CheckInPlanView, CheckInReason, CheckInSuggestion } from '@family/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { orphanStatus } from '../bursaries/scoring.js';
import { type Actor, canManagePeople } from '../common/actor.js';
import { CryptoService } from '../common/crypto.service.js';
import { addDays, ageOf, formatDate, formatOptional, parseDate, today } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilyPerson, type FamilySnapshot } from '../family/family.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { NoticesService } from '../notices/notices.module.js';
import { SettingsService } from '../settings/settings.service.js';
import { ContactsService, contactView } from './contacts.service.js';
import { requireSupportAllowed } from './eligibility.js';
import type { CheckInDto, PlanFieldsDto, PlansDto } from './welfare.dto.js';

const include = {
  membership: true,
  assignedTo: true,
  checkIns: { include: { doneBy: true }, orderBy: [{ doneOn: 'desc' }, { id: 'desc' }], take: 10 },
} satisfies Prisma.CheckInPlanInclude;
type PlanRow = Prisma.CheckInPlanGetPayload<{ include: typeof include }>;

/** Plans rest while a membership is not active, and carry on if it becomes active again. */
const RUNNING = {
  endedOn: null,
  membership: { status: 'ACTIVE', person: { isDeceased: false, archivedAt: null } },
} satisfies Prisma.CheckInPlanWhereInput;

@Injectable()
export class CheckInsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly settings: SettingsService,
    private readonly contacts: ContactsService,
    private readonly crypto: CryptoService,
    private readonly notices: NoticesService,
    private readonly audit: AuditService,
  ) {}

  /** Everyone's for clerks, and for others the ones they are asked to make. The most overdue comes first. */
  async list(actor: Actor): Promise<CheckInPlanView[]> {
    const rows = await this.prisma.checkInPlan.findMany({
      where: { ...RUNNING, ...visibleTo(actor) },
      include,
      orderBy: [{ nextDueOn: 'asc' }, { id: 'asc' }],
    });
    return this.present(actor, rows);
  }

  async ofPerson(actor: Actor, personId: string): Promise<CheckInPlanView[]> {
    const rows = await this.prisma.checkInPlan.findMany({
      where: { membership: { personId } },
      include,
      orderBy: [{ endedOn: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
    });
    return this.present(actor, rows);
  }

  /** Check-ins whose day has passed. */
  countOverdue(where: Prisma.CheckInPlanWhereInput = {}): Promise<number> {
    return this.prisma.checkInPlan.count({ where: { AND: [RUNNING, { nextDueOn: { lt: today() } }, where] } });
  }

  /** What one person should do today. */
  countToMake(actor: Actor): Promise<number> {
    return this.prisma.checkInPlan.count({
      where: { ...RUNNING, assignedToId: actor.userId, nextDueOn: { lte: today() } },
    });
  }

  /** Members who are elderly, widowed, orphaned or unwell, and whom nobody is checking on for that reason. */
  async suggestions(actor: Actor): Promise<CheckInSuggestion[]> {
    const [family, settings, plans, ill] = await Promise.all([
      this.family.snapshot(),
      this.settings.values(),
      this.prisma.checkInPlan.findMany({ where: { endedOn: null }, include: { membership: true } }),
      this.prisma.membership.findMany({
        where: {
          OR: [
            { welfareNeeds: { some: { kind: 'ILLNESS', endedOn: null } } },
            { welfareCases: { some: { kind: 'ILLNESS', status: 'OPEN' } } },
          ],
        },
        select: { personId: true },
      }),
    ]);
    const planned = new Set(plans.map((plan) => `${plan.membership.personId}:${plan.reason}`));
    const unwell = new Set(ill.map((member) => member.personId));
    const elderlyFrom = Number(settings['welfare.elderlyAge']);
    return family.people
      .filter((person) => person.membership?.status === 'ACTIVE' && !person.isDeceased && !person.archivedAt)
      .flatMap((person) =>
        reasonsFor(family, person, elderlyFrom, unwell)
          .filter((reason) => !planned.has(`${person.id}:${reason}`))
          .map((reason) => ({ person: family.brief(actor, person.id), age: ageOf(person), reason })),
      )
      .sort((a, b) => a.reason.localeCompare(b.reason) || a.person.fullName.localeCompare(b.person.fullName));
  }

  async plan(actor: Actor, dto: PlansDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const family = await this.family.snapshot(tx);
      for (const { personId, reason } of dto.members) {
        requireSupportAllowed(family, personId);
        await this.contacts.require(tx, dto.assignedToId, personId);
        const membership = await tx.membership.findUniqueOrThrow({ where: { personId } });
        const existing = await tx.checkInPlan.count({ where: { membershipId: membership.id, reason, endedOn: null } });
        if (existing > 0) throw new ConflictException(`Someone is already checking on ${family.get(personId).fullName} for that reason`);
        const { id } = await tx.checkInPlan.create({ data: { ...columns(dto), membershipId: membership.id, reason } });
        await this.audit.record(tx, actor, {
          action: 'CREATE',
          entity: 'check_in',
          entityId: id,
          summary: 'Planned check-ins for a member',
          new: { welfareKind: reason, ...fields(dto) },
        });
      }
      await this.tellAssigned(tx, actor, dto.assignedToId, dto.members.length);
    });
  }

  async update(actor: Actor, id: string, dto: PlanFieldsDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockRunning(tx, actor, id);
      if (dto.assignedToId !== before.assignedToId) {
        await this.contacts.require(tx, dto.assignedToId, before.membership.personId);
        await this.tellAssigned(tx, actor, dto.assignedToId, 1);
      }
      await tx.checkInPlan.update({ where: { id }, data: columns(dto) });
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'check_in',
        entityId: id,
        summary: 'Changed a check-in plan',
        old: { ...before, nextDueOn: formatDate(before.nextDueOn) },
        new: fields(dto),
      });
    });
  }

  async end(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockRunning(tx, actor, id);
      await tx.checkInPlan.update({ where: { id }, data: { endedOn: today() } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'check_in',
        entityId: id,
        summary: 'Ended a check-in plan',
        new: { endedOn: formatDate(today()) },
      });
    });
  }

  /** When someone could not be reached the check-in stays due, so that it is tried again. */
  async record(actor: Actor, id: string, dto: CheckInDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const plan = await this.lockRunning(tx, actor, id);
      requireSupportAllowed(await this.family.snapshot(tx), plan.membership.personId);
      const doneOn = parseDate(dto.doneOn);
      const nextDueOn = dto.nextDueOn
        ? parseDate(dto.nextDueOn)
        : dto.result === 'NOT_REACHED'
          ? plan.nextDueOn
          : addDays(doneOn, plan.everyDays);
      await tx.checkIn.create({
        data: {
          planId: id,
          doneOn,
          result: dto.result,
          noteEncrypted: dto.note ? this.crypto.encrypt(dto.note) : null,
          doneById: actor.userId,
        },
      });
      await tx.checkInPlan.update({ where: { id }, data: { nextDueOn } });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'check_in',
        entityId: id,
        summary: 'Recorded a check-in',
        new: { doneOn: dto.doneOn, checkInResult: dto.result, nextDueOn: formatDate(nextDueOn) },
      });
      if (dto.result === 'NEEDS_HELP') {
        const clerks = await tx.user.findMany({
          where: { disabledAt: null, roles: { some: { role: 'CLERK' } } },
          select: { id: true },
        });
        await this.notices.tellUsers(
          tx,
          actor,
          clerks.map((user) => user.id),
          'A check-in found that a member needs help',
          `/welfare/members/${plan.membership.personId}`,
        );
      }
    });
  }

  private async lockRunning(tx: Tx, actor: Actor, id: string): Promise<PlanRow> {
    await tx.$queryRaw`SELECT 1 FROM check_in_plans WHERE id = ${id}::uuid FOR UPDATE`;
    const plan = await tx.checkInPlan.findFirst({ where: { id, ...visibleTo(actor) }, include });
    if (!plan) throw new NotFoundException('There is no such check-in plan');
    if (plan.endedOn) throw new ConflictException('This check-in plan has ended');
    return plan;
  }

  private tellAssigned(tx: Tx, actor: Actor, userId: string, count: number) {
    const text = count === 1 ? 'You have been asked to check in on a member' : `You have been asked to check in on ${count} members`;
    return this.notices.tellUsers(tx, actor, [userId], text, '/welfare?tab=check-ins');
  }

  private async present(actor: Actor, rows: PlanRow[]): Promise<CheckInPlanView[]> {
    const family = await this.family.snapshot();
    const phones = await this.phones(family, rows.map((row) => row.membership.personId));
    return rows.map((row) => {
      const { personId } = row.membership;
      const isRunning = row.endedOn === null;
      return {
        id: row.id,
        person: family.brief(actor, personId),
        phone: phones.get(personId) ?? null,
        reason: row.reason,
        everyDays: row.everyDays,
        assignedTo: contactView(row.assignedTo),
        nextDueOn: formatDate(row.nextDueOn),
        isOverdue: isRunning && row.nextDueOn < today(),
        endedOn: formatOptional(row.endedOn),
        checkIns: row.checkIns.map((entry) => ({
          id: entry.id,
          doneOn: formatDate(entry.doneOn),
          result: entry.result,
          note: entry.noteEncrypted && this.crypto.decrypt(entry.noteEncrypted),
          doneBy: entry.doneBy.displayName,
        })),
        canRecord: isRunning && row.membership.status === 'ACTIVE',
        canEdit: isRunning && canManagePeople(actor),
      };
    });
  }

  /** The member's own number, or a parent's when a child has none. */
  private async phones(family: FamilySnapshot, personIds: string[]): Promise<Map<string, string>> {
    const parentsOf = (id: string) =>
      family.isMinor(family.get(id)) ? family.parentsOf(id).map((link) => link.parentId).filter((parent) => !family.get(parent).isDeceased) : [];
    const wanted = [...new Set(personIds.flatMap((id) => [id, ...parentsOf(id)]))];
    const people = await this.prisma.person.findMany({
      where: { id: { in: wanted }, phone: { not: null } },
      select: { id: true, phone: true },
    });
    const byId = new Map(people.map((person) => [person.id, person.phone!]));
    return new Map(
      personIds.flatMap((id) => {
        const phone = [id, ...parentsOf(id)].map((who) => byId.get(who)).find(Boolean);
        return phone ? [[id, phone] as const] : [];
      }),
    );
  }
}

function reasonsFor(family: FamilySnapshot, person: FamilyPerson, elderlyFrom: number, unwell: Set<string>): CheckInReason[] {
  const age = ageOf(person);
  const marriages = family.marriagesOf(person.id);
  const isWidowed = marriages.some((marriage) => marriage.status === 'WIDOWED') && !marriages.some((marriage) => marriage.status === 'MARRIED');
  const isOrphan = family.isMinor(person) && orphanStatus(family, person.id) !== 'NONE';
  return [
    ...(age !== null && age >= elderlyFrom ? ['ELDERLY' as const] : []),
    ...(isWidowed ? ['WIDOWED' as const] : []),
    ...(isOrphan ? ['ORPHANED' as const] : []),
    ...(unwell.has(person.id) ? ['UNWELL' as const] : []),
  ];
}

function visibleTo(actor: Actor): Prisma.CheckInPlanWhereInput {
  return canManagePeople(actor) ? {} : { assignedToId: actor.userId };
}

const fields = ({ everyDays, assignedToId, nextDueOn }: PlanFieldsDto) => ({ everyDays, assignedToId, nextDueOn });
const columns = (dto: PlanFieldsDto) => ({ ...fields(dto), nextDueOn: parseDate(dto.nextDueOn) });
