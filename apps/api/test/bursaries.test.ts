import type {
  BursaryPage,
  BursaryView,
  FundBalance,
  HomeSummary,
  LevelView,
  MemberStatement,
  NoticeView,
  RequestView,
  Role,
  SchoolHistory,
  StudentPage,
} from '@family/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDate, today } from '../src/common/dates.js';
import { asOwner, type Client, register, TestApp } from './helpers.js';

type Name =
  | 'admin' | 'clerk' | 'treasurer' | 'second' | 'auditor' | 'mother' | 'stranger'
  | 'uncle' | 'cousin' | 'father' | 'both';

let t: TestApp;
const as = {} as Record<Name, Client>;
const id: Record<string, string> = {};
let education: string;
let school: string;
let level: string;
let picture: Buffer;
const now = formatDate(today());
const year = today().getUTCFullYear();
const KES = 100;

const record = (more: object = {}) => ({
  state: 'IN_SCHOOL', schoolId: school, levelId: level, className: 'Grade 5',
  feesCents: 40_000 * KES, feeBalanceCents: 30_000 * KES, ...more,
});
const saveRecord = (who: string, forYear: number, more: object = {}, client = as.clerk) =>
  client.put(`/api/education/students/${id[who]}/${forYear}`).send(record(more));
const students = async (query = ''): Promise<StudentPage> =>
  (await as.clerk.get(`/api/education/students?year=${year}${query}`).expect(200)).body;
const names = (page: StudentPage) => page.items.map((row) => row.person.fullName);

const body = (who: string, more: object = {}) => ({
  personId: id[who], year, schoolId: school, className: 'Grade 5', feeBalanceCents: 30_000 * KES,
  requestedCents: 20_000 * KES, reason: 'Fees are behind', household: 'One income for six people', ...more,
});
const fields = (more: object = {}) => {
  const { personId: _person, year: _year, ...rest } = body('Child', more);
  return rest;
};
const apply = (client: Client, who: string, more: object = {}) => client.post('/api/bursaries').send(body(who, more));
const view = async (client: Client, bursary: string): Promise<BursaryView> =>
  (await client.get(`/api/bursaries/${bursary}`).expect(200)).body;
const submitted = async (client: Client, who: string, more: object = {}): Promise<string> => {
  const { body: created } = await apply(client, who, more).expect(201);
  await client.post(`/api/bursaries/${created.id}/submit`).expect(204);
  return created.id;
};
const underReview = async (client: Client, who: string, more: object = {}) => {
  const bursary = await submitted(client, who, more);
  await as.uncle.post(`/api/bursaries/${bursary}/review`).expect(204);
  return bursary;
};
const decide = (who: Name, bursary: string, amount: number | null, decision = 'APPROVE', comment = 'It is fair') =>
  as[who].post(`/api/bursaries/${bursary}/decision`).send({ decision, amountCents: amount && amount * KES, comment });
const pay = (bursary: string, amount: number, more: object = {}, client = as.treasurer, proof: Buffer | null = picture) => {
  const call = client.post(`/api/bursaries/${bursary}/payments`);
  const all = { amountCents: amount * KES, paidOn: now, method: 'BANK', reference: 'FT100', payeeKind: 'SCHOOL', payeeName: 'Lake School', ...more };
  for (const [key, value] of Object.entries(all)) call.field(key, String(value));
  return proof ? call.attach('proof', proof, 'proof.png') : call;
};
const fund = async (): Promise<FundBalance> =>
  ((await as.treasurer.get('/api/funds').expect(200)).body as FundBalance[]).find((entry) => entry.kind === 'EDUCATION')!;
const notices = async (client: Client): Promise<NoticeView[]> => (await client.get('/api/notices').expect(200)).body;
const setting = (key: string, value: unknown) => as.admin.put(`/api/settings/${key}`).send({ value }).expect(200);

