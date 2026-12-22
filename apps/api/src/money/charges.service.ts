import type { ContributionFrequency, ContributionRuleView, ContributionYear } from '@family/shared';
import { BadRequestException, ConflictException, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, today } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { type MemberHistory, notChargedReason } from '../contributions/standing.js';
import type { ContributionRule, Fund } from '../generated/prisma/client.js';
import { SettingsService } from '../settings/settings.service.js';
import { dateInYear, periodsOf, yearEnd, yearOf, yearStart } from './financial-year.js';
import { cents, fundView } from './funds.service.js';

const HOUR = 3_600_000;

/** Works out who is charged what. Nothing is charged for a year until a treasurer opens it. */
@Injectable()
export class ChargesService implements OnModuleDestroy {
  private readonly log = new Logger('Charges');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Adds each new month's or quarter's charges soon after it starts. */
  startTimer() {
    const run = () =>
      this.prisma.$transaction((tx) => this.bringUpToDate(tx)).catch((error: unknown) => this.log.error(error));
    void run();
    this.timer = setInterval(run, HOUR);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async yearStart(db: Tx = this.prisma): Promise<string> {
    return String((await this.settings.values(today(), db))['finance.yearStart']);
  }

  async currentYear(db: Tx = this.prisma): Promise<number> {
    return yearOf(today(), await this.yearStart(db));
  }

  /** Opened years, and the ones that could be opened next. Newest first. */
  async years(): Promise<ContributionYear[]> {
    const start = await this.yearStart();
    const current = yearOf(today(), start);
    const rules = await this.prisma.contributionRule.findMany({ include: { fund: true }, orderBy: { fund: { kind: 'asc' } } });
    const opened = new Set(rules.map((rule) => rule.year));
    const wanted = new Set([current, ...opened]);
    // Last year can still be opened, for example to bring in arrears from a notebook.
    wanted.add(Math.min(current, ...opened) - 1);
    if (opened.has(current)) wanted.add(current + 1);
    return Promise.all(
      [...wanted]
        .sort((a, b) => b - a)
        .map(async (year) => ({
          year,
          startsOn: formatDate(yearStart(year, start)),
          endsOn: formatDate(yearEnd(year, start)),
          isOpen: opened.has(year),
          rules: opened.has(year)
            ? rules.filter((rule) => rule.year === year).map((rule) => ruleView(rule, rule.fund))
            : (await this.proposedRules(this.prisma, year, start)).map(({ fund, ...rule }) => ruleView(rule, fund)),
        })),
    );
  }

  /** Copies the settings into the year's rules, then charges everyone who is due. */
  async openYear(actor: Actor, year: number): Promise<{ charged: number }> {
    return this.prisma.$transaction(async (tx) => {
      await lockCharges(tx);
      const start = await this.yearStart(tx);
      const current = yearOf(today(), start);
      if (year > current + 1) throw new BadRequestException('That year is too far ahead');
      if ((await tx.contributionRule.count({ where: { year } })) > 0) {
        throw new ConflictException(`Contributions for ${year} are already open`);
      }
      const rules = await this.proposedRules(tx, year, start);
      if (rules.length === 0) {
        throw new ConflictException('Ask an administrator to enter the contribution amounts in the family settings first');
      }
      await tx.contributionRule.createMany({
        data: rules.map(({ fund, ...rule }) => ({ ...rule, fundId: fund.id, year, openedById: actor.userId })),
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'charge',
        entityId: String(year),
        summary: `Opened contributions for ${year}`,
        new: Object.fromEntries(
          rules.map((rule) => [rule.fund.name, `${cents(rule.amountCents) / 100} ${rule.frequency.toLowerCase()}`]),
        ),
      });
      return { charged: await this.bringUpToDate(tx) };
    });
  }

  /** For a year opened by mistake or with a wrong amount. Payments stay, and become credit until it is opened again. */
  async undoYear(actor: Actor, year: number, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockCharges(tx);
      const newest = await tx.contributionRule.findFirst({ orderBy: { year: 'desc' } });
      if (newest?.year !== year) throw new ConflictException('Only the newest opened year can be undone');
      const { count } = await tx.charge.deleteMany({ where: { year } });
      await tx.contributionRule.deleteMany({ where: { year } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'charge',
        entityId: String(year),
        summary: `Undid the opening of contributions for ${year}`,
        old: { charges: count },
        new: { reason },
      });
    });
  }

  /** Adds any missing charge. Safe to run at any time, because existing ones are left alone. */
  async bringUpToDate(tx: Tx): Promise<number> {
    await lockCharges(tx);
    const rules = await tx.contributionRule.findMany();
    if (rules.length === 0) return 0;
    const now = today();
    const [members, existing] = await Promise.all([
      tx.membership.findMany({
        select: {
          id: true,
          person: { select: { birthDate: true, birthPrecision: true, deathDate: true } },
          events: { select: { toStatus: true, effectiveOn: true }, orderBy: [{ effectiveOn: 'asc' }, { id: 'asc' }] },
        },
      }),
      tx.charge.findMany({ select: { membershipId: true, fundId: true, year: true, period: true } }),
    ]);
    const key = (c: { membershipId: string; fundId: string; year: number; period: number }) =>
      `${c.membershipId}:${c.fundId}:${c.year}:${c.period}`;
    const have = new Set(existing.map(key));
    const missing = [];
    for (const rule of rules) {
      for (const period of periodsOf(rule)) {
        if (period.startsOn > now) break;
        for (const member of members) {
          const charge = { membershipId: member.id, fundId: rule.fundId, year: rule.year, period: period.no };
          if (have.has(key(charge))) continue;
          const history: MemberHistory = { ...member.person, events: member.events };
          if (notChargedReason(history, rule, period, now) !== null) continue;
          missing.push({ ...charge, amountCents: rule.amountCents, dueOn: period.dueOn });
        }
      }
    }
    if (missing.length === 0) return 0;
    await tx.charge.createMany({ data: missing });
    await this.audit.record(tx, null, {
      action: 'CREATE',
      entity: 'charge',
      summary: `Added ${missing.length} contribution ${missing.length === 1 ? 'charge' : 'charges'}`,
      new: { total: missing.reduce((sum, charge) => sum + cents(charge.amountCents), 0) },
    });
    return missing.length;
  }

  /** What the settings ask for. A past year uses the values it had, if they were recorded then. */
  private async proposedRules(db: Tx, year: number, start: string) {
    const startsOn = yearStart(year, start);
    const [then, now, general, education] = await Promise.all([
      this.settings.values(startsOn, db),
      this.settings.values(today(), db),
      db.fund.findUniqueOrThrow({ where: { code: 'GENERAL' } }),
      db.fund.findUniqueOrThrow({ where: { code: 'EDUCATION' } }),
    ]);
    const hadAmounts = Number(then['contributions.yearlyAmount']) + Number(then['contributions.educationAmount']) > 0;
    const values = hadAmounts ? then : now;
    const common = {
      startsOn,
      dueOn: dateInYear(year, start, String(values['contributions.dueDate'])),
      minimumAge: Number(values['contributions.minimumAge']),
      exemptFromAge: Number(values['contributions.exemptFromAge']),
    };
    return [
      { fund: general, amount: values['contributions.yearlyAmount'], frequency: 'YEARLY' as const },
      {
        fund: education,
        amount: values['contributions.educationAmount'],
        frequency: values['contributions.educationFrequency'] as ContributionFrequency,
      },
    ]
      .filter((rule) => Number(rule.amount) > 0)
      .map(({ fund, amount, frequency }) => ({ ...common, fund, amountCents: BigInt(amount), frequency }));
  }
}

/** One change to the charges at a time. */
async function lockCharges(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(7202)`;
}

type RuleFields = Pick<ContributionRule, 'amountCents' | 'frequency' | 'dueOn' | 'minimumAge' | 'exemptFromAge'>;

function ruleView(rule: RuleFields, fund: Fund): ContributionRuleView {
  return {
    fund: fundView(fund),
    amountCents: cents(rule.amountCents),
    frequency: rule.frequency,
    dueOn: formatDate(rule.dueOn),
    minimumAge: rule.minimumAge,
    exemptFromAge: rule.exemptFromAge,
  };
}
