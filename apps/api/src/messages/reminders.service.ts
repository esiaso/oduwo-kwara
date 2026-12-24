import type { MessageKind, SettingValues } from '@family/shared';
import { Injectable } from '@nestjs/common';
import { SYSTEM_CLERK } from '../common/actor.js';
import { addDays, formatDate, parseDate } from '../common/dates.js';
import type { Tx } from '../common/prisma.service.js';
import { ContributionsService } from '../contributions/contributions.service.js';
import { StudentsService } from '../education/students.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { money } from '../money/funds.service.js';
import { fillTemplate, type FilledTemplate } from './whatsapp-templates.js';

/** A message that should go to one person, before the channel is chosen. */
export interface Draft {
  personId: string;
  kind: MessageKind;
  /** Says what it is about, so that it is only written once */
  about: string;
  subject: string;
  text: string;
  /** The same message as WhatsApp approved it. Without one it is never sent by WhatsApp. */
  template?: FilledTemplate;
  eventId?: string;
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Nairobi' });
const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });
const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export const eventTime = (startsAt: Date) => `${DAY_FORMAT.format(startsAt)} at ${TIME_FORMAT.format(startsAt)}`;
export const firstName = (fullName: string) => fullName.split(' ')[0]!;

/** Works out who should hear about what on one day. It writes nothing itself. */
@Injectable()
export class RemindersService {
  constructor(
    private readonly family: FamilyService,
    private readonly contributions: ContributionsService,
    private readonly students: StudentsService,
  ) {}

  async due(tx: Tx, settings: SettingValues, now: Date): Promise<Draft[]> {
    const day = kenyanDay(now);
    const family = await this.family.snapshot(tx);
    const consenting = await tx.person.findMany({
      where: { isDeceased: false, archivedAt: null, consents: { some: { withdrawnOn: null } } },
      select: { id: true },
    });
    // Children never get messages themselves.
    const adults = new Set(consenting.map((person) => person.id).filter((id) => !family.isMinor(family.get(id))));
    const members = new Set([...adults].filter((id) => family.get(id).membership?.status === 'ACTIVE'));
    const name = String(settings['family.name']);
    const isOn = (key: 'birthday' | 'contribution' | 'schoolUpdate' | 'meeting') => settings[`messages.${key}`] === 'ON';
    return [
      ...(isOn('birthday') ? birthdays(family, members, day, name) : []),
      ...(isOn('contribution') ? await this.unpaid(tx, family, members, day, Number(settings['messages.contributionDays']), name) : []),
      ...(isOn('schoolUpdate') ? await this.schoolUpdates(tx, family, adults, day, name) : []),
      ...(isOn('meeting') ? await this.meetings(tx, members, now, Number(settings['messages.meetingDays']), name) : []),
    ];
  }

  private async unpaid(tx: Tx, family: FamilySnapshot, members: Set<string>, day: Date, daysBefore: number, name: string): Promise<Draft[]> {
    const [unpaid, recent] = await Promise.all([
      this.contributions.unpaid(day, addDays(day, daysBefore)),
      recentlyTold(tx, 'CONTRIBUTION', day),
    ]);
    return [...unpaid].flatMap(([personId, { lateCents, soon }]): Draft[] => {
      if (!members.has(personId)) return [];
      const first = firstName(family.get(personId).fullName);
      const hello = `Hello ${first}.`;
      const common = { personId, kind: 'CONTRIBUTION' as const, subject: `${name}: contributions` };
      const drafts: Draft[] = [];
      if (soon) {
        const on = DATE_FORMAT.format(soon.dueOn);
        drafts.push({
          ...common,
          about: `due:${formatDate(soon.dueOn)}`,
          text: `${hello} Your ${name} contribution of ${money(soon.amountCents)} is due by ${on}.`,
          template: fillTemplate('family_payment_due', first, name, money(soon.amountCents), on),
        });
      }
      if (lateCents > 0 && !soon && !recent.has(personId)) {
        drafts.push({
          ...common,
          about: `late:${formatDate(day).slice(0, 7)}`,
          text: `${hello} ${money(lateCents)} of your ${name} contributions is overdue. Please pay when you can, or talk to the treasurer.`,
          template: fillTemplate('family_payment_late', first, money(lateCents), name),
        });
      }
      return drafts;
    });
  }

