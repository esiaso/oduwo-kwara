import type { HomeSummary } from '@family/shared';
import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BursariesModule } from '../bursaries/bursaries.module.js';
import { ReviewService } from '../bursaries/review.service.js';
import { type Actor, canManagePeople, hasRole } from '../common/actor.js';
import { CurrentActor } from '../common/decorators.js';
import { PrismaService } from '../common/prisma.service.js';
import { EducationModule } from '../education/education.module.js';
import { StudentsService } from '../education/students.service.js';
import { ExpensesModule } from '../expenses/expenses.module.js';
import { RequestsService } from '../expenses/requests.service.js';
import { FamilyService } from '../family/family.service.js';
import { ChargesService } from '../money/charges.service.js';

@ApiTags('home')
@Controller('home')
export class HomeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly requests: RequestsService,
    private readonly charges: ChargesService,
    private readonly students: StudentsService,
    private readonly bursaries: ReviewService,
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
      const notUpdated = await this.students.countMissing(actor);
      const unconnected = people.filter((person) => family.position(person.id).placement === 'UNCONNECTED').length;
      tasks.push(
        { label: 'Records to check', count: flags, href: '/review' },
        { label: 'People with no consent recorded', count: noConsent, href: '/people?show=NO_CONSENT' },
        { label: 'People not connected to the tree', count: unconnected, href: '/people?show=UNCONNECTED' },
        { label: 'School records to update this year', count: notUpdated, href: '/school?show=MISSING' },
      );
    }
    if (hasRole(actor, 'ADMIN')) {
      const invited = await this.prisma.user.count({ where: { passwordHash: null, disabledAt: null } });
      tasks.push({ label: 'Users who have not signed in yet', count: invited, href: '/users' });
    }
    if (hasRole(actor, 'COMMITTEE')) {
      tasks.push({ label: 'Waiting for your approval', count: await this.requests.countForApprover(actor), href: '/approvals' });
      tasks.push({ label: 'Bursary applications to review', count: await this.bursaries.countForReviewer(actor), href: '/bursaries' });
    }
    if (hasRole(actor, 'TREASURER')) {
      const year = await this.charges.currentYear();
      const [toPay, rejected, opened, bursaries] = await Promise.all([
        this.prisma.expense.count({ where: { status: 'APPROVED' } }),
        this.prisma.expense.count({ where: { status: 'REJECTED', requestedById: actor.userId } }),
        this.prisma.contributionRule.count({ where: { year } }),
        this.prisma.bursaryApplication.count({ where: { status: 'APPROVED' } }),
      ]);
      tasks.push(
        { label: 'Approved expenses to pay', count: toPay, href: '/money/expenses?status=APPROVED' },
        { label: 'Approved bursaries to pay', count: bursaries, href: '/bursaries?status=APPROVED' },
        { label: 'Your expenses that were rejected', count: rejected, href: '/money/expenses?status=REJECTED' },
        { label: `Open contributions for ${year}`, count: opened === 0 ? 1 : 0, href: '/money/contributions' },
      );
    }
    return {
      people: people.length,
      living: people.filter((person) => !person.isDeceased).length,
      members: people.filter((person) => person.membership?.status === 'ACTIVE').length,
      tasks: tasks.filter((task) => task.count > 0),
    };
  }
}

@Module({ imports: [ExpensesModule, EducationModule, BursariesModule], controllers: [HomeController] })
export class HomeModule {}
