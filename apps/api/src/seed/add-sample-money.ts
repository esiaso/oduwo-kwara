import type { INestApplicationContext } from '@nestjs/common';
import type { Actor } from '../common/actor.js';
import { parseDate } from '../common/dates.js';
import { PrismaService } from '../common/prisma.service.js';
import { AppealsService } from '../contributions/appeals.service.js';
import { ContributionsService } from '../contributions/contributions.service.js';
import { PaymentsService } from '../contributions/payments.service.js';
import { BudgetsService } from '../expenses/budgets.service.js';
import { ExpensesService } from '../expenses/expenses.service.js';
import { RequestsService } from '../expenses/requests.service.js';
import { ChargesService } from '../money/charges.service.js';
import {
  SAMPLE_APPEAL,
  SAMPLE_BUDGETS,
  SAMPLE_EXEMPTIONS,
  SAMPLE_EXPENSES,
  SAMPLE_INCOME,
  SAMPLE_PAYMENTS,
  type SamplePayment,
} from './sample-money.js';

/** Uses the same services as the screens, so the sample obeys every rule. */
export async function addSampleMoney(
  app: INestApplicationContext,
  personId: (key: string) => string,
  actors: { treasurer: Actor; committee: Actor[] },
) {
  const prisma = app.get(PrismaService);
  const payments = app.get(PaymentsService);
  const contributions = app.get(ContributionsService);
  const expenses = app.get(ExpensesService);
  const requests = app.get(RequestsService);
  const budgets = app.get(BudgetsService);
  const appeals = app.get(AppealsService);
  const { treasurer, committee } = actors;

  for (const year of [2025, 2026]) await app.get(ChargesService).openYear(treasurer, year);
  const funds = new Map((await prisma.fund.findMany()).map((fund) => [fund.code, fund.id]));
  for (const { fund, ...income } of SAMPLE_INCOME) {
    await payments.addIncome(treasurer, { ...income, fundId: funds.get(fund)! });
  }

  const appeal = await appeals.open(treasurer, {
    kind: SAMPLE_APPEAL.kind,
    name: SAMPLE_APPEAL.name,
    description: SAMPLE_APPEAL.description,
    targetCents: SAMPLE_APPEAL.targetCents,
    beneficiaryPersonId: personId(SAMPLE_APPEAL.who),
  });
  const { fundId: appealFund } = await prisma.appeal.update({
    where: { id: appeal.id },
    data: { createdAt: parseDate(SAMPLE_APPEAL.openedOn) },
  });
  funds.set('APPEAL', appealFund);

  let code = 0;
  /** Looks like an M-Pesa code, but is plainly invented. */
  const reference = () => `SAMPLE${String((code += 1)).padStart(4, '0')}`;
  const record = (payment: SamplePayment) => {
    const lines = payment.lines.flatMap(({ who, general = 0, education = 0, appeal: gift = 0 }) =>
      ([['GENERAL', general], ['EDUCATION', education], ['APPEAL', gift]] as const)
        .filter(([, amountCents]) => amountCents > 0)
        .map(([fund, amountCents]) => ({ personId: personId(who), fundId: funds.get(fund)!, amountCents })),
    );
    return payments.record(treasurer, {
      paidOn: payment.on,
      amountCents: lines.reduce((sum, line) => sum + line.amountCents, 0),
      method: payment.method,
      reference: payment.method === 'CASH' ? null : reference(),
      payerPersonId: payment.payer ? personId(payment.payer) : null,
      payerName: payment.payerName,
      lines,
    });
  };
  for (const payment of SAMPLE_PAYMENTS) await record(payment);

  for (const { who, ...exemption } of SAMPLE_EXEMPTIONS) {
    await contributions.addExemption(treasurer, { ...exemption, personId: personId(who) });
  }

  const categories = new Map((await budgets.categories()).map((category) => [category.name, category.id]));
  for (const { category, cents, year } of SAMPLE_BUDGETS) {
    await budgets.set(treasurer, { year, categoryId: categories.get(category)!, fundId: funds.get('GENERAL')!, amountCents: cents });
  }
  for (const sample of SAMPLE_EXPENSES) {
    const { id } = await expenses.create(treasurer, {
      categoryId: categories.get(sample.category)!,
      fundId: funds.get(sample.fund)!,
      amountCents: sample.cents,
      expenseOn: sample.on,
      payeeName: sample.payee,
      description: sample.description,
    });
    if (sample.status === 'DRAFT') continue;
    await expenses.submit(treasurer, id);
    if (sample.status === 'REJECTED') {
      await requests.decide(committee[0]!, 'expense', id, { decision: 'REJECT', comment: 'Please get a second quotation first' });
    }
    if (sample.status === 'APPROVED' || sample.status === 'PAID') {
      for (const member of committee) await requests.decide(member, 'expense', id, { decision: 'APPROVE' });
    }
    if (sample.status === 'PAID') await expenses.pay(treasurer, id, { paidOn: sample.on, method: 'MPESA', reference: reference() });
  }

  // One payment entered twice and corrected, and one transfer still waiting.
  const twice = await record({ on: '2026-06-10', method: 'MPESA', lines: [{ who: 'ann', general: 200_000, education: 100_000 }] });
  await requests.requestReversal(treasurer, { paymentId: twice.id, reason: 'Entered twice by mistake' });
  const reversal = await prisma.reversal.findFirstOrThrow({ where: { paymentId: twice.id } });
  await requests.decide(committee[1]!, 'reversal', reversal.id, { decision: 'APPROVE' });
  await requests.requestTransfer(treasurer, {
    fromFundId: funds.get('GENERAL')!,
    toFundId: funds.get('EDUCATION')!,
    amountCents: 500_000,
    reason: 'To help with school fees in January',
  });
}
