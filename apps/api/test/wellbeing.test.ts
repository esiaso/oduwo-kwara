import type { CaseView, CheckInPlanView, CheckInSuggestion, DirectoryPage, EventView, HomeSummary, MemberWelfare } from '@family/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, formatDate, today } from '../src/common/dates.js';
import { asOwner, type Client, register, TestApp } from './helpers.js';

type Name = 'admin' | 'clerk' | 'treasurer' | 'committee' | 'committee2' | 'auditor' | 'member' | 'helper';

let t: TestApp;
const as = {} as Record<Name, Client>;
const user = {} as Record<Name, string>;
const id: Record<string, string> = {};
const day = (offset: number) => formatDate(addDays(today(), offset));
const SECRET = 'Has been treated for a private illness';

const caseBody = (more: object = {}) => ({
  personId: id.old, kind: 'ILLNESS', summary: SECRET, contactId: user.helper, followUpOn: day(0), ...more,
});
const openCase = async (more: object = {}): Promise<string> =>
  (await as.clerk.post('/api/welfare/cases').send(caseBody(more)).expect(201)).body.id;
const view = async (client: Client, caseId: string): Promise<CaseView> =>
  (await client.get(`/api/welfare/cases/${caseId}`).expect(200)).body;
const plans = async (client: Client): Promise<CheckInPlanView[]> => (await client.get('/api/welfare/check-ins').expect(200)).body;
const membership = (who: string, status: string) =>
  as.clerk.post(`/api/people/${id[who]}/membership/status`).send({ status, effectiveOn: day(0), reason: 'Test' });

beforeAll(async () => {
  t = await TestApp.start();
  user.clerk = (await t.addUser('clerk@test.example', ['CLERK'])).id;
  as.clerk = await t.signIn('clerk@test.example');
  id.old = await register(as.clerk, 'Old Man', { born: '1940-01-01', founder: true, member: true });
  id.widow = await register(as.clerk, 'Widow Woman', { gender: 'FEMALE', born: '1960-01-01', spouse: id.old, member: true });
  id.son = await register(as.clerk, 'Grown Son', { born: '1985-01-01', parents: [id.old], member: true });
  id.wife = await register(as.clerk, 'Quiet Wife', { gender: 'FEMALE', born: '1987-01-01', spouse: id.son });
  id.child = await register(as.clerk, 'Small Child', { born: '2016-01-01', parents: [id.son, id.wife], member: true, consentBy: id.son });
  id.helper = await register(as.clerk, 'Kind Helper', { gender: 'FEMALE', born: '1988-01-01', parents: [id.old], member: true });
  for (const [name, roles, person] of [
    ['admin', ['ADMIN']],
    ['treasurer', ['TREASURER']],
    ['committee', ['COMMITTEE'], id.helper],
    ['auditor', ['AUDITOR']],
    ['member', ['MEMBER'], id.son],
  ] as [Name, ('ADMIN' | 'TREASURER' | 'COMMITTEE' | 'AUDITOR' | 'MEMBER')[], string?][]) {
    user[name] = (await t.addUser(`${name}@test.example`, roles, person)).id;
    as[name] = await t.signIn(`${name}@test.example`);
  }
  user.helper = user.committee;
  as.helper = as.committee;
  const cousin = await register(as.clerk, 'Free Cousin', { born: '1970-01-01', parents: [id.old], member: true });
  user.committee2 = (await t.addUser('committee2@test.example', ['COMMITTEE'], cousin)).id;
  as.committee2 = await t.signIn('committee2@test.example');
});
afterAll(() => t.stop());

