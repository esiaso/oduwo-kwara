import type { EventBrief, EventView, Page } from '@family/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople } from '../common/actor.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import type { Event } from '../generated/prisma/client.js';
import { MessagesService } from '../messages/messages.service.js';
import type { AttendanceDto, EventDto, EventQuery } from './events.dto.js';

/** An event stays among the upcoming ones for this long after it starts. */
const RUNS_FOR = 6 * 3_600_000;

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly files: FilesService,
    private readonly messages: MessagesService,
    private readonly audit: AuditService,
  ) {}

  async list(query: EventQuery): Promise<Page<EventBrief>> {
    const pageSize = 30;
    const border = new Date(Date.now() - RUNS_FOR);
    const upcoming = query.when === 'UPCOMING';
    const where = { startsAt: upcoming ? { gte: border } : { lt: border } };
    const [total, rows] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        orderBy: { startsAt: upcoming ? 'asc' : 'desc' },
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page: query.page, pageSize, items: rows.map(eventBrief) };
  }

  async next(count: number): Promise<EventBrief[]> {
    const rows = await this.prisma.event.findMany({
      where: { cancelledAt: null, startsAt: { gte: new Date(Date.now() - RUNS_FOR) } },
      orderBy: { startsAt: 'asc' },
      take: count,
    });
    return rows.map(eventBrief);
  }

  async view(actor: Actor, id: string): Promise<EventView> {
    const event = await this.prisma.event.findUnique({
      where: { id },
      include: { attendance: { include: { membership: true } } },
    });
    if (!event) throw new NotFoundException('There is no such event');
    const family = await this.family.snapshot();
    return {
      ...eventBrief(event),
      details: event.details,
      minutes: event.minutes,
      hasMinutesFile: event.minutesFileId !== null,
      cancelReason: event.cancelReason,
      attendance: event.attendance
        .map((entry) => ({ person: family.brief(actor, entry.membership.personId), status: entry.status }))
        .sort((a, b) => a.person.fullName.localeCompare(b.person.fullName)),
      canEdit: canManagePeople(actor),
    };
  }

  async save(actor: Actor, id: string | null, dto: EventDto): Promise<{ id: string }> {
    const { date, time, ...rest } = dto;
    const data = { ...rest, place: dto.place ?? null, details: dto.details ?? null, startsAt: new Date(`${date}T${time}:00+03:00`) };
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await this.requireRunning(tx, id) : null;
      const saved = before
        ? await tx.event.update({ where: { id: before.id }, data })
        : await tx.event.create({ data: { ...data, createdById: actor.userId } });
      await this.audit.recordChange(tx, actor, {
        action: before ? 'UPDATE' : 'CREATE',
        entity: 'event',
        entityId: saved.id,
        summary: `${before ? 'Changed' : 'Added'} the event "${dto.title}"`,
        old: { ...before },
        new: data,
      });
      return { id: saved.id };
    });
  }

  /** Anyone who was already reminded is told that it will not happen. */
  async cancel(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const event = await this.requireRunning(tx, id);
      if (eventBrief(event).isPast) throw new ConflictException('This event has already happened');
      await tx.event.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: reason } });
      await this.messages.eventCancelled(tx, event);
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'event',
        entityId: id,
        summary: `Cancelled the event "${event.title}"`,
        new: { reason },
      });
    });
  }

  async saveMinutes(actor: Actor, id: string, minutes: string | null): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const event = await this.requireRunning(tx, id);
      await tx.event.update({ where: { id }, data: { minutes } });
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'event',
        entityId: id,
        summary: `Wrote the minutes of "${event.title}"`,
        old: { minutes: event.minutes },
        new: { minutes },
      });
    });
  }

  async attachMinutes(actor: Actor, id: string, upload: Buffer): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const event = await this.requireRunning(tx, id);
      const minutesFileId = await this.files.saveDocument(tx, actor, upload, 'EVENT');
      await tx.event.update({ where: { id }, data: { minutesFileId } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'event',
        entityId: id,
        summary: `Attached the minutes of "${event.title}"`,
        old: { minutesFileId: event.minutesFileId },
        new: { minutesFileId },
      });
    });
  }

  async minutesFile(id: string) {
    const event = await this.prisma.event.findUnique({ where: { id }, include: { minutesFile: true } });
    if (!event?.minutesFile) throw new NotFoundException('There is no file for this event');
    return { mimeType: event.minutesFile.mimeType, stream: this.files.openDocument(event.minutesFile.storageKey) };
  }

  /** Takes only what changed, so that two people can mark the list at the same time. */
  async markAttendance(actor: Actor, id: string, dto: AttendanceDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const event = await this.requireRunning(tx, id);
      if (event.startsAt > new Date() && dto.changes.some((change) => change.status === 'PRESENT')) {
        throw new ConflictException('This event has not started yet. Only apologies can be recorded');
      }
      const members = await tx.membership.findMany({
        where: { personId: { in: dto.changes.map((change) => change.personId) } },
        select: { id: true, personId: true },
      });
      const membershipOf = new Map(members.map((member) => [member.personId, member.id]));
      for (const { personId, status } of dto.changes) {
        const membershipId = membershipOf.get(personId);
        if (!membershipId) throw new ConflictException('Only members can be marked. Register the person as a member first');
        const eventId_membershipId = { eventId: id, membershipId };
        if (status) {
          await tx.eventAttendance.upsert({ where: { eventId_membershipId }, create: { ...eventId_membershipId, status }, update: { status } });
        } else {
          await tx.eventAttendance.deleteMany({ where: eventId_membershipId });
        }
      }
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'event',
        entityId: id,
        summary: `Marked attendance at "${event.title}"`,
        new: { changes: dto.changes },
      });
    });
  }

  private async requireRunning(tx: Tx, id: string): Promise<Event> {
    const event = await tx.event.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('There is no such event');
    if (event.cancelledAt) throw new ConflictException('This event was cancelled');
    return event;
  }
}

function eventBrief(event: Event): EventBrief {
  return {
    id: event.id,
    kind: event.kind,
    title: event.title,
    startsAt: event.startsAt.toISOString(),
    place: event.place,
    isPast: event.startsAt.getTime() < Date.now() - RUNS_FOR,
    isCancelled: event.cancelledAt !== null,
  };
}
