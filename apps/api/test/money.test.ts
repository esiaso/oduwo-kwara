import type {
  ExpenseView,
  FundBalance,
  MemberStatement,
  Owing,
  PaymentView,
  RequestView,
  Role,
} from '@family/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDate, today } from '../src/common/dates.js';
import { asOwner, type Client, register, TestApp } from './helpers.js';

type Name =
  | 'admin' | 'clerk' | 'treasurer' | 'second' | 'auditor' | 'member'
  | 'neutral' | 'neutral2' | 'husband' | 'daughter' | 'unlinked' | 'both';

let t: TestApp;
const as = {} as Record<Name, Client>;
const id: Record<string, string> = {};
const fund: Record<string, string> = {};
let category: string;
const now = formatDate(today());
const year = today().getUTCFullYear();
const YEARLY = 100_000;
const EDUCATION = 50_000;

let code = 1000;
const mpesa = () => `SLK4H7${(code += 1)}`;
const pay = (lines: [who: string, fund: string, amount: number][], more: object = {}, client = as.treasurer) =>
  client.post('/api/payments').send({
    paidOn: now,
    amountCents: lines.reduce((sum, [, , amount]) => sum + amount, 0),
    method: 'MPESA',
    reference: mpesa(),
    lines: lines.map(([who, name, amountCents]) => ({ personId: id[who], fundId: fund[name], amountCents })),
    ...more,
  });
const balance = async (name: string) => {
  const { body } = await as.treasurer.get('/api/funds').expect(200);
  return (body as FundBalance[]).find((entry) => entry.id === fund[name])!;
};
const owing = async (who: string): Promise<Owing['funds']> =>
  (await as.treasurer.get(`/api/contributions/owing/${id[who]}`).expect(200)).body.funds;
const expenseBody = (amountCents: number, more: object = {}) => ({
  categoryId: category, fundId: fund.general, amountCents, expenseOn: now,
  payeeName: 'Tent Supplies', payeePersonId: null, description: 'Tents and chairs', ...more,
});
const draft = async (amountCents: number, more: object = {}, client = as.treasurer): Promise<string> =>
  (await client.post('/api/expenses').send(expenseBody(amountCents, more)).expect(201)).body.id;
const submitted = async (amountCents: number, more: object = {}, client = as.treasurer) => {
  const expense = await draft(amountCents, more, client);
  await client.post(`/api/expenses/${expense}/submit`).expect(204);
  return expense;
};
const decide = (who: Name, kind: string, request: string, decision = 'APPROVE', comment?: string) =>
  as[who].post(`/api/requests/${kind}/${request}/decision`).send({ decision, comment });
const expense = async (who: Name, expenseId: string): Promise<ExpenseView> =>
  (await as[who].get(`/api/expenses/${expenseId}`).expect(200)).body;
const waiting = async (who: Name): Promise<RequestView[]> => (await as[who].get('/api/requests/waiting').expect(200)).body;
const payIt = (expenseId: string, client = as.treasurer) =>
  client.post(`/api/expenses/${expenseId}/pay`).send({ paidOn: now, method: 'MPESA', reference: mpesa() });
const setting = (key: string, value: unknown) => as.admin.put(`/api/settings/${key}`).send({ value }).expect(200);