describe('welfare cases', () => {
  let caseId: string;

  it('only opens for an active member, and says why not', async () => {
    const nonMember = await as.clerk.post('/api/welfare/cases').send(caseBody({ personId: id.wife })).expect(409);
    expect(nonMember.body.message).toContain('not a registered member');
    await as.clerk.post('/api/welfare/needs').send({ personId: id.wife, kind: 'ILLNESS', since: day(0) }).expect(409);
    await as.clerk
      .post('/api/welfare/check-ins')
      .send({ members: [{ personId: id.wife, reason: 'UNWELL' }], everyDays: 7, assignedToId: user.helper, nextDueOn: day(0) })
      .expect(409);
  });

  it('needs a contact person who can sign in and is not the member', async () => {
    await as.clerk.post('/api/welfare/cases').send(caseBody({ contactId: user.auditor })).expect(409);
    await as.clerk.post('/api/welfare/cases').send(caseBody({ personId: id.helper })).expect(409);
  });

  it('is seen by clerks, administrators and the contact person only', async () => {
    caseId = await openCase();
    for (const client of [as.clerk, as.admin, as.helper]) expect((await view(client, caseId)).summary).toBe(SECRET);
    for (const client of [as.treasurer, as.auditor, as.member, as.committee2]) {
      await client.get(`/api/welfare/cases/${caseId}`).expect(404);
      expect((await client.get('/api/welfare/cases').expect(200)).body.total).toBe(0);
      await client.post(`/api/welfare/cases/${caseId}/close`).send({ outcome: 'No' }).expect(404);
    }
    await as.member.get(`/api/welfare/members/${id.old}`).expect(403);
    await as.helper.post('/api/welfare/cases').send(caseBody()).expect(403);
  });

  it('tells the contact person, and puts the follow-up on their home page', async () => {
    const notices = (await as.helper.get('/api/notices').expect(200)).body;
    expect(notices[0].text).toContain('contact person for welfare case W-0001');
    const home: HomeSummary = (await as.helper.get('/api/home').expect(200)).body;
    expect(home.tasks.find((task) => task.label === 'Welfare cases to follow up')?.count).toBe(1);
  });

  it('keeps notes encrypted, and out of the activity log', async () => {
    const { rows } = await asOwner('SELECT summary_encrypted FROM welfare_cases');
    expect(rows[0].summary_encrypted).not.toContain('illness');
    const log = JSON.stringify((await as.admin.get('/api/audit?page=1&entity=welfare_case').expect(200)).body);
    expect(log).toContain('W-0001');
    expect(log).not.toContain('private illness');
    expect(log).not.toContain('Old Man');
    const masked = JSON.stringify((await as.auditor.get('/api/audit?page=1&entity=welfare_case').expect(200)).body);
    expect(masked).not.toContain('ILLNESS');
  });

  it('records support, and never changes it afterwards', async () => {
    await as.helper
      .post(`/api/welfare/cases/${caseId}/support`)
      .send({ givenOn: day(0), note: 'Took him to the clinic', valueCents: 50_000, followUpOn: day(7) })
      .expect(204);
    const own = await view(as.helper, caseId);
    expect(own.support).toMatchObject([{ note: 'Took him to the clinic', valueCents: 50_000 }]);
    expect(own).toMatchObject({ followUpOn: day(7), isDue: false, canEdit: false, canSupport: true });
    await expect(t.prisma.caseSupport.updateMany({ data: { valueCents: 1 } })).rejects.toThrow();
  });

  it('stops support when the membership lapses, but keeps the history and can be closed', async () => {
    await membership('old', 'SUSPENDED').expect(204);
    const refused = await as.helper.post(`/api/welfare/cases/${caseId}/support`).send({ givenOn: day(0), note: 'More' }).expect(409);
    expect(refused.body.message).toContain('membership is suspended');
    expect(await view(as.clerk, caseId)).toMatchObject({ canSupport: false, blocked: expect.stringContaining('suspended') });
    await expect(asOwner(`INSERT INTO welfare_needs (id, membership_id, kind, since, recorded_by_id)
      SELECT gen_random_uuid(), id, 'OTHER', now(), '${user.clerk}' FROM memberships WHERE person_id = '${id.old}'`)).rejects.toThrow('support_needs_active_member');
    await as.helper.post(`/api/welfare/cases/${caseId}/close`).send({ outcome: 'He recovered' }).expect(204);
    expect(await view(as.clerk, caseId)).toMatchObject({ status: 'CLOSED', outcome: 'He recovered', support: [{ valueCents: 50_000 }] });
    await as.clerk.post(`/api/welfare/cases/${caseId}/support`).send({ givenOn: day(0), note: 'Late' }).expect(409);
    await membership('old', 'ACTIVE').expect(204);
  });
});

