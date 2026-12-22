import { type Dashboard, REPORT_KINDS, REPORT_ROLES, type ReportKind, type ReportView, type Role } from '@family/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDate, today } from '../src/common/dates.js';
import { type Client, register, TestApp } from './helpers.js';

const ROLES = ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'MEMBER', 'AUDITOR'] as const satisfies Role[];
let t: TestApp;
const as = {} as Record<Role, Client>;
const id: Record<string, string> = {};
const now = formatDate(today());
const year = today().getUTCFullYear();

const report = async (kind: ReportKind, query = '', role: Role = 'ADMIN'): Promise<ReportView> =>
  (await as[role].get(`/api/reports/${kind}?${query}`).expect(200)).body;
const dashboard = async (role: Role, query = ''): Promise<Dashboard> => (await as[role].get(`/api/dashboard?${query}`).expect(200)).body;

beforeAll(async () => {
  t = await TestApp.start();
  for (const role of ROLES) {
    await t.addUser(`${role.toLowerCase()}@test.example`, [role]);
    as[role] = await t.signIn(`${role.toLowerCase()}@test.example`);
  }
  const clerk = as.CLERK;
  id.founder = await register(clerk, 'Founder Person', { born: '1940-01-01', founder: true, member: true });
  id.east = await register(clerk, 'East Person', { born: '1970-01-01', parents: [id.founder], member: true });
  id.west = await register(clerk, 'West Person', { gender: 'FEMALE', born: '1972-01-01', parents: [id.founder], member: true });
  id.eastChild = await register(clerk, '=East Child', { born: '1999-01-01', parents: [id.east], member: true });
  id.westChild = await register(clerk, 'West Child', { gender: 'FEMALE', born: '2000-01-01', parents: [id.west] });
  await clerk.put(`/api/people/${id.founder}/death`).send({ deathDate: now }).expect(204);
  for (const [key, value] of [['contributions.yearlyAmount', 100_000], ['contributions.educationAmount', 50_000]] as const) {
    await as.ADMIN.put(`/api/settings/${key}`).send({ value }).expect(200);
  }
  await as.TREASURER.post('/api/contributions/years').send({ year }).expect(201);
  const general = await t.prisma.fund.findUniqueOrThrow({ where: { code: 'GENERAL' } });
  await as.TREASURER
    .post('/api/payments')
    .send({ paidOn: now, amountCents: 40_050, method: 'CASH', lines: [{ personId: id.east, fundId: general.id, amountCents: 40_050 }] })
    .expect(201);
});
afterAll(() => t.stop());

describe('the dashboard', () => {
  it('shows each role only its half', async () => {
    const halves = await Promise.all(
      (['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR'] as const).map(async (role) => {
        const { people, money } = await dashboard(role);
        return [role, people !== null, money !== null];
      }),
    );
    expect(halves).toEqual([
      ['ADMIN', true, true], ['CLERK', true, false], ['TREASURER', false, true], ['COMMITTEE', false, true], ['AUDITOR', false, true],
    ]);
    await as.MEMBER.get('/api/dashboard').expect(403);
  });

  it('counts people, members and money', async () => {
    const { people, money } = await dashboard('ADMIN');
    expect(people).toMatchObject({ total: 5, living: 4, deceased: 1, activeMembers: 3, nonMembers: 1 });
    expect(people!.byGender.map((row) => row.count)).toEqual([1, 2]);
    expect(people!.byGeneration.map((row) => row.count)).toEqual([2, 1]);
    expect(people!.byAge.reduce((sum, row) => sum + row.count, 0)).toBe(3);
    expect(money!.collection.map((row) => [row.dueCents, row.paidCents])).toEqual([[300_000, 40_050], [150_000, 0]]);
    expect(money!.funds.find((row) => row.kind === 'GENERAL')!.balanceCents).toBe(40_050);
  });

  it('can be limited to a branch or a generation', async () => {
    const east = await dashboard('ADMIN', `branch=${id.east}`);
    expect(east.people).toMatchObject({ total: 2, activeMembers: 2 });
    expect(east.money!.collection[0]!.dueCents).toBe(200_000);
    expect((await dashboard('ADMIN', 'generation=3')).people).toMatchObject({ total: 2, activeMembers: 1, nonMembers: 1 });
  });
});

describe('reports', () => {
  it('open only for the roles they are meant for, in every format', async () => {
    for (const kind of REPORT_KINDS) {
      for (const role of ROLES) {
        const allowed = REPORT_ROLES[kind].includes(role) ? 200 : 403;
        expect([kind, role, (await as[role].get(`/api/reports/${kind}`)).status]).toEqual([kind, role, allowed]);
        if (allowed === 403) await as[role].get(`/api/reports/${kind}/file?format=pdf`).expect(403);
      }
    }
  });

  it('list members and non-members', async () => {
    const members = await report('MEMBERS');
    expect(members.tables[0]!.rows.map((row) => row[1])).toEqual(['Founder Person', 'East Person', 'West Person', '=East Child']);
    expect(members.tables[0]!.rows[0]![6]).toBe('Deceased');
    expect((await report('MEMBERS', `branch=${id.east}&generation=2`)).tables[0]!.rows).toHaveLength(1);
    expect((await report('MEMBERS', 'year=2024')).tables[0]!.rows).toHaveLength(0);
    expect((await report('NON_MEMBERS')).tables[0]!.rows.map((row) => row[1])).toEqual(['West Child']);
  });

  it('agree with the money', async () => {
    const { tables } = await report('CONTRIBUTIONS', `branch=${id.east}`, 'AUDITOR');
    expect(tables[0]!.total!.slice(5, 7)).toEqual([200_000, 40_050]);
    const funds = await report('FUNDS', '', 'TREASURER');
    expect(funds.tables).toMatchObject([{ title: 'General Fund', total: [expect.any(String), 40_050, 0, 40_050] }]);
    const annual = await report('ANNUAL');
    expect(annual.tables[0]!.rows).toContainEqual(['Died during the year', 1]);
    expect(annual.tables.find((table) => table.title === 'Contributions for the year')!.rows[0]).toEqual(['General Fund', 300_000, 40_050, 259_950, '13%']);
  });

  it('download as PDF and Excel, and leave a trace in the activity log', async () => {
    const file = async (kind: ReportKind, format: string) =>
      as.ADMIN.get(`/api/reports/${kind}/file?format=${format}`).buffer(true).parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      }).expect(200);
    for (const kind of REPORT_KINDS) {
      const pdf = await file(kind, 'pdf');
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.headers['content-disposition']).toMatch(/\.pdf"$/);
      expect((await file(kind, 'xlsx')).body.subarray(0, 2).toString()).toBe('PK');
    }
    await as.ADMIN.get('/api/reports/MEMBERS/file?format=exe').expect(400);
    const log = (await as.ADMIN.get('/api/audit?page=1&entity=report').expect(200)).body;
    expect(log.total).toBe(REPORT_KINDS.length * 2);
  });
});