beforeAll(async () => {
  t = await TestApp.start();
  await t.addUser('clerk@test.example', ['CLERK']);
  as.clerk = await t.signIn('clerk@test.example');
  id.founder = await register(as.clerk, 'Founder Person', { born: '1940-01-01', founder: true });
  const child = async (name: string, options: Parameters<typeof register>[2] = {}) =>
    (id[name] = await register(as.clerk, `${name} Person`, { parents: [id.founder!], member: true, ...options }));
  await child('Wife', { gender: 'FEMALE', born: '1975-01-01' });
  id.Husband = await register(as.clerk, 'Husband Person', { born: '1972-01-01', spouse: id.Wife, member: true });
  await child('Daughter', { gender: 'FEMALE', born: '1998-01-01', parents: [id.Wife!, id.Husband] });
  await child('Boy', { born: '2015-01-01', parents: [id.Wife!, id.Husband], consentBy: id.Wife });
  await child('Uncle', { born: '1978-01-01' });
  await child('Aunt', { gender: 'FEMALE', born: '1980-01-01' });
  await child('Cousin', { born: '1995-01-01', parents: [id.Uncle!] });
  await child('Outsider', { born: '1996-01-01', parents: [id.Uncle!], member: false });

  const users: [Name, Role[], string?][] = [
    ['admin', ['ADMIN']],
    ['treasurer', ['TREASURER'], id.Aunt],
    ['second', ['TREASURER']],
    ['auditor', ['AUDITOR']],
    ['member', ['MEMBER'], id.Wife],
    ['neutral', ['COMMITTEE'], id.Uncle],
    ['neutral2', ['COMMITTEE'], id.Cousin],
    ['husband', ['COMMITTEE'], id.Husband],
    ['daughter', ['COMMITTEE'], id.Daughter],
    ['unlinked', ['COMMITTEE']],
    ['both', ['TREASURER', 'COMMITTEE'], id.Outsider],
  ];
  for (const [name, roles, person] of users) {
    await t.addUser(`${name}@test.example`, roles, person);
    as[name] = await t.signIn(`${name}@test.example`);
  }
  const { body: funds } = await as.treasurer.get('/api/funds').expect(200);
  fund.general = funds.find((entry: FundBalance) => entry.kind === 'GENERAL').id;
  fund.education = funds.find((entry: FundBalance) => entry.kind === 'EDUCATION').id;
  category = (await as.treasurer.get('/api/budgets/categories').expect(200)).body[0].id;
});
afterAll(() => t.stop());

describe('yearly contributions', () => {
  it('need amounts first, and are opened only by the treasurer', async () => {
    await as.treasurer.post('/api/contributions/years').send({ year }).expect(409);
    await setting('contributions.yearlyAmount', YEARLY);
    await setting('contributions.educationAmount', EDUCATION);
    await as.admin.post('/api/contributions/years').send({ year }).expect(403);
    const { body } = await as.treasurer.post('/api/contributions/years').send({ year }).expect(201);
    // Seven members, of whom the boy is too young: six people, two funds.
    expect(body.charged).toBe(12);
    await as.treasurer.post('/api/contributions/years').send({ year }).expect(409);
  });

  it('charge a new member at once, and leave children out', async () => {
    id.New = await register(as.clerk, 'New Person', { born: '1990-01-01', parents: [id.Uncle!], member: true });
    expect((await owing('New')).map((entry) => entry.owedCents)).toEqual([YEARLY, EDUCATION]);
    expect((await owing('Boy')).map((entry) => entry.owedCents)).toEqual([0, 0]);
  });

  it('can be undone and opened again without losing payments', async () => {
    await pay([['New', 'general', 30_000]]).expect(201);
    await as.treasurer.post(`/api/contributions/years/${year}/undo`).send({ reason: 'Wrong amount' }).expect(204);
    expect((await owing('New'))[0]).toMatchObject({ owedCents: 0, creditCents: 30_000 });
    await as.treasurer.post('/api/contributions/years').send({ year }).expect(201);
    expect((await owing('New'))[0]).toMatchObject({ owedCents: 70_000, creditCents: 0 });
  });

  it('lock the start of the financial year', async () => {
    await as.admin.put('/api/settings/finance.yearStart').send({ value: '07-01' }).expect(409);
  });

  it('can be excused, with the note kept to those who manage it', async () => {
    const body = { personId: id.Cousin, year, reason: 'HARDSHIP', note: 'Lost their job' };
    await as.neutral.post('/api/contributions/exemptions').send(body).expect(403);
    await as.treasurer.post('/api/contributions/exemptions').send({ ...body, personId: id.Aunt }).expect(403);
    await as.treasurer.post('/api/contributions/exemptions').send(body).expect(204);
    await as.treasurer.post('/api/contributions/exemptions').send({ ...body, fundId: fund.general }).expect(409);
    expect((await owing('Cousin')).map((entry) => entry.owedCents)).toEqual([0, 0]);
    const seen = async (who: Name) => (await as[who].get(`/api/contributions/exemptions?year=${year}`).expect(200)).body;
    expect((await seen('treasurer'))[0].note).toBe('Lost their job');
    expect((await seen('neutral'))[0].note).toBeNull();
    await as.clerk.get(`/api/contributions/exemptions?year=${year}`).expect(403);
    const { body: log } = await as.auditor.get('/api/audit').expect(200);
    expect(JSON.stringify(log)).not.toContain('Lost their job');

    await as.treasurer
      .post(`/api/contributions/exemptions/${(await seen('admin'))[0].id}/end`)
      .send({ reason: 'Working again' })
      .expect(204);
    expect((await owing('Cousin'))[0]!.owedCents).toBe(YEARLY);
  });

  it('are listed by who has paid, part paid or not paid', async () => {
    const status = async (query = '') =>
      (await as.auditor.get(`/api/contributions/status?year=${year}&page=1${query}`).expect(200)).body;
    const all = await status();
    expect(all.counts).toEqual({ PAID: 0, PART: 1, UNPAID: 6, EXEMPT: 1 });
    expect(all.dueCents).toBe(7 * YEARLY);
    expect(all.paidCents).toBe(30_000);
    const part = await status('&state=PART');
    expect(part.items.map((row: { person: { id: string } }) => row.person.id)).toEqual([id.New]);
    const boy = (await status('&state=EXEMPT')).items[0];
    expect(boy.general.reason).toBe('Under 18 when the year began');
    expect((await status('&search=daughter')).total).toBe(1);
  });
});