beforeAll(async () => {
  t = await TestApp.start();
  picture = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#fff' } }).png().toBuffer();
  await t.addUser('clerk@test.example', ['CLERK']);
  as.clerk = await t.signIn('clerk@test.example');
  id.Founder = await register(as.clerk, 'Founder Person', { born: '1940-01-01', founder: true });
  const child = async (name: string, options: Parameters<typeof register>[2] = {}) =>
    (id[name] = await register(as.clerk, `${name} Person`, { parents: [id.Founder!], member: true, ...options }));
  await child('Mother', { gender: 'FEMALE', born: '1978-01-01' });
  id.Father = await register(as.clerk, 'Father Person', { born: '1975-01-01', spouse: id.Mother, member: true });
  const both = [id.Mother!, id.Father];
  await child('Child', { born: `${year - 11}-01-01`, parents: both, consentBy: id.Mother });
  await child('Grown', { born: `${year - 21}-01-01`, parents: both });
  await child('Unregistered', { born: `${year - 9}-01-01`, parents: both, member: false });
  await child('Uncle', { born: '1972-01-01' });
  await child('Cousin', { born: '1996-01-01', parents: [id.Uncle!] });
  await child('Third', { born: '1995-01-01', parents: [id.Uncle!] });
  await child('Stranger', { born: '1970-01-01' });
  await child('Orphan', { born: `${year - 15}-01-01`, parents: [id.Stranger!], consentBy: id.Stranger });

  const users: [Name, Role[], string?][] = [
    ['admin', ['ADMIN']],
    ['treasurer', ['TREASURER']],
    ['second', ['TREASURER']],
    ['auditor', ['AUDITOR']],
    ['mother', ['MEMBER'], id.Mother],
    ['stranger', ['MEMBER'], id.Stranger],
    ['uncle', ['COMMITTEE'], id.Uncle],
    ['cousin', ['COMMITTEE'], id.Cousin],
    ['father', ['COMMITTEE'], id.Father],
    ['both', ['TREASURER', 'COMMITTEE'], id.Third],
  ];
  for (const [name, roles, person] of users) {
    await t.addUser(`${name}@test.example`, roles, person);
    as[name] = await t.signIn(`${name}@test.example`);
  }
  education = (await fund()).id;
});
afterAll(() => t.stop());

describe('schools and levels', () => {
  it('come with Kenyan levels, and clerks add schools', async () => {
    const { body: levels } = await as.mother.get('/api/education/levels').expect(200);
    expect((levels as LevelView[]).map((entry) => entry.name)).toContain('Junior school (Grade 7 to 9)');
    level = levels[1].id;
    const entry = { name: 'Lake School', place: 'Kisumu', paymentDetails: 'Paybill 100', isActive: true };
    await as.mother.post('/api/education/schools').send(entry).expect(403);
    school = (await as.clerk.post('/api/education/schools').send(entry).expect(201)).body.id;
    await as.clerk.post('/api/education/schools').send(entry).expect(409);
  });

  it('show payment details only to those who need them', async () => {
    expect((await as.mother.get('/api/education/schools').expect(200)).body[0].paymentDetails).toBeNull();
    expect((await as.treasurer.get('/api/education/schools').expect(200)).body[0].paymentDetails).toBe('Paybill 100');
  });
});