  /** Goes to the student, or to a child's parents. One message covers all of a parent's children. */
  private async schoolUpdates(tx: Tx, family: FamilySnapshot, adults: Set<string>, day: Date, name: string): Promise<Draft[]> {
    const year = day.getUTCFullYear();
    const [missing, recent, sentThisYear] = await Promise.all([
      this.students.missing(SYSTEM_CLERK, year),
      recentlyTold(tx, 'SCHOOL_UPDATE', day),
      tx.message.groupBy({
        by: ['personId'],
        where: { kind: 'SCHOOL_UPDATE', createdAt: { gte: parseDate(`${year}-01-01`) } },
        _count: true,
      }),
    ]);
    const enough = new Set(sentThisYear.filter((row) => row._count >= 3).map((row) => row.personId));
    const wanted = new Map<string, string[]>();
    for (const studentId of missing) {
      const student = family.get(studentId);
      const people = family.isMinor(student)
        ? family.parentsOf(studentId).filter((link) => link.kind !== 'STEP').map((link) => link.parentId)
        : [studentId];
      for (const personId of people) {
        if (!adults.has(personId) || recent.has(personId) || enough.has(personId)) continue;
        wanted.set(personId, [...(wanted.get(personId) ?? []), personId === studentId ? 'you' : firstName(student.fullName)]);
      }
    }
    return [...wanted].map(([personId, who]) => ({
      personId,
      kind: 'SCHOOL_UPDATE',
      about: formatDate(day).slice(0, 7),
      subject: `${name}: school records`,
      text: `Hello ${firstName(family.get(personId).fullName)}. Please tell the ${name} clerk which school and class ${joined(who)} ${
        who.length === 1 && who[0] !== 'you' ? 'is' : 'are'
      } in for ${year}.`,
    }));
  }

  private async meetings(tx: Tx, members: Set<string>, now: Date, daysBefore: number, name: string): Promise<Draft[]> {
    const events = await tx.event.findMany({
      where: { cancelledAt: null, startsAt: { gt: now, lt: new Date(addDays(kenyanDay(now), daysBefore + 1).getTime() - 3 * 3_600_000) } },
    });
    return events.flatMap((event) => {
      const when = `${eventTime(event.startsAt)}${event.place ? `, ${event.place}` : ''}`;
      return [...members].map((personId) => ({
        personId,
        kind: 'MEETING' as const,
        // A new date or time is worth another message.
        about: `${event.id}:${event.startsAt.toISOString()}`,
        eventId: event.id,
        subject: `${name}: ${event.title}`,
        text: `${name} reminder: ${event.title}, ${when}.`,
        template: fillTemplate('family_event_reminder', name, event.title, when),
      }));
    });
  }
}

function birthdays(family: FamilySnapshot, members: Set<string>, day: Date, name: string): Draft[] {
  const isLeapYear = new Date(Date.UTC(day.getUTCFullYear(), 1, 29)).getUTCMonth() === 1;
  const today = formatDate(day).slice(5);
  return [...members].flatMap((personId) => {
    const { birthDate, birthPrecision, fullName } = family.get(personId);
    if (!birthDate || birthPrecision !== 'EXACT') return [];
    const born = formatDate(birthDate).slice(5);
    if ((born === '02-29' && !isLeapYear ? '02-28' : born) !== today) return [];
    return [
      {
        personId,
        kind: 'BIRTHDAY' as const,
        about: String(day.getUTCFullYear()),
        subject: `Happy birthday from ${name}`,
        text: `Happy birthday, ${firstName(fullName)}! Best wishes from all of us in ${name}.`,
      },
    ];
  });
}

/** People who had a message of this kind in the last 25 days. */
async function recentlyTold(tx: Tx, kind: MessageKind, day: Date): Promise<Set<string>> {
  const rows = await tx.message.findMany({
    where: { kind, createdAt: { gte: addDays(day, -25) } },
    select: { personId: true },
    distinct: ['personId'],
  });
  return new Set(rows.map((row) => row.personId));
}

function kenyanDay(now: Date): Date {
  return parseDate(formatDate(new Date(now.getTime() + 3 * 3_600_000)));
}

function joined(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