describe('payments', () => {
  it('are split between members and funds under one reference', async () => {
    const before = await balance('general');
    const { body } = await pay([['Wife', 'general', 60_000], ['Husband', 'general', 40_000], ['Wife', 'education', 50_000]], {
      payerPersonId: id.Outsider,
    }).expect(201);
    id.familyPayment = body.id;
    const receipt: PaymentView = (await as.auditor.get(`/api/payments/${body.id}`).expect(200)).body;
    expect(receipt).toMatchObject({ amountCents: 150_000, payer: 'Outsider Person', isPartial: false });
    expect(receipt.receiptNo).toMatch(/^R-\d{5}$/);
    expect(receipt.lines).toHaveLength(3);
    expect((await balance('general')).balanceCents - before.balanceCents).toBe(100_000);
    expect((await owing('Wife')).map((entry) => entry.owedCents)).toEqual([40_000, 0]);
  });

  it('must add up exactly', async () => {
    await pay([['Wife', 'general', 1000]], { amountCents: 1001 }).expect(400);
    await pay([['Wife', 'general', 1000.5]]).expect(400);
    await pay([['Wife', 'general', 0]]).expect(400);
    await pay([['Wife', 'general', 1000], ['Wife', 'general', 1000]]).expect(400);
  });

  it('are refused by the database too when the split is wrong', async () => {
    const insert = `INSERT INTO payment_allocations SELECT gen_random_uuid(), payment_id, membership_id, fund_id, 5 FROM payment_allocations LIMIT 1`;
    await expect(asOwner(insert)).rejects.toThrow();
  });

  it('refuse a reference that was already used, however it is typed', async () => {
    await pay([['Uncle', 'general', 1000]], { reference: 'QWE4RTY6UI' }).expect(201);
    const again = await pay([['Uncle', 'general', 1000]], { reference: ' qwe4 rty6ui ' }).expect(409);
    expect(again.body.message).toMatch(/already recorded, on receipt R-/);
    const [one, two] = await Promise.all(['a', 'b'].map(() => pay([['Uncle', 'general', 1000]], { reference: 'ZZZ4RTY6UI' })));
    expect([one!.status, two!.status].sort()).toEqual([201, 409]);
    await pay([['Uncle', 'general', 1000]], { reference: null }).expect(400);
    await pay([['Uncle', 'general', 1000]], { method: 'CASH', reference: null }).expect(201);
  });

  it('are recorded once when the same form is sent twice', async () => {
    const send = () => pay([['Uncle', 'general', 1000]], { id: 'b7a3c0de-1111-4222-8333-444455556666', method: 'CASH', reference: null });
    const [first, again] = [await send().expect(201), await send().expect(201)];
    expect(again.body.id).toBe(first.body.id);
  });

  it('are only for members, but anyone can pay', async () => {
    const refused = await pay([['Outsider', 'general', 1000]]).expect(409);
    expect(refused.body.message).toContain('not a registered member');
    await pay([['Uncle', 'general', 1000]], { payerName: 'A family friend' }).expect(201);
    await pay([['Uncle', 'general', 1000]], { paidOn: '2099-01-01' }).expect(400);
  });

  it('from a suspended member only clear what was owed', async () => {
    const change = (status: string) =>
      as.admin.post(`/api/people/${id.New}/membership/status`).send({ status, effectiveOn: now, reason: 'Test' });
    expect((await change('SUSPENDED')).status).toBeLessThan(300);
    const refused = await pay([['New', 'general', 70_001]]).expect(409);
    expect(refused.body.message).toContain('KES 700.00');
    await pay([['New', 'general', 70_000]]).expect(201);
    expect((await change('ACTIVE')).status).toBeLessThan(300);
  });

  it('are recorded only by the treasurer, and seen only by those allowed', async () => {
    for (const who of ['admin', 'clerk', 'member', 'auditor', 'neutral'] as const) {
      await pay([['Uncle', 'general', 1000]], {}, as[who]).expect(403);
    }
    for (const who of ['clerk', 'member', 'neutral'] as const) await as[who].get('/api/payments?page=1').expect(403);
    await as.auditor.get('/api/payments?page=1&search=Outsider').expect(200);
  });

  it('show a member only their own part of a shared receipt', async () => {
    const own: PaymentView = (await as.member.get(`/api/payments/${id.familyPayment}`).expect(200)).body;
    expect(own.isPartial).toBe(true);
    expect(own.amountCents).toBe(110_000);
    expect(own.lines.every((line) => line.person.id === id.Wife)).toBe(true);
    expect(JSON.stringify(own)).not.toContain('Husband');
    const { body } = await pay([['Uncle', 'general', 1000]]).expect(201);
    await as.member.get(`/api/payments/${body.id}`).expect(404);
  });
});

