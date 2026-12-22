import type { Role, UserView } from '@family/shared';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, type Client, PASSWORD, profile, register, TestApp } from './helpers.js';

let t: TestApp;
const as = {} as Record<'admin' | 'clerk' | 'treasurer' | 'committee' | 'member' | 'auditor', Client>;
const id: Record<string, string> = {};

beforeAll(async () => {
  t = await TestApp.start();
  await t.addUser('clerk@test.example', ['CLERK']);
  as.clerk = await t.signIn('clerk@test.example');
  id.founder = await register(as.clerk, 'Founder Person', { born: '1940-01-01', founder: true });
  id.mother = await register(as.clerk, 'Mother Person', { gender: 'FEMALE', born: '1975-01-01', parents: [id.founder], member: true });
  id.child = await register(as.clerk, 'Child Person', { born: '2015-01-01', parents: [id.mother], member: true, consentBy: id.mother });
  id.grownUp = await register(as.clerk, 'Grownup Person', { born: '1997-01-01', parents: [id.mother], member: true });
  id.cousin = await register(as.clerk, 'Cousin Person', { born: '2016-01-01', parents: [id.founder] });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  for (const who of ['child', 'cousin']) {
    await as.clerk.put(`/api/people/${id[who]}/photo`).attach('photo', png, 'p.png').expect(204);
  }
  for (const [name, roles, person] of [
    ['admin', ['ADMIN']], ['treasurer', ['TREASURER']], ['committee', ['COMMITTEE']], ['auditor', ['AUDITOR']],
    ['member', ['MEMBER'], id.mother],
  ] as [keyof typeof as, Role[], string?][]) {
    await t.addUser(`${name}@test.example`, roles, person);
    as[name] = await t.signIn(`${name}@test.example`);
  }
});
afterAll(() => t.stop());

describe('signing in', () => {
  const visitor = () => request.agent(t.app.getHttpServer()).set('X-Requested-With', 'test');

  it('is needed for everything', async () => {
    for (const path of ['people', 'tree', 'home', 'settings', 'audit', 'users', 'review', `people/${id.child}`]) {
      await visitor().get(`/api/${path}`).expect(401);
    }
  });

  it('refuses changes that did not come from the website', async () => {
    await request(t.app.getHttpServer()).post('/api/auth/login').send({ identifier: 'a', password: 'b' }).expect(403);
  });

  it('locks an account after five wrong passwords, and gives nothing away', async () => {
    await t.addUser('locked@test.example', ['CLERK']);
    const attempt = (identifier: string, password: string) => visitor().post('/api/auth/login').send({ identifier, password });
    const unknown = await attempt('nobody@test.example', 'wrong').expect(401);
    const wrong = await attempt('locked@test.example', 'wrong').expect(401);
    expect(wrong.body).toEqual(unknown.body);
    for (let i = 0; i < 4; i += 1) await attempt('locked@test.example', 'wrong').expect(401);
    await attempt('locked@test.example', PASSWORD).expect(429);
  });

  it('makes administrators and treasurers set up two-factor sign-in, and accepts each code once', async () => {
    await t.addUser('money@test.example', ['TREASURER']);
    const agent = visitor();
    await agent.post('/api/auth/login').send({ identifier: 'money@test.example', password: PASSWORD }).expect(204);
    await agent.get('/api/tree').expect(401);
    const { body } = await agent.post('/api/auth/two-factor/begin').expect(200);
    await agent.post('/api/auth/two-factor/code').send({ code: '000000' }).expect(401);
    const code = await generate({ secret: body.secret });
    await agent.post('/api/auth/two-factor/code').send({ code }).expect(204);
    await agent.get('/api/tree').expect(200);

    const second = visitor();
    await second.post('/api/auth/login').send({ identifier: 'money@test.example', password: PASSWORD }).expect(204);
    await second.get('/api/tree').expect(401);
    await second.post('/api/auth/two-factor/begin').expect(400);
    await second.post('/api/auth/two-factor/code').send({ code }).expect(401);
  });

  it('ends a session left idle', async () => {
    await t.addUser('idle@test.example', ['CLERK']);
    const agent = await t.signIn('idle@test.example');
    await agent.get('/api/tree').expect(200);
    await t.prisma.session.updateMany({
      where: { user: { email: 'idle@test.example' } },
      data: { lastSeenAt: new Date(Date.now() - 31 * 60_000) },
    });
    await agent.get('/api/tree').expect(401);
  });

  it('lets a new user choose a password with a link that works once', async () => {
    const body = { displayName: 'New Clerk', phone: '0712 000 111', roles: ['CLERK'] };
    const { body: link } = await as.admin.post('/api/users').send(body).expect(201);
    const token = new URL(link.url).hash.slice(1);
    await visitor().post('/api/auth/setup').send({ token, password: 'short' }).expect(400);
    await visitor().post('/api/auth/setup').send({ token, password: 'long enough words' }).expect(204);
    await visitor().post('/api/auth/setup').send({ token, password: 'another long one' }).expect(400);
    await visitor().post('/api/auth/login').send({ identifier: '+254712000111', password: 'long enough words' }).expect(204);
  });
});