describe('school records', () => {
  it('list members of school age who have not been updated this year', async () => {
    const page = await students('&show=MISSING');
    expect(names(page)).toEqual(['Child Person', 'Grown Person', 'Orphan Person']);
    const { body: home } = await as.clerk.get('/api/home').expect(200);
    expect((home as HomeSummary).tasks.find((task) => task.label.startsWith('School records'))?.count).toBe(3);
  });

  it('are kept one for each year by clerks only', async () => {
    await saveRecord('Child', year, {}, as.mother).expect(403);
    await saveRecord('Child', year, { schoolId: null }).expect(400);
    await saveRecord('Unregistered', year).expect(409);
    await saveRecord('Child', year - 1, { className: 'Grade 4' }).expect(204);
    await saveRecord('Child', year).expect(204);
    await saveRecord('Child', year, { feeBalanceCents: 25_000 * KES }).expect(204);
    const { body: history } = await as.mother.get(`/api/education/students/${id.Child}`).expect(200);
    expect((history as SchoolHistory).records.map((row) => [row.year, row.className, row.feeBalanceCents])).toEqual([
      [year, 'Grade 5', 25_000 * KES],
      [year - 1, 'Grade 4', 30_000 * KES],
    ]);
    expect(history).toMatchObject({ canEdit: false, canApply: true });
  });

  it('need a reason from someone out of school, and leave out people who have finished', async () => {
    await saveRecord('Orphan', year, { state: 'OUT_OF_SCHOOL' }).expect(400);
    await saveRecord('Orphan', year, { state: 'OUT_OF_SCHOOL', outcomeNote: 'No fees' }).expect(204);
    await saveRecord('Grown', year - 1, { state: 'COMPLETED', outcomeNote: 'Form 4' }).expect(204);
    expect((await students('&show=MISSING')).total).toBe(0);
    expect((await students()).counts).toMatchObject({ all: 2, inSchool: 1, out: 1 });
    await asOwner(`DELETE FROM school_records WHERE state = 'COMPLETED'`);
  });

  it('are hidden from other members, committee members without an application, and treasurers', async () => {
    for (const who of ['stranger', 'uncle', 'treasurer', 'auditor'] as const) {
      await as[who].get(`/api/education/students/${id.Child}`).expect(403);
    }
    expect((await as.stranger.get(`/api/people/${id.Child}`).expect(200)).body.canSeeSchool).toBe(false);
  });

  it('keep report cards private', async () => {
    const url = `/api/education/students/${id.Child}/${year}/report-card`;
    await as.clerk.put(url).attach('file', picture, 'card.png').expect(204);
    await as.mother.get(url).expect(200).expect('Content-Type', 'image/webp');
    await as.stranger.get(url).expect(403);
  });

  it('excuse a student from that year’s contributions', async () => {
    await setting('contributions.yearlyAmount', 1000 * KES);
    await as.treasurer.post('/api/contributions/years').send({ year }).expect(201);
    // A student who is an adult is charged, then excused by the school record.
    const lines = async () =>
      ((await as.treasurer.get(`/api/contributions/statement/${id.Grown}`).expect(200)).body as MemberStatement).funds[0]!;
    expect((await lines()).owedCents).toBe(1000 * KES);
    await saveRecord('Grown', year, { className: 'Year 2' }).expect(204);
    expect(await lines()).toMatchObject({ owedCents: 0, lines: [{ exempt: 'In school' }] });
  });
});

describe('applying', () => {
  it('is for the student, their parents or a clerk', async () => {
    await apply(as.stranger, 'Child').expect(403);
    const { body: mine } = await as.mother.get('/api/bursaries/students').expect(200);
    expect(mine.map((entry: { person: { fullName: string }; blocked: string | null }) => [entry.person.fullName, !entry.blocked])).toEqual(
      expect.arrayContaining([['Child Person', true], ['Grown Person', true], ['Unregistered Person', false]]),
    );
  });

  it('needs the student to be a member, whatever their parents are', async () => {
    const refused = await apply(as.mother, 'Unregistered').expect(409);
    expect(refused.body.message).toContain('does not cover a child');
  });

  it('starts from the school record, stays private as a draft, and can be discarded', async () => {
    const { body: start } = await as.mother.get(`/api/bursaries/start?person=${id.Child}&year=${year}`).expect(200);
    expect(start).toMatchObject({ blocked: null, record: { className: 'Grade 5' } });
    const { body: draft } = await apply(as.mother, 'Child').expect(201);
    await as.uncle.get(`/api/bursaries/${draft.id}`).expect(404);
    await as.stranger.get(`/api/bursaries/${draft.id}`).expect(404);
    await apply(as.mother, 'Child').expect(409);
    await as.mother.delete(`/api/bursaries/${draft.id}`).expect(204);
  });

  it('checks the membership again on submitting', async () => {
    const { body: draft } = await apply(as.mother, 'Child').expect(201);
    const status = (to: string) =>
      as.clerk.post(`/api/people/${id.Child}/membership/status`).send({ status: to, reason: 'Test', effectiveOn: now }).expect(204);
    await status('SUSPENDED');
    const refused = await as.mother.post(`/api/bursaries/${draft.id}/submit`).expect(409);
    expect(refused.body.message).toContain('suspended');
    await status('ACTIVE');
    await as.mother.delete(`/api/bursaries/${draft.id}`).expect(204);
  });
});