describe('statements', () => {
  it('show charges, payments and what is left', async () => {
    const statement: MemberStatement = (await as.member.get(`/api/contributions/statement/${id.Wife}`).expect(200)).body;
    const [general] = statement.funds;
    expect(general!.owedCents).toBe(40_000);
    expect(general!.lines.at(-1)!.balanceCents).toBe(40_000);
    expect(general!.lines).toHaveLength(2);
  });

  it('are private to the member, their parents while they are young, and finance staff', async () => {
    const path = (who: string) => `/api/contributions/statement/${id[who]}`;
    await as.member.get(path('Boy')).expect(200);
    for (const who of ['Daughter', 'Husband', 'Uncle']) await as.member.get(path(who)).expect(403);
    await as.clerk.get(path('Wife')).expect(403);
    await as.neutral.get(path('Wife')).expect(403);
    await as.auditor.get(path('Wife')).expect(200);
  });
});

describe('spending', () => {
  beforeAll(async () => {
    const income = { fundId: fund.general, kind: 'OPENING_BALANCE', amountCents: 5_000_000, receivedOn: now, description: 'From the old book' };
    await as.neutral.post('/api/payments/income').send(income).expect(403);
    await as.treasurer.post('/api/payments/income').send(income).expect(204);
    await as.treasurer.post('/api/payments/income').send(income).expect(409);
  });

  it('needs two approvals from others before it can be paid', async () => {
    const before = await balance('general');
    const it = await submitted(200_000);
    await payIt(it).expect(409);
    await decide('neutral', 'expense', it).expect(204);
    await decide('neutral', 'expense', it).expect(403);
    await payIt(it).expect(409);
    await decide('husband', 'expense', it).expect(204);
    expect(await balance('general')).toMatchObject({
      balanceCents: before.balanceCents,
      availableCents: before.availableCents - 200_000,
    });
    await payIt(it).expect(204);
    await payIt(it).expect(409);
    expect((await balance('general')).balanceCents).toBe(before.balanceCents - 200_000);
    expect((await expense('auditor', it)).status).toBe('PAID');
    await as.treasurer.put(`/api/expenses/${it}`).send(expenseBody(1)).expect(409);
  });

  it('counts two approvals given at the same moment', async () => {
    const it = await submitted(1000);
    const results = await Promise.all((['neutral', 'neutral2'] as const).map((who) => decide(who, 'expense', it)));
    expect(results.map((result) => result.status)).toEqual([204, 204]);
    expect((await expense('auditor', it)).status).toBe('APPROVED');
  });

  it('is never approved by the person who asked', async () => {
    const it = await submitted(1000, {}, as.both);
    const refused = await decide('both', 'expense', it).expect(403);
    expect(refused.body.message).toContain('You asked for this');
    // The database refuses it as well.
    const { rows } = await asOwner(`SELECT requested_by_id FROM expenses WHERE id = '${it}'`);
    await expect(
      asOwner(`INSERT INTO approvals (id, expense_id, round, user_id, decision) VALUES (gen_random_uuid(), '${it}', 1, '${rows[0].requested_by_id}', 'APPROVE')`),
    ).rejects.toThrow('not_own_request');
  });

  it('is never approved by the payee, or their child, husband or wife', async () => {
    const it = await submitted(1000, { payeeName: 'Wife Person', payeePersonId: id.Wife });
    for (const who of ['husband', 'unlinked'] as const) await decide(who, 'expense', it).expect(403);
    const toUncle = await submitted(1000, { payeeName: 'Uncle Person', payeePersonId: id.Uncle });
    await decide('neutral', 'expense', toUncle).expect(403);
    const toBoy = await submitted(1000, { payeeName: 'Boy Person', payeePersonId: id.Boy });
    await decide('husband', 'expense', toBoy).expect(403);
    const view = (await waiting('husband')).find((request) => request.id === it)!;
    expect(view).toMatchObject({ canDecide: false });
    expect(view.cannotDecide).toContain('husband or wife');
  });

  it('is not paid by someone who approved it', async () => {
    const it = await submitted(1000);
    await decide('both', 'expense', it).expect(204);
    await decide('neutral', 'expense', it).expect(204);
    await payIt(it, as.both).expect(403);
    await payIt(it, as.second).expect(204);
  });

  it('loses its approvals when it is changed', async () => {
    const it = await submitted(1000);
    await decide('neutral', 'expense', it).expect(204);
    await as.second.put(`/api/expenses/${it}`).send(expenseBody(9000)).expect(403);
    await as.treasurer.put(`/api/expenses/${it}`).send(expenseBody(9000)).expect(204);
    expect(await expense('auditor', it)).toMatchObject({ status: 'DRAFT', request: null });
    expect((await expense('auditor', it)).earlierApprovals).toHaveLength(1);
    await as.treasurer.post(`/api/expenses/${it}/submit`).expect(204);
    await decide('neutral', 'expense', it).expect(204);
    expect((await expense('auditor', it)).status).toBe('SUBMITTED');
    await as.treasurer.delete(`/api/expenses/${it}`).expect(409);
  });

  it('needs a reason to be rejected', async () => {
    const it = await submitted(1000);
    await decide('neutral', 'expense', it, 'REJECT').expect(400);
    await decide('neutral', 'expense', it, 'REJECT', 'Get a cheaper quote').expect(204);
    await decide('neutral2', 'expense', it).expect(409);
    expect((await expense('treasurer', it)).status).toBe('REJECTED');
  });

  it('cannot go beyond the fund, counting what is already promised', async () => {
    const { availableCents } = await balance('general');
    const tooMuch = await draft(availableCents + 1);
    const refused = await as.treasurer.post(`/api/expenses/${tooMuch}/submit`).expect(409);
    expect(refused.body.message).toContain('not enough');
    await as.treasurer.delete(`/api/expenses/${tooMuch}`).expect(204);

    // Both fit alone, but not together.
    const [one, two] = [await submitted(availableCents - 10), await submitted(availableCents - 10)];
    for (const it of [one, two]) await decide('neutral', 'expense', it).expect(204);
    const last = await Promise.all([one, two].map((it) => decide('neutral2', 'expense', it)));
    expect(last.map((result) => result.status).sort()).toEqual([204, 409]);
    const approved = last[0]!.status === 204 ? one : two;
    // Free the money again for the other tests.
    await as.treasurer.put(`/api/expenses/${approved}`).send(expenseBody(1)).expect(204);
  });

  it('keeps receipts, and offers a PDF only as a download', async () => {
    const it = await draft(1000);
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    await as.treasurer.put(`/api/expenses/${it}/receipt`).attach('receipt', Buffer.from('<script>'), 'x.png').expect(400);
    await as.neutral.put(`/api/expenses/${it}/receipt`).attach('receipt', pdf, 'r.pdf').expect(403);
    await as.treasurer.put(`/api/expenses/${it}/receipt`).attach('receipt', pdf, 'r.pdf').expect(204);
    const got = await as.auditor.get(`/api/expenses/${it}/receipt`).expect(200);
    expect(got.headers['content-disposition']).toContain('attachment');
    await as.member.get(`/api/expenses/${it}/receipt`).expect(403);
  });

  it('is compared with the budget', async () => {
    await as.neutral.put('/api/budgets').send({ year, categoryId: category, fundId: fund.general, amountCents: 1 }).expect(403);
    await as.treasurer.put('/api/budgets').send({ year, categoryId: category, fundId: fund.general, amountCents: 900_000 }).expect(204);
    const { body } = await as.neutral.get(`/api/budgets?year=${year}`).expect(200);
    expect(body[0]).toMatchObject({ budgetCents: 900_000, spentCents: 201_000, committedCents: 1000 });
  });
});

