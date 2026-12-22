import type { AnnouncementView } from '@family/shared';
import { ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, formatOptional, parseDate, today } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AnnouncementDto } from './events.dto.js';

@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The ones still up, or every one for the people who manage them. */
  async list(all = false): Promise<AnnouncementView[]> {
    const up: Prisma.AnnouncementWhereInput = { withdrawnAt: null, OR: [{ showUntil: null }, { showUntil: { gte: today() } }] };
    const rows = await this.prisma.announcement.findMany({
      where: all ? {} : up,
      include: { createdBy: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      postedOn: formatDate(new Date(row.createdAt.getTime() + 3 * 3_600_000)),
      postedBy: row.createdBy.displayName,
      showUntil: formatOptional(row.showUntil),
      isShown: row.withdrawnAt === null && (row.showUntil === null || row.showUntil >= today()),
    }));
  }

  async save(actor: Actor, id: string | null, dto: AnnouncementDto): Promise<void> {
    const data = { title: dto.title, body: dto.body, showUntil: dto.showUntil ? parseDate(dto.showUntil) : null };
    await this.prisma.$transaction(async (tx) => {
      const before = id ? await tx.announcement.findUniqueOrThrow({ where: { id } }) : null;
      if (before?.withdrawnAt) throw new ConflictException('This announcement was taken down');
      const saved = id
        ? await tx.announcement.update({ where: { id }, data })
        : await tx.announcement.create({ data: { ...data, createdById: actor.userId } });
      await this.audit.recordChange(tx, actor, {
        action: id ? 'UPDATE' : 'CREATE',
        entity: 'announcement',
        entityId: saved.id,
        summary: `${id ? 'Changed' : 'Posted'} the announcement "${dto.title}"`,
        old: { ...before },
        new: data,
      });
    });
  }

  async withdraw(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { title } = await tx.announcement.update({ where: { id, withdrawnAt: null }, data: { withdrawnAt: new Date() } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'announcement',
        entityId: id,
        summary: `Took down the announcement "${title}"`,
      });
    });
  }
}