describe('roles', () => {
  it('lets only clerks and administrators change people', async () => {
    for (const role of ['treasurer', 'committee', 'member', 'auditor'] as const) {
      await as[role].post('/api/people').send({}).expect(403);
      await as[role].post(`/api/people/${id.grownUp}/membership/status`).send({}).expect(403);
      await as[role].put(`/api/people/${id.grownUp}/death`).send({}).expect(403);
      await as[role].post('/api/marriages').send({}).expect(403);
      await as[role].get('/api/imports/template.csv').expect(403);
      await as[role].get('/api/review').expect(403);
    }
  });

  it('keeps users, settings and the log to the right roles', async () => {
    for (const role of ['clerk', 'treasurer', 'committee', 'member', 'auditor'] as const) {
      await as[role].get('/api/users').expect(403);
      await as[role].put('/api/settings/family.name').send({ value: 'X' }).expect(403);
    }
    for (const role of ['clerk', 'treasurer', 'committee', 'member'] as const) await as[role].get('/api/audit').expect(403);
    await as.member.get('/api/settings').expect(403);
    await as.auditor.get('/api/settings').expect(200);
    await as.auditor.get('/api/audit').expect(200);
  });

  it('does not mix the auditor role with the work being checked', async () => {
    const body = { displayName: 'Both', email: 'both@test.example', roles: ['AUDITOR', 'TREASURER'] };
    await as.admin.post('/api/users').send(body).expect(400);
  });

  it('stops administrators from changing their own roles or removing the last administrator', async () => {
    const users: UserView[] = (await as.admin.get('/api/users')).body;
    const own = users.find((user) => user.email === 'admin@test.example')!;
    const body = { displayName: 'admin', email: own.email, roles: ['ADMIN', 'COMMITTEE'] };
    await as.admin.put(`/api/users/${own.id}`).send(body).expect(403);
    await as.admin.post(`/api/users/${own.id}/disable`).expect(403);
  });

  it('gives a member login only to a registered member', async () => {
    const body = { displayName: 'Founder', email: 'founder@test.example', personId: id.founder, roles: ['MEMBER'] };
    const response = await as.admin.post('/api/users').send(body).expect(400);
    expect(response.body.message).toMatch(/not a registered member/);
  });
});