describe('moving money between funds', () => {
  it('needs a reason and approval', async () => {
    const body = { fromFundId: fund.general, toFundId: fund.education, amountCents: 100_000, reason: 'Bursary season' };
    await as.treasurer.post('/api/requests/transfers').send({ ...body, reason: ' ' }).expect(400);
    await as.treasurer.post('/api/requests/transfers').send({ ...body, toFundId: fund.general }).expect(400);
    await as.treasurer.post('/api/requests/transfers').send(body).expect(204);
    const [before, toBefore] = [await balance('general'), await balance('education')];
    const request = (await waiting('neutral')).find((entry) => entry.kind === 'transfer')!;
    await decide('neutral', 'transfer', request.id).expect(204);
    expect((await balance('general')).balanceCents).toBe(before.balanceCents);
    await decide('unlinked', 'transfer', request.id).expect(204);
    expect((await balance('general')).balanceCents).toBe(before.balanceCents - 100_000);
    expect((await balance('education')).balanceCents).toBe(toBefore.balanceCents + 100_000);
  });
});

describe('correcting mistakes', () => {
  it('adds an opposite entry after a second person approves, and never edits', async () => {
    const reference = mpesa();
    const { body } = await pay([['Uncle', 'general', 77_000]], { reference }).expect(201);
    const before = await balance('general');
    const owed = (await owing('Uncle'))[0]!;
    const ask = () => as.treasurer.post('/api/requests/reversals').send({ paymentId: body.id, reason: 'Wrong member' });
    await ask().expect(204);
    await ask().expect(409);
    const request = (await waiting('neutral2')).find((entry) => entry.kind === 'reversal')!;
    // The uncle, and his son, are affected by it.
    await decide('neutral', 'reversal', request.id).expect(403);
    await decide('neutral2', 'reversal', request.id).expect(204);
    expect((await balance('general')).balanceCents).toBe(before.balanceCents - 77_000);
    const after = (await owing('Uncle'))[0]!;
    expect(after.owedCents - after.creditCents - (owed.owedCents - owed.creditCents)).toBe(77_000);
    await ask().expect(409);
    // The corrected payment can use the same M-Pesa code.
    await pay([['Aunt', 'general', 77_000]], { reference }).expect(201);
    const { rows } = await asOwner(`SELECT count(*)::int AS n FROM ledger_entries WHERE payment_id = '${body.id}'`);
    expect(rows[0].n).toBe(1);
  });

  it('is not approved by the person who recorded the payment', async () => {
    const { body } = await pay([['Aunt', 'general', 1000]], {}, as.both).expect(201);
    await as.treasurer.post('/api/requests/reversals').send({ paymentId: body.id, reason: 'Twice' }).expect(204);
    const request = (await waiting('both')).find((entry) => entry.href?.endsWith(body.id))!;
    expect(request.cannotDecide).toContain('You recorded this payment');
    await decide('both', 'reversal', request.id).expect(403);
  });

  it('puts the money of a reversed expense back', async () => {
    const it = await submitted(5000);
    for (const who of ['neutral', 'neutral2'] as const) await decide(who, 'expense', it).expect(204);
    const reverse = () => as.treasurer.post('/api/requests/reversals').send({ expenseId: it, reason: 'Refunded' });
    await reverse().expect(409);
    await payIt(it).expect(204);
    const before = await balance('general');
    await reverse().expect(204);
    const request = (await waiting('neutral')).find((entry) => entry.href?.endsWith(it))!;
    await decide('neutral', 'reversal', request.id).expect(204);
    expect((await balance('general')).balanceCents).toBe(before.balanceCents + 5000);
    expect((await expense('auditor', it)).isReversed).toBe(true);
  });

  it('is the only way: the database refuses changes to posted money', async () => {
    await expect(asOwner('UPDATE payments SET amount_cents = amount_cents + 1')).rejects.toThrow('posted_record_is_permanent');
    await expect(t.prisma.ledgerEntry.updateMany({ data: { amountCents: 1 } })).rejects.toThrow();
    await expect(t.prisma.ledgerEntry.deleteMany()).rejects.toThrow();
    await expect(t.prisma.payment.deleteMany()).rejects.toThrow();
    await expect(t.prisma.approval.deleteMany()).rejects.toThrow();
  });
});

