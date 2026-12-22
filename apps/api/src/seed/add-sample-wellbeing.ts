import type { INestApplicationContext } from '@nestjs/common';
import type { Actor } from '../common/actor.js';
import { addDays, formatDate, today } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { DirectoryService } from '../directory/directory.module.js';
import { AnnouncementsService } from '../events/announcements.service.js';
import { EventsService } from '../events/events.service.js';
import { ExpensesService } from '../expenses/expenses.service.js';
import { CasesService } from '../welfare/cases.service.js';
import { CheckInsService } from '../welfare/check-ins.service.js';
import {
  SAMPLE_ANNOUNCEMENTS,
  SAMPLE_CASES,
  SAMPLE_CHECK_INS,
  SAMPLE_CONTACTS,
  SAMPLE_DIRECTORY,
  SAMPLE_EVENTS,
  SAMPLE_NEEDS,
  SAMPLE_WELFARE_EXPENSE,
} from './sample-wellbeing.js';

const day = (offset: number) => formatDate(addDays(today(), offset));

/** Uses the same services as the screens, so the sample obeys every rule. */
export async function addSampleWellbeing(
  app: INestApplicationContext,
  personId: (key: string) => string,
  actors: { treasurer: Actor; clerk: Actor; member: Actor; committee: Actor; committee2: Actor },
) {
  const prisma = app.get(PrismaService);
  const cases = app.get(CasesService);
  const checkIns = app.get(CheckInsService);
  const events = app.get(EventsService);
  const { clerk, treasurer } = actors;

  // Whoever tried the system out may have ended a membership or recorded a death since.
  const active = new Set(
    (await prisma.membership.findMany({ where: { status: 'ACTIVE', person: { isDeceased: false } } })).map((row) => row.personId),
  );
  const isActive = ({ who }: { who: string }) => active.has(personId(who));

  for (const { who, phone, email } of SAMPLE_CONTACTS) {
    const id = personId(who);
    if (phone) await prisma.person.updateMany({ where: { id, phone: null }, data: { phone } });
    if (email) await prisma.person.updateMany({ where: { id, email: null }, data: { email } });
  }

  for (const need of SAMPLE_NEEDS.filter(isActive)) {
    await cases.addNeed(clerk, { personId: personId(need.who), kind: need.kind, note: need.note, since: day(need.since) });
  }
  for (const sample of SAMPLE_CASES.filter(isActive)) {
    const contact = actors[sample.contact];
    const { id } = await cases.open(clerk, {
      personId: personId(sample.who),
      kind: sample.kind,
      summary: sample.summary,
      contactId: contact.userId,
      followUpOn: sample.followUp === undefined ? null : day(sample.followUp),
    });
    await prisma.welfareCase.update({ where: { id }, data: { openedOn: addDays(today(), sample.opened) } });
    for (const { on, note, cents } of sample.support ?? []) {
      await cases.addSupport(contact, id, {
        givenOn: day(on),
        note,
        valueCents: cents,
        followUpOn: sample.followUp === undefined ? null : day(sample.followUp),
      });
    }
    if (sample.outcome) await cases.close(contact, id, { outcome: sample.outcome });
  }

  for (const { who, reason, by, everyDays, next, done } of SAMPLE_CHECK_INS.filter(isActive)) {
    const helper = actors[by];
    await checkIns.plan(clerk, { members: [{ personId: personId(who), reason }], everyDays, assignedToId: helper.userId, nextDueOn: day(next) });
    const { id } = await prisma.checkInPlan.findFirstOrThrow({ where: { reason, membership: { personId: personId(who) }, endedOn: null } });
    for (const { on, result, note } of done ?? []) await checkIns.record(helper, id, { doneOn: day(on), result, note, nextDueOn: day(next) });
  }

  const directory = app.get(DirectoryService);
  for (const { who, helpsWith, about, showsContact = false } of SAMPLE_DIRECTORY.filter(isActive)) {
    const { skills } = await directory.entry(clerk, personId(who));
    await directory.save(clerk, personId(who), { isListed: true, helpsWith, about, showsContact, skills });
  }

  for (const { on, minutes, attendance, ...event } of SAMPLE_EVENTS) {
    const { id } = await events.save(clerk, null, { ...event, date: day(on) });
    if (minutes) await events.saveMinutes(clerk, id, minutes);
    if (attendance) {
      const changes = attendance.map(([who, status]) => ({ who, personId: personId(who), status })).filter(isActive);
      await events.markAttendance(clerk, id, { changes: changes.map(({ personId, status }) => ({ personId, status })) });
    }
  }
  for (const { title, body, until } of SAMPLE_ANNOUNCEMENTS) {
    await app.get(AnnouncementsService).save(clerk, null, { title, body, showUntil: until === undefined ? null : day(until) });
  }

  if (!isActive(SAMPLE_WELFARE_EXPENSE)) return;
  const { who, category, payee, description, cents } = SAMPLE_WELFARE_EXPENSE;
  const expenses = app.get(ExpensesService);
  const { id } = await expenses.create(treasurer, {
    categoryId: (await prisma.expenseCategory.findFirstOrThrow({ where: { name: category } })).id,
    fundId: (await prisma.fund.findFirstOrThrow({ where: { kind: 'GENERAL' } })).id,
    amountCents: cents,
    expenseOn: day(0),
    payeeName: payee,
    beneficiaryPersonId: personId(who),
    description,
  });
  await expenses.submit(treasurer, id);
}