describe('check-ins', () => {
  const suggestions = async (): Promise<CheckInSuggestion[]> =>
    (await as.clerk.get('/api/welfare/check-ins/suggestions').expect(200)).body;
  const plan = (personId: string | undefined, reason: string, due = -3) =>
    as.clerk
      .post('/api/welfare/check-ins')
      .send({ members: [{ personId, reason }], everyDays: 30, assignedToId: user.helper, nextDueOn: day(due) });

  it('suggests elderly and unwell members, and drops them once planned', async () => {
    await as.clerk.post('/api/welfare/needs').send({ personId: id.widow, kind: 'ILLNESS', since: day(-10), note: SECRET }).expect(204);
    await as.clerk.post('/api/welfare/needs').send({ personId: id.widow, kind: 'ILLNESS', since: day(-10) }).expect(409);
    const found = (await suggestions()).map((entry) => `${entry.person.fullName} ${entry.reason}`);
    expect(found).toEqual(['Old Man ELDERLY', 'Widow Woman UNWELL']);
    await plan(id.old, 'ELDERLY').expect(204);
    await plan(id.old, 'ELDERLY').expect(409);
    expect(await suggestions()).toHaveLength(1);
  });

  it('flags overdue ones to the helper and the clerk, and to nobody else', async () => {
    expect(await plans(as.helper)).toMatchObject([{ isOverdue: true, canRecord: true, canEdit: false }]);
    expect(await plans(as.member)).toEqual([]);
    const task = async (client: Client, label: string) =>
      ((await client.get('/api/home').expect(200)).body as HomeSummary).tasks.find((entry) => entry.label === label)?.count;
    expect(await task(as.helper, 'Check-ins for you to make')).toBe(1);
    expect(await task(as.clerk, 'Overdue check-ins by others')).toBe(1);
  });

  it('stays due when nobody was reached, and moves on once someone was', async () => {
    const [own] = await plans(as.helper);
    const done = (body: object, client = as.helper) => client.post(`/api/welfare/check-ins/${own!.id}/done`).send({ doneOn: day(0), ...body });
    await done({ result: 'WELL' }, as.member).expect(404);
    await done({ result: 'NOT_REACHED' }).expect(204);
    expect((await plans(as.helper))[0]!.isOverdue).toBe(true);
    await done({ result: 'NEEDS_HELP', note: 'The roof leaks' }).expect(204);
    expect((await plans(as.helper))[0]).toMatchObject({ isOverdue: false, nextDueOn: day(30), checkIns: [{ result: 'NEEDS_HELP', note: 'The roof leaks' }, {}] });
    const notices = (await as.clerk.get('/api/notices').expect(200)).body;
    expect(notices[0].text).toBe('A check-in found that a member needs help');
  });

  it('stops when the member dies, and suggests the widow', async () => {
    await as.clerk.put(`/api/people/${id.old}/death`).send({ deathDate: day(0) }).expect(204);
    expect(await plans(as.helper)).toEqual([]);
    const found = async () => (await suggestions()).map((entry) => `${entry.person.fullName} ${entry.reason}`);
    expect(await found()).toEqual(['Widow Woman UNWELL']);
    const { needs }: MemberWelfare = (await as.clerk.get(`/api/welfare/members/${id.widow}`).expect(200)).body;
    await as.clerk.post(`/api/welfare/needs/${needs[0]!.id}/end`).expect(204);
    expect(await found()).toEqual(['Widow Woman WIDOWED']);
    const record: MemberWelfare = (await as.clerk.get(`/api/welfare/members/${id.old}`).expect(200)).body;
    expect(record).toMatchObject({ blocked: expect.stringContaining('has died'), cases: [{}], plans: [{ checkIns: [{}, {}] }] });
  });
});

describe('money spent on welfare', () => {
  let expense: string;
  const body = async (more: object = {}) => ({
    categoryId: (await t.prisma.expenseCategory.findFirstOrThrow()).id,
    fundId: (await t.prisma.fund.findUniqueOrThrow({ where: { code: 'GENERAL' } })).id,
    amountCents: 100_000, expenseOn: day(0), payeeName: 'Clinic', description: 'Hospital bill', ...more,
  });

  it('can only be for an active member', async () => {
    const fund = await t.prisma.fund.findUniqueOrThrow({ where: { code: 'GENERAL' } });
    await as.treasurer
      .post('/api/payments/income')
      .send({ fundId: fund.id, kind: 'OPENING_BALANCE', amountCents: 1_000_000, receivedOn: day(0), description: 'Start' })
      .expect(204);
    await as.treasurer.post('/api/expenses').send(await body({ beneficiaryPersonId: id.wife })).expect(409);
    expense = (await as.treasurer.post('/api/expenses').send(await body({ beneficiaryPersonId: id.child })).expect(201)).body.id;
  });

  it('is checked again when it is asked for, approved and paid', async () => {
    await membership('child', 'SUSPENDED').expect(204);
    const refused = await as.treasurer.post(`/api/expenses/${expense}/submit`).expect(409);
    expect(refused.body.message).toContain('Small Child, who has a membership that is suspended');
    await membership('child', 'ACTIVE').expect(204);
    await as.treasurer.post(`/api/expenses/${expense}/submit`).expect(204);

    await membership('child', 'SUSPENDED').expect(204);
    const decide = (client: Client) => client.post(`/api/requests/expense/${expense}/decision`).send({ decision: 'APPROVE' });
    expect((await decide(as.committee)).status).toBe(409);
    await membership('child', 'ACTIVE').expect(204);
    await decide(as.committee).expect(204);
    await decide(as.committee2).expect(204);

    await membership('child', 'SUSPENDED').expect(204);
    const pay = () => as.treasurer.post(`/api/expenses/${expense}/pay`).send({ paidOn: day(0), method: 'CASH' });
    expect((await pay()).status).toBe(409);
    await expect(asOwner(`UPDATE expenses SET status = 'PAID' WHERE id = '${expense}'`)).rejects.toThrow('support_needs_active_member');
    await membership('child', 'ACTIVE').expect(204);
    await pay().expect(204);
  });

  it('cannot be approved by a parent of the member', async () => {
    await t.prisma.userRole.create({ data: { userId: user.member, role: 'COMMITTEE' } });
    const { id: second } = (await as.treasurer.post('/api/expenses').send(await body({ beneficiaryPersonId: id.child })).expect(201)).body;
    await as.treasurer.post(`/api/expenses/${second}/submit`).expect(204);
    await as.member.post(`/api/requests/expense/${second}/decision`).send({ decision: 'APPROVE' }).expect(403);
    await t.prisma.userRole.delete({ where: { userId_role: { userId: user.member, role: 'COMMITTEE' } } });
  });
});

