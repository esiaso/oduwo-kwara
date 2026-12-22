import type { HomeSummary } from '@family/shared';
import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type Actor, canManagePeople, hasRole } from '../common/actor.js';
import { CurrentActor } from '../common/decorators.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';

@ApiTags('home')
@Controller('home')
export class HomeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
  ) {}

  /** Totals for everyone, and a list of what is waiting for this person's roles. */
  @Get()
  async summary(@CurrentActor() actor: Actor): Promise<HomeSummary> {
    const family = await this.family.snapshot();
    const people = family.people.filter((person) => !person.archivedAt);
    const tasks: HomeSummary['tasks'] = [];
    if (canManagePeople(actor)) {
      const [flags, noConsent] = await Promise.all([
        this.prisma.reviewFlag.count({ where: { resolvedAt: null } }),
        this.prisma.person.count({
          where: { isDeceased: false, archivedAt: null, consents: { none: { withdrawnOn: null } } },
        }),
      ]);
      const unconnected = people.filter((person) => family.position(person.id).placement === 'UNCONNECTED').length;
      tasks.push(
        { label: 'Records to check', count: flags, href: '/review' },
        { label: 'People with no consent recorded', count: noConsent, href: '/people?show=NO_CONSENT' },
        { label: 'People not connected to the tree', count: unconnected, href: '/people?show=UNCONNECTED' },
      );
    }
    if (hasRole(actor, 'ADMIN')) {
      const invited = await this.prisma.user.count({ where: { passwordHash: null, disabledAt: null } });
      tasks.push({ label: 'Users who have not signed in yet', count: invited, href: '/users' });
    }
    return {
      people: people.length,
      living: people.filter((person) => !person.isDeceased).length,
      members: people.filter((person) => person.membership?.status === 'ACTIVE').length,
      tasks: tasks.filter((task) => task.count > 0),
    };
  }
}

@Module({ controllers: [HomeController] })
export class HomeModule {}
