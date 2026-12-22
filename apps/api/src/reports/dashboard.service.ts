import type { CountRow, Dashboard } from '@family/shared';
import { Injectable } from '@nestjs/common';
import { type Actor, canManagePeople, FINANCE_VIEWERS, hasRole } from '../common/actor.js';
import { ageOf } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { ContributionsService } from '../contributions/contributions.service.js';
import { FamilyService } from '../family/family.service.js';
import { ChargesService } from '../money/charges.service.js';
import { FundsService, fundView } from '../money/funds.service.js';
import { CasesService } from '../welfare/cases.service.js';
import { CheckInsService } from '../welfare/check-ins.service.js';
import type { ReportQuery } from './reports.dto.js';
import { inScope } from './scope.js';

const AGE_GROUPS = [
  { label: 'Under 5', from: 0 },
  { label: '5 to 17', from: 5 },
  { label: '18 to 34', from: 18 },
  { label: '35 to 59', from: 35 },
  { label: '60 and over', from: 60 },
];

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly charges: ChargesService,
    private readonly contributions: ContributionsService,
    private readonly funds: FundsService,
    private readonly cases: CasesService,
    private readonly checkIns: CheckInsService,
  ) {}

  /** Each role gets the half it may see, or both for an administrator. */
  async view(actor: Actor, query: ReportQuery): Promise<Dashboard> {
    const year = query.year ?? (await this.charges.currentYear());
    const [people, money] = await Promise.all([
      canManagePeople(actor) ? this.people(actor, year, query) : null,
      hasRole(actor, ...FINANCE_VIEWERS) ? this.money(actor, year, query) : null,
    ]);
    return { year, people, money };
  }

  private async people(actor: Actor, year: number, query: ReportQuery): Promise<Dashboard['people']> {
    const family = await this.family.snapshot();
    const people = family.people.filter((person) => !person.archivedAt && inScope(family, person.id, query));
    const living = people.filter((person) => !person.isDeceased);
    const members = living.filter((person) => person.membership?.status === 'ACTIVE');
    const isFiltered = Boolean(query.branch || query.generation);
    const membership = isFiltered ? { membership: { personId: { in: people.map((person) => person.id) } } } : {};

    const generations = new Map<number, number>();
    for (const member of members) {
      const generation = family.position(member.id).generation ?? 0;
      generations.set(generation, (generations.get(generation) ?? 0) + 1);
    }
    const ages = AGE_GROUPS.map(({ label }): CountRow => ({ label, count: 0 }));
    let unknownAge = 0;
    for (const member of members) {
      const age = ageOf(member);
      if (age === null) unknownAge += 1;
      else ages[AGE_GROUPS.findLastIndex((group) => age >= group.from)]!.count += 1;
    }
    const [studentsNeedingSupport, overdueCheckIns, casesToFollowUp] = await Promise.all([
      this.prisma.schoolRecord.count({ where: { year, needsSupport: true, ...membership } }),
      this.checkIns.countOverdue(membership),
      this.cases.countDue(actor, false, membership),
    ]);
    return {
      total: people.length,
      living: living.length,
      deceased: people.length - living.length,
      activeMembers: members.length,
      nonMembers: living.filter((person) => !person.membership).length,
      byGeneration: [...generations]
        .sort(([a], [b]) => a - b)
        .map(([generation, count]) => ({ label: generation ? `Generation ${generation}` : 'Not in the tree yet', count })),
      byGender: [
        { label: 'Women and girls', count: members.filter((person) => person.gender === 'FEMALE').length },
        { label: 'Men and boys', count: members.filter((person) => person.gender === 'MALE').length },
      ],
      byAge: unknownAge > 0 ? [...ages, { label: 'Not known', count: unknownAge }] : ages,
      studentsNeedingSupport,
      overdueCheckIns,
      casesToFollowUp,
    };
  }

  private async money(actor: Actor, year: number, query: ReportQuery): Promise<Dashboard['money']> {
    const waiting = { where: { status: 'SUBMITTED' as const } };
    const [rows, funds, general, education, expenses, transfers, reversals, pendingBursaries] = await Promise.all([
      this.contributions.standings(actor, { ...query, year }),
      this.funds.balances(),
      this.funds.byKind('GENERAL'),
      this.funds.byKind('EDUCATION'),
      this.prisma.expense.count(waiting),
      this.prisma.fundTransfer.count(waiting),
      this.prisma.reversal.count(waiting),
      this.prisma.bursaryApplication.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
    ]);
    const collection = ([[general, 'general'], [education, 'education']] as const).map(([fund, field]) => ({
      fund: fundView(fund),
      dueCents: rows.reduce((sum, row) => sum + row[field].dueCents, 0),
      paidCents: rows.reduce((sum, row) => sum + row[field].paidCents, 0),
    }));
    return {
      collection,
      funds: funds.filter((fund) => fund.isOpen || fund.balanceCents !== 0),
      pendingApprovals: expenses + transfers + reversals,
      pendingBursaries,
    };
  }
}