describe('deciding', () => {
  let bursary: string;

  it('is not for the student’s own parents, even on the committee', async () => {
    await as.treasurer.post('/api/payments/income').send({
      fundId: education, kind: 'OPENING_BALANCE', amountCents: 50_000 * KES, receivedOn: now, description: 'Gift',
    }).expect(204);
    bursary = await submitted(as.mother, 'Child');
    await as.father.post(`/api/bursaries/${bursary}/review`).expect(403);
    const own = await view(as.father, bursary);
    expect(own.review).toBeNull();
    expect(own.can.startReview).toBe(false);
  });

  it('starts with a review, which lets the committee read the school history', async () => {
    await decide('uncle', bursary, 10_000).expect(409);
    await as.uncle.post(`/api/bursaries/${bursary}/review`).expect(204);
    await as.uncle.get(`/api/education/students/${id.Child}`).expect(200);
    expect((await notices(as.mother))[0]!.text).toContain('is being reviewed');
  });

  it('is helped by scores that only the committee, administrators and auditors see', async () => {
    const { review } = await view(as.uncle, bursary);
    const suggested = Object.fromEntries(review!.scores.map((score) => [score.criterion.measure, score.suggested]));
    expect(suggested).toEqual({ MANUAL: null, ORPHAN: 0, FEE_BALANCE: 19, PREVIOUS_SUPPORT: 15 });
    const need = review!.scores[0]!.criterion;
    const score = (points: number, who: Name = 'uncle') =>
      as[who].put(`/api/bursaries/${bursary}/scores`).send({ scores: [{ criterionId: need.id, points }] });
    await score(41).expect(400);
    await score(30, 'father').expect(403);
    await score(30).expect(204);
    expect((await view(as.auditor, bursary)).review).toMatchObject({ totalPoints: 30, maxPoints: 100 });
    for (const who of ['mother', 'clerk'] as const) expect((await view(as[who], bursary)).review).toBeNull();
    await as.treasurer.get(`/api/bursaries/${bursary}`).expect(404);
  });

  it('needs reasons, and never awards more than was asked for or the fund holds', async () => {
    await as.uncle.post(`/api/bursaries/${bursary}/decision`).send({ decision: 'APPROVE', amountCents: 100 }).expect(400);
    await decide('uncle', bursary, null).expect(400);
    await decide('uncle', bursary, 20_001).expect(400);
  });

  it('counts approvals of the same amount only', async () => {
    await decide('uncle', bursary, 20_000).expect(204);
    await decide('uncle', bursary, 20_000).expect(403);
    await decide('cousin', bursary, 15_000).expect(204);
    expect(await view(as.uncle, bursary)).toMatchObject({
      status: 'UNDER_REVIEW',
      awardCents: null,
      review: { proposedCents: 15_000 * KES, approvals: [{ amountCents: 15_000 * KES }], earlier: [{ amountCents: 20_000 * KES }] },
    });
    await decide('uncle', bursary, 15_000).expect(204);
    expect(await view(as.mother, bursary)).toMatchObject({ status: 'APPROVED', awardCents: 15_000 * KES });
    expect(await fund()).toMatchObject({ balanceCents: 50_000 * KES, committedCents: 15_000 * KES, availableCents: 35_000 * KES });
    expect((await notices(as.mother))[0]!.text).toContain('KES 15,000.00');
  });

  it('is enforced by the database too', async () => {
    await expect(asOwner(`UPDATE bursary_applications SET award_cents = 2000000 WHERE id = '${bursary}'`)).rejects.toThrow('award_is_permanent');
    const other = await underReview(as.clerk, 'Orphan');
    await expect(
      asOwner(`UPDATE bursary_applications SET status = 'APPROVED', award_cents = 100 WHERE id = '${other}'`),
    ).rejects.toThrow('not_enough_approvals');
  });

  it('can put an application off with a reason, take it up again, or turn it down', async () => {
    const { body } = await as.uncle.get('/api/bursaries?status=UNDER_REVIEW').expect(200);
    const other = (body as BursaryPage).items[0]!.id;
    await decide('uncle', other, null, 'DEFER', 'Bring the fee structure').expect(204);
    expect(await view(as.clerk, other)).toMatchObject({ status: 'DEFERRED', decisionReason: 'Bring the fee structure' });
    expect((await view(as.uncle, other)).can.startReview).toBe(true);
    await as.uncle.post(`/api/bursaries/${other}/review`).expect(204);
    await decide('uncle', other, null, 'REJECT', 'Not in school').expect(204);
    expect(await view(as.clerk, other)).toMatchObject({ status: 'REJECTED', decisionReason: 'Not in school', can: { appeal: true } });
  });

  it('starts again when the application is changed', async () => {
    const other = await underReview(as.mother, 'Grown');
    await decide('uncle', other, 5_000).expect(204);
    await as.clerk.put(`/api/bursaries/${other}`).send(fields()).expect(403);
    await as.mother.put(`/api/bursaries/${other}`).send(fields({ requestedCents: 6_000 * KES })).expect(204);
    await as.mother.post(`/api/bursaries/${other}/submit`).expect(204);
    await as.cousin.post(`/api/bursaries/${other}/review`).expect(204);
    await decide('cousin', other, 5_000).expect(204);
    expect((await view(as.uncle, other)).status).toBe('UNDER_REVIEW');
    await setting('bursary.yearlyLimit', 4_000 * KES);
    expect((await decide('uncle', other, 5_000).expect(409)).body.message).toContain('yearly limit');
    await setting('bursary.yearlyLimit', 0);
    await decide('uncle', other, null, 'REJECT', 'Enough support elsewhere').expect(204);
  });
});

