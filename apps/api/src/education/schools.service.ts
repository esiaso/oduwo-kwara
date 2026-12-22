import type { LevelView, SchoolView } from '@family/shared';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole } from '../common/actor.js';
import { PrismaService } from '../common/prisma.service.js';
import type { School } from '../generated/prisma/client.js';
import type { LevelDto, SchoolDto } from './education.dto.js';

/** The lists of schools and levels that records and applications choose from. */
@Injectable()
export class SchoolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async schools(actor: Actor): Promise<SchoolView[]> {
    const rows = await this.prisma.school.findMany({ orderBy: { name: 'asc' } });
    return rows.map((row) => schoolView(actor, row));
  }

  async levels(): Promise<LevelView[]> {
    const rows = await this.prisma.educationLevel.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }] });
    return rows.map(({ id, name, isActive }) => ({ id, name, isActive }));
  }

  async saveSchool(actor: Actor, id: string | null, dto: SchoolDto): Promise<{ id: string }> {
    const data = { ...dto, place: dto.place ?? null, paymentDetails: dto.paymentDetails ?? null };
    return this.prisma.$transaction(async (tx) => {
      const old = id ? await tx.school.findUniqueOrThrow({ where: { id } }) : {};
      const saved = id ? await tx.school.update({ where: { id }, data }) : await tx.school.create({ data });
      await this.audit.recordChange(tx, actor, {
        action: id ? 'UPDATE' : 'CREATE',
        entity: 'school',
        entityId: saved.id,
        summary: `${id ? 'Changed' : 'Added'} the school ${dto.name}`,
        old,
        new: data,
      });
      return { id: saved.id };
    });
  }

  async saveLevel(actor: Actor, id: string | null, dto: LevelDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const old = id ? await tx.educationLevel.findUniqueOrThrow({ where: { id } }) : {};
      const saved = id
        ? await tx.educationLevel.update({ where: { id }, data: dto })
        : await tx.educationLevel.create({ data: { ...dto, position: (await tx.educationLevel.count()) + 1 } });
      await this.audit.recordChange(tx, actor, {
        action: id ? 'UPDATE' : 'CREATE',
        entity: 'education_level',
        entityId: saved.id,
        summary: `${id ? 'Changed' : 'Added'} the education level ${dto.name}`,
        old,
        new: { ...dto },
      });
    });
  }
}

/** Payment details are only for those who keep the list or pay the schools. */
export function schoolView(actor: Actor, school: School): SchoolView {
  const { id, name, place, paymentDetails, isActive } = school;
  return {
    id,
    name,
    place,
    paymentDetails: hasRole(actor, 'ADMIN', 'CLERK', 'TREASURER') ? paymentDetails : null,
    isActive,
  };
}
