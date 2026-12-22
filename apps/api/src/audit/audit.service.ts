import type { AuditEntry, Page } from '@family/shared';
import { Injectable } from '@nestjs/common';
import { type Actor, hasRole } from '../common/actor.js';
import { addDays, parseDate } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuditQuery } from './audit.dto.js';

type Values = Record<string, unknown>;

interface AuditEvent {
  action: string;
  entity: string;
  entityId?: string | null;
  summary: string;
  old?: Values | null;
  new?: Values | null;
}

/** Auditors see that these changed, but not the values. */
const SENSITIVE = new Set([
  'phone',
  'email',
  'idNumber',
  'residence',
  'birthDate',
  'nextOfKin',
  'parentUnknownNote',
  'tribute',
  'exemptionReason',
  'exemptionNote',
  'supportReason',
  'performanceNote',
  'outcomeNote',
  'household',
  'otherSupport',
  'welfareKind',
  'checkInResult',
]);

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes one entry. Pass the transaction that makes the change, so that the
   * change and its entry are saved together or not at all.
   */
  async record(tx: Tx, actor: Pick<Actor, 'userId' | 'displayName' | 'ip'> | null, event: AuditEvent) {
    await tx.auditLog.createMany({
      data: {
        userId: actor?.userId ?? null,
        userName: actor?.displayName ?? null,
        ip: actor?.ip ?? null,
        action: event.action,
        entity: event.entity,
        entityId: event.entityId ?? null,
        summary: event.summary,
        oldValues: toJson(event.old),
        newValues: toJson(event.new),
      },
    });
  }

  /** Records only the fields that differ. Does nothing if none do. */
  async recordChange(
    tx: Tx,
    actor: Actor,
    event: Omit<AuditEvent, 'old' | 'new'> & { old: Values; new: Values },
  ) {
    const before: Values = {};
    const after: Values = {};
    for (const key of Object.keys(event.new)) {
      if (JSON.stringify(event.old[key] ?? null) === JSON.stringify(event.new[key] ?? null)) continue;
      before[key] = event.old[key] ?? null;
      after[key] = event.new[key] ?? null;
    }
    if (Object.keys(after).length === 0) return;
    await this.record(tx, actor, { ...event, old: before, new: after });
  }

  async list(actor: Actor, query: AuditQuery): Promise<Page<AuditEntry>> {
    const pageSize = 50;
    const where: Prisma.AuditLogWhereInput = {
      ...(query.entity && { entity: query.entity }),
      ...(query.action && { action: query.action }),
      ...(query.search && {
        OR: [
          { summary: { contains: query.search, mode: 'insensitive' } },
          { userName: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
      ...((query.from || query.to) && {
        at: {
          // Days are Kenyan days, which start at 21:00 UTC.
          ...(query.from && { gte: nairobiMidnight(parseDate(query.from)) }),
          ...(query.to && { lt: nairobiMidnight(addDays(parseDate(query.to), 1)) }),
        },
      }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const mask = !hasRole(actor, 'ADMIN');
    return {
      total,
      page: query.page,
      pageSize,
      items: rows.map((row) => ({
        id: row.id.toString(),
        at: row.at.toISOString(),
        userName: row.userName,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        summary: row.summary,
        oldValues: present(row.oldValues, mask),
        newValues: present(row.newValues, mask),
      })),
    };
  }

  /** Recalculates the chain of hashes to detect tampering. */
  async verify(): Promise<{ intact: boolean; firstBrokenId: string | null; entries: number }> {
    const [[row], entries] = await Promise.all([
      this.prisma.$queryRaw<{ id: bigint | null }[]>`SELECT audit_log_first_break() AS id`,
      this.prisma.auditLog.count(),
    ]);
    const broken = row?.id ?? null;
    return { intact: broken === null, firstBrokenId: broken?.toString() ?? null, entries };
  }
}

function nairobiMidnight(date: Date): Date {
  return new Date(date.getTime() - 3 * 3_600_000);
}

function toJson(values: Values | null | undefined): Prisma.InputJsonValue | undefined {
  return values ? (JSON.parse(JSON.stringify(values)) as Prisma.InputJsonValue) : undefined;
}

function present(values: unknown, mask: boolean): Values | null {
  if (!values || typeof values !== 'object') return null;
  if (!mask) return values as Values;
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, SENSITIVE.has(key) && value !== null ? '•••' : value]),
  );
}
