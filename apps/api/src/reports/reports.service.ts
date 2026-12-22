import {
  type ContributionState,
  REPORT_ROLES,
  type ReportCell,
  type ReportKind,
  type ReportTable,
  type ReportView,
} from '@family/shared';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, hasRole } from '../common/actor.js';
import { addDays, ageOf, formatDate, formatOptional, parseDate } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { ContributionsService } from '../contributions/contributions.service.js';
import { thisYear } from '../education/students.service.js';
import { FamilyService, type FamilyPerson, type FamilySnapshot } from '../family/family.service.js';
import { groupBy } from '../family/placement.js';
import type { BursaryStatus, IncomeKind, SchoolState } from '../generated/prisma/client.js';
import { ChargesService } from '../money/charges.service.js';
import { yearEnd, yearStart } from '../money/financial-year.js';
import { cents } from '../money/funds.service.js';
import type { ReportQuery } from './reports.dto.js';
import { inScope } from './scope.js';

export const REPORT_TITLES: Record<ReportKind, string> = {
  MEMBERS: 'Member register',
  NON_MEMBERS: 'Non-members in the tree',
  CONTRIBUTIONS: 'Contributions and arrears',
  FUNDS: 'Income and expenses per fund',
  BURSARIES: 'Bursaries by student and year',
  STUDENTS: 'Students by school and level',
  ANNUAL: 'Annual family report',
};

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const MEMBERSHIP = { ACTIVE: 'Active', SUSPENDED: 'Suspended', ENDED: 'Ended' } as const;
const PAID: Record<ContributionState, string> = { PAID: 'Paid', PART: 'Part paid', UNPAID: 'Not paid', EXEMPT: 'Exempt' };
const INCOME: Record<IncomeKind, string> = { OPENING_BALANCE: 'Opening balance', INTEREST: 'Bank interest', OTHER: 'Other income' };
const SCHOOL: Record<SchoolState, string> = { IN_SCHOOL: 'In school', OUT_OF_SCHOOL: 'Out of school', COMPLETED: 'Finished' };
const BURSARY: Record<BursaryStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  DEFERRED: 'Put off',
  APPROVED: 'Approved, to be paid',
  REJECTED: 'Not approved',
  DISBURSED: 'Paid',
  CONFIRMED: 'Paid and confirmed',
  CANCELLED: 'Cancelled',
};

type Column = ReportTable['columns'][number];
const text = (label: string): Column => ({ label, type: 'text' });
const number = (label: string): Column => ({ label, type: 'number' });
const amount = (label: string): Column => ({ label, type: 'money' });
const date = (label: string): Column => ({ label, type: 'date' });

interface Scope {
  family: FamilySnapshot;
  year: number;
  query: ReportQuery;
}

