import type { INestApplicationContext } from '@nestjs/common';
import sharp from 'sharp';
import { ApplicationsService } from '../bursaries/applications.service.js';
import { PayoutsService } from '../bursaries/payouts.service.js';
import { ReviewService } from '../bursaries/review.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, today } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { SchoolsService } from '../education/schools.service.js';
import { StudentsService, thisYear } from '../education/students.service.js';
import { SAMPLE_BURSARIES, SAMPLE_RECORDS, SAMPLE_SCHOOLS } from './sample-education.js';

/** Uses the same services as the screens, so the sample obeys every rule. */
export async function addSampleEducation(
  app: INestApplicationContext,
  personId: (key: string) => string,
  actors: { clerk: Actor; member: Actor; treasurer: Actor; committee: [Actor, Actor] },
) {
  const prisma = app.get(PrismaService);
  const students = app.get(StudentsService);
  const applications = app.get(ApplicationsService);
  const reviews = app.get(ReviewService);
  const payouts = app.get(PayoutsService);
  const { clerk, member, treasurer, committee } = actors;

  const schools = new Map<string, string>();
  for (const school of SAMPLE_SCHOOLS) {
    schools.set(school.name, (await app.get(SchoolsService).saveSchool(clerk, null, { ...school, isActive: true })).id);
  }
  const levels = new Map((await prisma.educationLevel.findMany()).map((level) => [level.name, level.id]));

  for (const record of SAMPLE_RECORDS) {
    await students.save(clerk, personId(record.who), thisYear() + record.year, {
      state: record.state ?? 'IN_SCHOOL',
      schoolId: record.school && schools.get(record.school)!,
      levelId: record.level && levels.get(record.level)!,
      className: record.className,
      isBoarding: record.boarding,
      feesCents: record.fees,
      feeBalanceCents: record.balance,
      performanceNote: record.performance,
      needsSupport: Boolean(record.support),
      supportReason: record.support?.reason,
      supportCents: record.support?.cents,
      outcomeNote: record.outcome,
    });
  }

  const slip = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#e6efe9' } }).png().toBuffer();
  const need = await prisma.scoringCriterion.findFirstOrThrow({ where: { measure: 'MANUAL' }, orderBy: { position: 'asc' } });
  let code = 0;

  for (const sample of SAMPLE_BURSARIES) {
    const applicant = sample.by === 'member' ? member : clerk;
    const record = SAMPLE_RECORDS.find((entry) => entry.who === sample.who && entry.year === sample.year)!;
    const { id } = await applications.create(applicant, {
      personId: personId(sample.who),
      year: thisYear(),
      schoolId: schools.get(record.school!)!,
      className: record.className!,
      feeBalanceCents: record.balance!,
      requestedCents: sample.asks,
      reason: sample.reason,
      household: sample.household,
      otherSupport: sample.other,
    });
    // The screens only take applications for this year and the next.
    if (sample.year !== 0) await prisma.bursaryApplication.update({ where: { id }, data: { year: thisYear() + sample.year } });
    await applications.submit(applicant, id);
    if (sample.until === 'SUBMITTED') continue;

    await reviews.start(committee[0], id);
    if (sample.need) await reviews.score(committee[0], id, { scores: [{ criterionId: need.id, points: sample.need }] });
    const comment = sample.comment!;
    if (sample.until === 'DEFERRED' || sample.until === 'REJECTED') {
      await reviews.decide(committee[0], id, { decision: sample.until === 'DEFERRED' ? 'DEFER' : 'REJECT', comment });
      continue;
    }
    const approval = { decision: 'APPROVE' as const, amountCents: sample.award, comment };
    await reviews.decide(committee[0], id, approval);
    if (sample.until === 'PROPOSED') continue;
    await reviews.decide(committee[1], id, { ...approval, comment: 'I agree' });
    for (const amountCents of sample.pays ?? []) {
      const payment = {
        amountCents,
        paidOn: formatDate(today()),
        method: 'BANK' as const,
        reference: `SAMPLE-B${(code += 1)}`,
        payeeKind: 'SCHOOL' as const,
        payeeName: record.school!,
      };
      await payouts.pay(treasurer, id, payment, slip);
    }
    if (sample.until === 'CONFIRMED') await payouts.confirm(applicant, id);
  }
}