describe('privacy', () => {
  it('shows members their own record and their young children’s, and little about anyone else', async () => {
    expect((await profile(as.member, id.mother!)).details).not.toBeNull();
    const child = await profile(as.member, id.child!);
    expect(child.details!.birthDate).toBe('2015-01-01');
    expect(child.photoFileId).not.toBeNull();
    // Her adult son's details are his own.
    expect(await profile(as.member, id.grownUp!)).toMatchObject({ access: 'limited', details: null, age: null, birthYear: null });
  });

  it("hides other people's children's photos everywhere", async () => {
    const cousin = await profile(as.member, id.cousin!);
    expect(cousin).toMatchObject({ details: null, age: null, birthYear: null, photoFileId: null, isMinor: true });
    const { photoFileId } = await profile(as.clerk, id.cousin!);
    await as.member.get(`/api/photos/${photoFileId}`).expect(404);
    await as.treasurer.get(`/api/photos/${photoFileId}`).expect(404);
    await as.clerk.get(`/api/photos/${photoFileId}`).expect(200);
  });

  it('stores ID numbers encrypted and never writes them to the log', async () => {
    const before = await profile(as.clerk, id.mother!);
    const { fullName, gender } = before;
    const body = { fullName, gender, birthDate: '1975-01-01', birthPrecision: 'EXACT', idNumber: '12345678', phone: '0722000000' };
    await as.clerk.put(`/api/people/${id.mother}`).send(body).expect(204);
    const row = await t.prisma.person.findUniqueOrThrow({ where: { id: id.mother! } });
    expect(row.idNumberEncrypted).not.toContain('12345678');
    expect((await profile(as.member, id.mother!)).details!.idNumber).toBe('12345678');
    const log = await asOwner(`SELECT count(*)::int AS n FROM audit_log WHERE new_values::text LIKE '%12345678%'`);
    expect(log.rows[0].n).toBe(0);
  });

  it('lets auditors see that private details changed, but not what they are', async () => {
    const seen = async (client: Client) => {
      const { body } = await client.get('/api/audit?entity=person&action=UPDATE&page=1&search=details of Mother');
      return body.items[0].newValues;
    };
    expect((await seen(as.admin)).phone).toBe('+254722000000');
    expect(await seen(as.auditor)).toMatchObject({ phone: '•••', idNumber: '•••' });
  });
});

describe('the activity log', () => {
  it('cannot be changed by the application', async () => {
    await expect(t.prisma.auditLog.deleteMany()).rejects.toThrow();
    await expect(t.prisma.auditLog.updateMany({ data: { summary: 'x' } })).rejects.toThrow();
  });

  it('shows when someone with full access to the database has altered it', async () => {
    expect((await as.auditor.get('/api/audit/verify')).body.intact).toBe(true);
    const { rows } = await asOwner('SELECT id, summary FROM audit_log ORDER BY id OFFSET 3 LIMIT 1');
    const change = (summary: string) =>
      asOwner(`ALTER TABLE audit_log DISABLE TRIGGER audit_log_permanent;
        UPDATE audit_log SET summary = '${summary.replaceAll("'", "''")}' WHERE id = ${rows[0].id};
        ALTER TABLE audit_log ENABLE TRIGGER audit_log_permanent;`);
    await change('Nothing to see');
    expect((await as.auditor.get('/api/audit/verify')).body).toMatchObject({ intact: false, firstBrokenId: rows[0].id });
    await change(rows[0].summary);
    expect((await as.auditor.get('/api/audit/verify')).body.intact).toBe(true);
  });
});

describe('settings', () => {
  it('apply from their start date and check their values', async () => {
    const set = (key: string, body: object) => as.admin.put(`/api/settings/${key}`).send(body);
    await set('contributions.yearlyAmount', { value: 250000 }).expect(200);
    await set('contributions.yearlyAmount', { value: 300000, effectiveFrom: '2099-01-01' }).expect(200);
    await set('contributions.yearlyAmount', { value: 1, effectiveFrom: '2020-01-01' }).expect(400);
    await set('contributions.minimumAge', { value: 10 }).expect(400);
    await set('no.such.setting', { value: 1 }).expect(400);
    const { body } = await as.admin.get('/api/settings');
    const setting = body.find((entry: { definition: { key: string } }) => entry.definition.key === 'contributions.yearlyAmount');
    expect(setting.value).toBe(250000);
    expect(setting.upcoming).toEqual([{ value: 300000, effectiveFrom: '2099-01-01' }]);
  });
});