/** Every report has the same shape, so one screen, one PDF and one Excel layout serve them all. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly charges: ChargesService,
    private readonly contributions: ContributionsService,
    private readonly audit: AuditService,
  ) {}

  async build(actor: Actor, kind: ReportKind, query: ReportQuery): Promise<ReportView> {
    if (!hasRole(actor, ...REPORT_ROLES[kind])) throw new ForbiddenException('Your role does not include this report');
    const family = await this.family.snapshot();
    const scope: Scope = { family, year: query.year ?? (await this.charges.currentYear()), query };
    const everyYear = kind === 'BURSARIES' && !query.year;
    const { tables, notes = [] } = await this.content(actor, kind, scope);
    return {
      kind,
      title: REPORT_TITLES[kind],
      scope: [
        kind === 'NON_MEMBERS' ? null : everyYear ? 'Every year' : kind === 'MEMBERS' ? `Registered by the end of ${scope.year}` : String(scope.year),
        kind === 'FUNDS' ? null : query.branch ? `${family.get(query.branch).fullName} branch` : 'Whole family',
        kind !== 'FUNDS' && query.generation ? `Generation ${query.generation}` : null,
      ]
        .filter(Boolean)
        .join(', '),
      notes,
      tables,
    };
  }

  async recordExport(actor: Actor, report: ReportView, format: string): Promise<void> {
    await this.audit.record(this.prisma, actor, {
      action: 'EXPORT',
      entity: 'report',
      entityId: report.kind,
      summary: `Exported "${report.title}" to ${format === 'pdf' ? 'PDF' : 'Excel'}`,
      new: { scope: report.scope },
    });
  }

  private async content(actor: Actor, kind: ReportKind, scope: Scope): Promise<{ tables: ReportTable[]; notes?: string[] }> {
    switch (kind) {
      case 'MEMBERS':
        return { tables: [await this.members(scope)], notes: ['Status and contacts are as they stand today.'] };
      case 'NON_MEMBERS':
        return { tables: [this.nonMembers(scope)] };
      case 'CONTRIBUTIONS':
        return {
          tables: [await this.contributionTable(actor, scope)],
          notes: ['"Overdue" counts everything unpaid and past its due date, from this and earlier years.'],
        };
      case 'FUNDS':
        return { tables: await this.funds(scope), notes: ['A fund belongs to the whole family, so branch and generation do not apply.'] };
      case 'BURSARIES':
        return { tables: [await this.bursaries(scope)] };
      case 'STUDENTS':
        return { tables: await this.students(scope) };
      case 'ANNUAL':
        return this.annual(actor, scope);
    }
  }

  // People -------------------------------------------------------------------

  private async members({ family, year, query }: Scope): Promise<ReportTable> {
    const rows = await this.prisma.membership.findMany({
      where: { registeredOn: { lte: parseDate(`${year}-12-31`) } },
      include: { person: { select: { phone: true, email: true, residence: true } } },
      orderBy: { memberNo: 'asc' },
    });
    return table(
      [text('Member number'), text('Name'), text('Gender'), number('Age'), number('Generation'), text('Branch'), text('Status'), date('Registered'), text('Phone'), text('Email'), text('Lives in')],
      rows
        .filter((row) => inScope(family, row.personId, query))
        .map((row) => {
          const person = family.get(row.personId);
          return [
            row.memberNo,
            person.fullName,
            gender(person),
            person.isDeceased ? null : ageOf(person),
            family.position(person.id).generation,
            branchNames(family, person.id),
            person.isDeceased ? 'Deceased' : MEMBERSHIP[row.status],
            formatDate(row.registeredOn),
            row.person.phone,
            row.person.email,
            row.person.residence,
          ];
        }),
    );
  }

  private nonMembers({ family, query }: Scope): ReportTable {
    const placement = { FOUNDER: 'Founder', DESCENDANT: 'Born or adopted into the family', SPOUSE: 'Married in', STEP: 'Step-child', WARD: 'Ward', UNCONNECTED: 'Not connected yet' };
    const people = family.people
      .filter((person) => !person.membership && !person.archivedAt && inScope(family, person.id, query))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    return table(
      [text('Record number'), text('Name'), text('Gender'), number('Age'), number('Generation'), text('Branch'), text('Place in the family'), text('Living or deceased')],
      people.map((person) => [
        person.refNo,
        person.fullName,
        gender(person),
        person.isDeceased ? null : ageOf(person),
        family.position(person.id).generation,
        branchNames(family, person.id),
        placement[family.position(person.id).placement],
        person.isDeceased ? 'Deceased' : 'Living',
      ]),
    );
  }

  // Money --------------------------------------------------------------------

  private async contributionTable(actor: Actor, { family, year, query }: Scope): Promise<ReportTable> {
    const rows = await this.contributions.standings(actor, { ...query, year });
    const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
    return table(
      [
        text('Member number'), text('Name'), text('Branch'), number('Generation'),
        text('General Fund'), amount('General due'), amount('General paid'),
        text('Education Fund'), amount('Education due'), amount('Education paid'), amount('Overdue'),
      ],
      rows.map((row) => [
        row.person.memberNo,
        row.person.fullName,
        branchNames(family, row.person.id),
        row.person.generation,
        PAID[row.general.state],
        row.general.dueCents,
        row.general.paidCents,
        PAID[row.education.state],
        row.education.dueCents,
        row.education.paidCents,
        row.overdueCents,
      ]),
      [
        'Total', `${rows.length} members`, null, null,
        null, sum((row) => row.general.dueCents), sum((row) => row.general.paidCents),
        null, sum((row) => row.education.dueCents), sum((row) => row.education.paidCents), sum((row) => row.overdueCents),
      ],
    );
  }

  /** What came into and went out of each fund in the financial year, from the ledger itself. */
  private async funds({ year }: Scope): Promise<ReportTable[]> {
    const start = await this.charges.yearStart();
    const [from, until] = [yearStart(year, start), yearEnd(year, start)];
    const [funds, before, entries] = await Promise.all([
      this.prisma.fund.findMany({ orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.ledgerEntry.groupBy({ by: ['fundId'], where: { entryOn: { lt: from } }, _sum: { amountCents: true } }),
      this.prisma.ledgerEntry.findMany({
        where: { entryOn: { gte: from, lte: until } },
        include: { income: { select: { kind: true } }, expense: { select: { category: { select: { name: true } } } } },
      }),
    ]);
    return funds.flatMap((fund) => {
      const opening = cents(before.find((row) => row.fundId === fund.id)?._sum.amountCents);
      const own = entries.filter((entry) => entry.fundId === fund.id);
      if (opening === 0 && own.length === 0) return [];
      const lines = new Map<string, { in: number; out: number }>();
      for (const entry of own) {
        const value = cents(entry.amountCents);
        const label = {
          CONTRIBUTION: 'Contributions',
          INCOME: entry.income ? INCOME[entry.income.kind] : 'Other income',
          EXPENSE: `Expenses: ${entry.expense?.category.name ?? 'other'}`,
          TRANSFER: value > 0 ? 'Moved from another fund' : 'Moved to another fund',
          REVERSAL: 'Corrections of earlier entries',
          BURSARY: 'Bursaries',
        }[entry.kind];
        const line = lines.get(label) ?? { in: 0, out: 0 };
        if (value > 0) line.in += value;
        else line.out -= value;
        lines.set(label, line);
      }
      const sorted = [...lines].sort(([a, x], [b, y]) => Number(y.in > 0) - Number(x.in > 0) || a.localeCompare(b));
      const moneyIn = sorted.reduce((sum, [, line]) => sum + line.in, 0);
      const moneyOut = sorted.reduce((sum, [, line]) => sum + line.out, 0);
      return [
        table(
          [text('Item'), amount('Money in'), amount('Money out'), amount('Balance')],
          [
            [`Balance on ${DAY.format(from)}`, null, null, opening],
            ...sorted.map(([label, line]): ReportCell[] => [label, line.in || null, line.out || null, null]),
          ],
          [`Balance on ${DAY.format(until)}`, moneyIn, moneyOut, opening + moneyIn - moneyOut],
          fund.name,
        ),
      ];
    });
  }

  private async bursaryRows({ family, query }: Scope, year?: number) {
    const rows = await this.prisma.bursaryApplication.findMany({
      where: { status: { notIn: ['DRAFT', 'CANCELLED'] }, ...(year && { year }) },
      include: { membership: true, school: true, disbursements: { where: { reversedAt: null } } },
    });
    return rows
      .filter((row) => inScope(family, row.membership.personId, query))
      .map((row) => ({
        ...row,
        name: family.get(row.membership.personId).fullName,
        award: ['APPROVED', 'DISBURSED', 'CONFIRMED'].includes(row.status) ? cents(row.awardCents) : null,
        paid: row.disbursements.reduce((sum, payment) => sum + cents(payment.amountCents), 0),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || b.year - a.year || a.refNo.localeCompare(b.refNo));
  }

  private async bursaries(scope: Scope): Promise<ReportTable> {
    const rows = await this.bursaryRows(scope, scope.query.year);
    return table(
      [text('Student'), text('Member number'), number('Year'), text('Application'), text('School'), text('Class'), text('Status'), amount('Asked for'), amount('Awarded'), amount('Paid')],
      rows.map((row) => [
        row.name, row.membership.memberNo, row.year, row.refNo + (row.appealOfId ? ' (appeal)' : ''), row.school.name, row.className,
        BURSARY[row.status], cents(row.requestedCents), row.award, row.paid,
      ]),
      [
        'Total', null, null, `${rows.length} applications`, null, null, null,
        rows.reduce((sum, row) => sum + cents(row.requestedCents), 0),
        rows.reduce((sum, row) => sum + (row.award ?? 0), 0),
        rows.reduce((sum, row) => sum + row.paid, 0),
      ],
    );
  }

  // School -------------------------------------------------------------------

  private async schoolRows({ family, year, query }: Scope) {
    const rows = await this.prisma.schoolRecord.findMany({
      where: { year },
      include: { membership: true, school: true, level: true },
    });
    return rows
      .filter((row) => inScope(family, row.membership.personId, query))
      .map((row) => ({ ...row, name: family.get(row.membership.personId).fullName }))
      .sort(
        (a, b) =>
          (a.level?.position ?? 999) - (b.level?.position ?? 999) ||
          (a.school?.name ?? '').localeCompare(b.school?.name ?? '') ||
          a.name.localeCompare(b.name),
      );
  }

  private async students(scope: Scope): Promise<ReportTable[]> {
    const rows = await this.schoolRows(scope);
    const inSchool = rows.filter((row) => row.state === 'IN_SCHOOL');
    const groups = groupBy(inSchool, (row) => `${row.level!.name}\n${row.school!.name}`);
    return [
      table(
        [text('Level'), text('School'), number('Students'), number('Need support'), amount('Fees still unpaid')],
        [...groups.values()].map((group) => [
          group[0]!.level!.name,
          group[0]!.school!.name,
          group.length,
          group.filter((row) => row.needsSupport).length,
          group.reduce((sum, row) => sum + cents(row.feeBalanceCents), 0),
        ]),
        [
          'Total', null, inSchool.length, inSchool.filter((row) => row.needsSupport).length,
          inSchool.reduce((sum, row) => sum + cents(row.feeBalanceCents), 0),
        ],
        'Schools and levels',
      ),
      table(
        [text('Student'), text('Member number'), text('State'), text('Level'), text('School'), text('Class'), text('Boarding'), amount('Fees for the year'), amount('Still unpaid'), text('Needs support')],
        rows.map((row) => [
          row.name, row.membership.memberNo, SCHOOL[row.state], row.level?.name ?? null, row.school?.name ?? null, row.className,
          row.state === 'IN_SCHOOL' ? (row.isBoarding ? 'Boarding' : 'Day') : null,
          row.feesCents === null ? null : cents(row.feesCents),
          row.feeBalanceCents === null ? null : cents(row.feeBalanceCents),
          row.needsSupport ? 'Yes' : 'No',
        ]),
        null,
        'Every student',
      ),
    ];
  }

  // The year as a whole --------------------------------------------------------

  private async annual(actor: Actor, scope: Scope): Promise<{ tables: ReportTable[]; notes: string[] }> {
    const { family, year, query } = scope;
    const within = { gte: parseDate(`${year}-01-01`), lte: parseDate(`${year}-12-31`) };
    const isIn = (day: Date | null) => day !== null && day >= within.gte && day <= within.lte;
    const people = family.people.filter((person) => !person.archivedAt && inScope(family, person.id, query));
    const mine = (row: { membership: { personId: string } }) => inScope(family, row.membership.personId, query);

    const [joinings, standings, funds, applications, records, cases, checkIns, support, events] = await Promise.all([
      this.prisma.membershipEvent.findMany({ where: { effectiveOn: within }, include: { membership: true } }),
      this.contributions.standings(actor, { ...query, year }),
      this.funds(scope),
      this.bursaryRows(scope, year),
      this.schoolRows(scope),
      this.prisma.welfareCase.findMany({
        where: { OR: [{ openedOn: within }, { closedOn: within }] },
        include: { membership: true },
      }),
      this.prisma.checkIn.findMany({ where: { doneOn: within }, include: { plan: { include: { membership: true } } } }),
      this.prisma.caseSupport.findMany({ where: { givenOn: within }, include: { welfareCase: { include: { membership: true } } } }),
      this.prisma.event.findMany({
        where: { cancelledAt: null, startsAt: { gte: within.gte, lt: addDays(within.lte, 1) } },
        include: { _count: { select: { attendance: { where: { status: 'PRESENT' } } } } },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const mineJoined = joinings.filter(mine);
    const count = (label: string, value: number): ReportCell[] => [label, value];
    const collected = (fund: string, field: 'general' | 'education'): ReportCell[] => {
      const due = standings.reduce((sum, row) => sum + row[field].dueCents, 0);
      const paid = standings.reduce((sum, row) => sum + row[field].paidCents, 0);
      return [fund, due, paid, due - paid, due > 0 ? `${Math.floor((paid / due) * 100)}%` : 'Nothing was due'];
    };
    const awarded = applications.filter((row) => row.award !== null);
    const levels = groupBy(records.filter((row) => row.state === 'IN_SCHOOL'), (row) => row.level!.name);

    return {
      notes: [
        'People and members are counted as they stand today. Everything else happened during the year.',
        ...(query.branch || query.generation ? ['Funds and events belong to the whole family, so they are not limited to the branch or generation.'] : []),
        ...(year === thisYear() ? ['The year is not over, so these figures will still change.'] : []),
      ],
      tables: [
        table(
          [text('People'), number('Number')],
          [
            count('In the tree', people.length),
            count('Living', people.filter((person) => !person.isDeceased).length),
            count('Active members', people.filter((person) => person.membership?.status === 'ACTIVE' && !person.isDeceased).length),
            count('Born during the year', people.filter((person) => isIn(person.birthDate)).length),
            count('Died during the year', people.filter((person) => person.isDeceased && isIn(person.deathDate)).length),
            count(
              'Marriages during the year',
              family.marriages.filter(
                (marriage) => isIn(marriage.startDate) && [marriage.partnerAId, marriage.partnerBId].some((id) => inScope(family, id, query)),
              ).length,
            ),
            count('New members registered', mineJoined.filter((event) => event.fromStatus === null).length),
            count('Memberships ended', mineJoined.filter((event) => event.toStatus === 'ENDED').length),
          ],
          null,
          'The family',
        ),
        table(
          [text('Fund'), amount('Due'), amount('Paid'), amount('Not paid'), text('Collected')],
          [collected('General Fund', 'general'), collected('Education Fund', 'education')],
          null,
          'Contributions for the year',
        ),
        ...funds,
        table(
          [text('Bursaries'), number('Number'), amount('Amount')],
          [
            ['Applications', applications.length, applications.reduce((sum, row) => sum + cents(row.requestedCents), 0)],
            ['Approved', awarded.length, awarded.reduce((sum, row) => sum + row.award!, 0)],
            ['Paid so far', applications.filter((row) => row.paid > 0).length, applications.reduce((sum, row) => sum + row.paid, 0)],
          ],
          null,
          'Bursaries',
        ),
        table(
          [text('Level'), number('Students'), number('Need support')],
          [...levels].map(([level, group]) => [level, group.length, group.filter((row) => row.needsSupport).length]),
          null,
          'Members in school',
        ),
        // Only totals, because the report is meant to be shared.
        table(
          [text('Well-being'), number('Number')],
          [
            count('Welfare cases opened', cases.filter((row) => isIn(row.openedOn) && mine(row)).length),
            count('Welfare cases closed', cases.filter((row) => isIn(row.closedOn) && mine(row)).length),
            count('Times support was given', support.filter((row) => mine(row.welfareCase)).length),
            count('Check-ins made', checkIns.filter((row) => row.result !== 'NOT_REACHED' && mine(row.plan)).length),
          ],
          null,
          'Well-being',
        ),
        table(
          [date('Date'), text('Event'), text('Place'), number('Members present')],
          events.map((event) => [formatOptional(new Date(event.startsAt.getTime() + 3 * 3_600_000)), event.title, event.place, event._count.attendance]),
          null,
          'Meetings and events',
        ),
      ].filter((entry) => entry.rows.length > 0),
    };
  }
}

function table(columns: Column[], rows: ReportCell[][], total: ReportCell[] | null = null, title: string | null = null): ReportTable {
  return { title, columns, rows, total: rows.length > 0 ? total : null };
}

const gender = (person: FamilyPerson) => (person.gender === 'FEMALE' ? 'Female' : 'Male');

function branchNames(family: FamilySnapshot, personId: string): string {
  return family.position(personId).branchIds.map((id) => family.get(id).fullName).join(', ');
}