describe('appeals', () => {
  it('are allowed once, by the family, and are not appealed again', async () => {
    const { body } = await as.mother.get('/api/bursaries?status=REJECTED').expect(200);
    const first = (body as BursaryPage).items[0]!.id;
    const appeal = (client: Client, target = first) =>
      client.post(`/api/bursaries/${target}/appeal`).send({ requestedCents: 5_000 * KES, reason: 'That support ended' });
    await appeal(as.stranger).expect(403);
    const { body: created } = await appeal(as.mother).expect(201);
    await appeal(as.mother).expect(409);
    await as.mother.post(`/api/bursaries/${created.id}/submit`).expect(204);
    await as.uncle.post(`/api/bursaries/${created.id}/review`).expect(204);
    await decide('uncle', created.id, null, 'REJECT', 'Same as before').expect(204);
    await appeal(as.mother, created.id).expect(409);
  });
});

describe('paying', () => {
  let bursary: string;
  const status = async () => (await view(as.treasurer, bursary)).status;

  it('needs proof, a treasurer who did not approve it, and no more than the award', async () => {
    const { body } = await as.treasurer.get('/api/bursaries').expect(200);
    bursary = (body as BursaryPage).items[0]!.id;
    const seen = await view(as.treasurer, bursary);
    expect(seen).toMatchObject({ details: null, review: null, schoolPaymentDetails: 'Paybill 100', can: { pay: true } });
    await pay(bursary, 5_000, {}, as.treasurer, null).expect(400);
    await pay(bursary, 5_000, {}, as.mother).expect(403);
    await pay(bursary, 15_001).expect(409);
    await pay(bursary, 5_000, { payeeKind: 'FAMILY', payeeName: 'Mother Person' }).expect(400);
  });

  it('takes instalments from the Education Fund and follows them to the end', async () => {
    await pay(bursary, 5_000).expect(204);
    expect(await fund()).toMatchObject({ balanceCents: 45_000 * KES, committedCents: 10_000 * KES, availableCents: 35_000 * KES });
    expect(await status()).toBe('APPROVED');
    await as.mother.post(`/api/bursaries/${bursary}/confirm`).expect(409);
    await pay(bursary, 10_000, { payeeKind: 'FAMILY', payeeName: 'Mother Person', payeeReason: 'Uniform and books' }).expect(204);
    expect(await status()).toBe('DISBURSED');
    await as.stranger.post(`/api/bursaries/${bursary}/confirm`).expect(403);
    await as.mother.post(`/api/bursaries/${bursary}/confirm`).expect(204);
    const done = await view(as.mother, bursary);
    expect(done).toMatchObject({ status: 'CONFIRMED', paidCents: 15_000 * KES, confirmedBy: 'mother' });
    const proof = `/api/bursaries/${bursary}/payments/${done.payments[0]!.id}/proof`;
    await as.mother.get(proof).expect(200);
    await as.stranger.get(proof).expect(404);
    const { body: ledger } = await as.treasurer.get(`/api/funds/${education}/ledger`).expect(200);
    expect(ledger.items[0]).toMatchObject({ kind: 'BURSARY', href: `/bursaries/${bursary}` });
    await expect(asOwner(`UPDATE bursary_disbursements SET amount_cents = 1`)).rejects.toThrow('posted_record_is_permanent');
  });

  it('is undone by a reversal, after which it can be paid again', async () => {
    const { payments } = await view(as.treasurer, bursary);
    const ask = () => as.treasurer.post('/api/requests/reversals').send({ disbursementId: payments[0]!.id, reason: 'Wrong account' });
    await ask().expect(204);
    await ask().expect(409);
    const { body: waiting } = await as.father.get('/api/requests/waiting').expect(200);
    const request = (waiting as RequestView[])[0]!;
    expect(request).toMatchObject({ canDecide: false, href: `/bursaries/${bursary}`, amountCents: 5_000 * KES });
    await as.uncle.post(`/api/requests/reversal/${request.id}/decision`).send({ decision: 'APPROVE' }).expect(204);
    expect(await view(as.mother, bursary)).toMatchObject({ status: 'APPROVED', paidCents: 10_000 * KES, confirmedAt: null });
    expect(await fund()).toMatchObject({ balanceCents: 40_000 * KES, committedCents: 5_000 * KES });
  });

  it('can return the unpaid rest to the fund', async () => {
    await as.treasurer.post(`/api/bursaries/${bursary}/release`).send({ reason: 'School closed' }).expect(204);
    expect(await status()).toBe('DISBURSED');
    expect(await fund()).toMatchObject({ committedCents: 0, availableCents: 40_000 * KES });
    await pay(bursary, 1).expect(409);
  });

  it('stops when the membership has lapsed, or the payer approved it', async () => {
    // A part award can be appealed for the rest.
    const { body: appeal } = await as.mother
      .post(`/api/bursaries/${bursary}/appeal`)
      .send({ requestedCents: 5_000 * KES, reason: 'Still short' })
      .expect(201);
    await as.mother.post(`/api/bursaries/${appeal.id}/submit`).expect(204);
    await as.uncle.post(`/api/bursaries/${appeal.id}/review`).expect(204);
    await decide('uncle', appeal.id, 5_000).expect(204);
    await decide('both', appeal.id, 5_000).expect(204);
    expect((await pay(appeal.id, 5_000, {}, as.both).expect(403)).body.message).toContain('another treasurer');
    const change = (to: string) =>
      as.clerk.post(`/api/people/${id.Child}/membership/status`).send({ status: to, reason: 'Test', effectiveOn: now }).expect(204);
    await change('SUSPENDED');
    expect((await pay(appeal.id, 5_000).expect(409)).body.message).toContain('suspended');
    await change('ACTIVE');
    await as.treasurer.post(`/api/bursaries/${appeal.id}/release`).send({ reason: 'Paid by someone else' }).expect(204);
    expect((await view(as.mother, appeal.id)).status).toBe('CANCELLED');
  });
});

describe('privacy', () => {
  it('hides the family’s words from auditors in the log, but not from administrators', async () => {
    const log = async (client: Client) => JSON.stringify((await client.get('/api/audit?entity=bursary&page=1').expect(200)).body);
    expect(await log(as.admin)).toContain('One income for six people');
    const seen = await log(as.auditor);
    expect(seen).not.toContain('One income for six people');
    expect(seen).not.toContain('Fees are behind');
  });

  it('shows a member only their own family’s applications and notices', async () => {
    expect((await as.stranger.get('/api/bursaries').expect(200)).body).toMatchObject({ total: 1, fund: null });
    await as.mother.post('/api/notices/read').expect(204);
    expect((await notices(as.mother)).every((notice) => notice.isRead)).toBe(true);
  });
});