describe('appeals', () => {
  let appeal: string;

  it('help only active members, and keep their money apart', async () => {
    const body = { name: 'Hospital bill', kind: 'MEDICAL', description: 'Surgery', targetCents: 500_000 };
    await as.treasurer.post('/api/appeals').send({ ...body, beneficiaryPersonId: id.Outsider }).expect(409);
    await as.neutral.post('/api/appeals').send({ ...body, beneficiaryPersonId: id.Wife }).expect(403);
    appeal = (await as.treasurer.post('/api/appeals').send({ ...body, beneficiaryPersonId: id.Wife }).expect(201)).body.id;
    fund.appeal = (await as.treasurer.get('/api/appeals').expect(200)).body[0].fund.id;
    const general = await balance('general');
    await pay([['Uncle', 'appeal', 300_000]]).expect(201);
    expect((await balance('general')).balanceCents).toBe(general.balanceCents);
    const [seen] = (await as.member.get('/api/appeals').expect(200)).body;
    expect(seen).toMatchObject({ raisedCents: 300_000, balanceCents: null });
    await as.clerk.get('/api/appeals').expect(403);
  });

  it('stop and explain when the membership lapses, at approval and at payment', async () => {
    const change = (status: string) =>
      as.admin.post(`/api/people/${id.Wife}/membership/status`).send({ status, effectiveOn: now, reason: 'Test' });
    const it = await submitted(100_000, { fundId: fund.appeal });
    await decide('husband', 'expense', it).expect(403);
    await decide('daughter', 'expense', it).expect(204);
    await change('SUSPENDED');
    const refused = await decide('neutral', 'expense', it).expect(409);
    expect(refused.body.message).toContain('Wife Person, who has a membership that is suspended');
    await change('ACTIVE');
    await decide('neutral', 'expense', it).expect(204);
    await change('SUSPENDED');
    await payIt(it).expect(409);
    await change('ACTIVE');
    await payIt(it).expect(204);
  });

  it('take no more gifts once closed', async () => {
    await as.treasurer.post(`/api/appeals/${appeal}/close`).expect(204);
    await pay([['Uncle', 'appeal', 1000]]).expect(409);
  });
});

describe('the books', () => {
  it('agree: every fund equals the sum of what went in and out', async () => {
    const { rows } = await asOwner(`
      SELECT (SELECT sum(amount_cents) FROM ledger_entries)::bigint AS ledger,
        (SELECT sum(amount_cents) FROM payments WHERE reversed_at IS NULL)
        + (SELECT sum(amount_cents) FROM other_income WHERE reversed_at IS NULL)
        - (SELECT sum(amount_cents) FROM expenses WHERE status = 'PAID' AND reversed_at IS NULL) AS records`);
    expect(Number(rows[0].ledger)).toBe(Number(rows[0].records));
  });

  it('are closed to clerks and ordinary members', async () => {
    for (const who of ['clerk', 'member'] as const) {
      for (const path of ['funds', `funds/${fund.general}/ledger?page=1`, 'expenses?page=1', 'requests/moves', `budgets?year=${year}`]) {
        await as[who].get(`/api/${path}`).expect(403);
      }
    }
    await as.auditor.get(`/api/funds/${fund.general}/ledger?page=1`).expect(200);
    for (const who of ['admin', 'treasurer', 'auditor'] as const) await as[who].get('/api/requests/waiting').expect(403);
  });
});