describe('skills directory', () => {
  const entry = (more: object = {}) => ({ isListed: true, helpsWith: ['MENTORSHIP'], about: 'Evenings only', showsContact: false, skills: ['Carpentry'], ...more });
  const list = async (query = ''): Promise<DirectoryPage> => (await as.member.get(`/api/directory?page=1${query}`).expect(200)).body;

  it('lists only adults who agreed, and shares contacts only if they agreed to that too', async () => {
    await as.clerk.put(`/api/people/${id.son}`).send({
      fullName: 'Grown Son', gender: 'MALE', birthDate: '1985-01-01', birthPrecision: 'EXACT', phone: '0700000001', isFounder: false,
    }).expect(204);
    expect((await list()).total).toBe(0);
    await as.member.put(`/api/directory/${id.son}`).send(entry()).expect(204);
    expect((await list('&search=carpentry')).items).toMatchObject([{ skills: ['Carpentry'], phone: null }]);
    await as.member.put(`/api/directory/${id.son}`).send(entry({ showsContact: true })).expect(204);
    expect((await list('&helpsWith=MENTORSHIP')).items[0]!.phone).toBe('+254700000001');
    expect((await list('&helpsWith=JOBS')).total).toBe(0);
    await as.clerk.put(`/api/directory/${id.child}`).send(entry()).expect(409);
    await as.member.put(`/api/directory/${id.widow}`).send(entry()).expect(403);
    await as.auditor.get('/api/directory?page=1').expect(403);
  });

  it('forgets the listing when they change their mind', async () => {
    await as.member.put(`/api/directory/${id.son}`).send(entry({ isListed: false })).expect(204);
    expect((await list()).total).toBe(0);
    expect(await t.prisma.directoryEntry.count()).toBe(0);
  });
});

describe('events and announcements', () => {
  const add = async (date: string, more: object = {}): Promise<string> =>
    (await as.clerk.post('/api/events').send({ kind: 'MEETING', title: 'Family meeting', date, time: '10:00', place: 'Home', ...more }).expect(201)).body.id;
  const event = async (eventId: string): Promise<EventView> => (await as.member.get(`/api/events/${eventId}`).expect(200)).body;

  it('are managed by clerks and seen by everyone', async () => {
    const eventId = await add(day(5));
    await as.member.post('/api/events').send({ kind: 'MEETING', title: 'Mine', date: day(1), time: '10:00' }).expect(403);
    expect(await event(eventId)).toMatchObject({ title: 'Family meeting', startsAt: `${day(5)}T07:00:00.000Z`, canEdit: false });
    await as.clerk.post('/api/announcements').send({ title: 'Water project', body: 'Digging starts', showUntil: day(1) }).expect(204);
    await as.clerk.post('/api/announcements').send({ title: 'Old news', body: 'Gone', showUntil: day(-1) }).expect(204);
    const home: HomeSummary = (await as.member.get('/api/home').expect(200)).body;
    expect(home.events).toHaveLength(1);
    expect(home.announcements.map((entry) => entry.title)).toEqual(['Water project']);
    expect((await as.member.get('/api/announcements').expect(200)).body).toHaveLength(1);
    expect((await as.clerk.get('/api/announcements').expect(200)).body).toHaveLength(2);
  });

  it('record attendance and minutes, for members only', async () => {
    const past = await add(day(-2));
    const mark = (eventId: string, personId: string | undefined, status: string | null) =>
      as.clerk.put(`/api/events/${eventId}/attendance`).send({ changes: [{ personId, status }] });
    await mark(past, id.son, 'PRESENT').expect(204);
    await mark(past, id.widow, 'APOLOGY').expect(204);
    await mark(past, id.wife, 'PRESENT').expect(409);
    await mark(past, id.widow, null).expect(204);
    expect((await event(past)).attendance).toMatchObject([{ person: { fullName: 'Grown Son' }, status: 'PRESENT' }]);
    await as.clerk.put(`/api/events/${past}/minutes`).send({ minutes: 'We agreed to meet again' }).expect(204);
    expect((await event(past)).minutes).toBe('We agreed to meet again');
    await mark(await add(day(9)), id.son, 'PRESENT').expect(409);
  });
});
