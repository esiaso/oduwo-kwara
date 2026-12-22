import type { FlagView, TreeData } from '@family/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, personBody, profile, register, TestApp } from './helpers.js';

let t: TestApp;
let admin: Client;
let clerk: Client;
const id: Record<string, string> = {};

beforeAll(async () => {
  t = await TestApp.start();
  await t.addUser('admin@test.example', ['ADMIN']);
  await t.addUser('clerk@test.example', ['CLERK']);
  admin = await t.signIn('admin@test.example');
  clerk = await t.signIn('clerk@test.example');

  id.founder = await register(clerk, 'Founder Mzee', { born: '1930-01-01', founder: true });
  id.wife1 = await register(clerk, 'First Wife', { gender: 'FEMALE', born: '1935-01-01', spouse: id.founder });
  id.wife2 = await register(clerk, 'Second Wife', { gender: 'FEMALE', born: '1940-01-01', spouse: id.founder });
  id.daughter = await register(clerk, 'Akinyi Daughter', { gender: 'FEMALE', born: '1960-01-01', parents: [id.founder, id.wife1], member: true });
  id.husband = await register(clerk, 'Kamau Husband', { born: '1958-01-01', spouse: id.daughter });
  id.grandchild = await register(clerk, 'Wanjiru Grandchild', { gender: 'FEMALE', born: '2012-01-01', parents: [id.daughter, id.husband] });
  id.halfBrother = await register(clerk, 'Otieno Brother', { born: '1965-01-01', parents: [id.founder, id.wife2] });
});
afterAll(() => t.stop());

const refuse = async (body: object, status: number, message: RegExp) => {
  const response = await clerk.post('/api/people').send(body);
  expect(response.body.message).toMatch(message);
  expect(response.status).toBe(status);
};

describe('registration', () => {
  it('needs a parent, a spouse, founder status or a note', async () => {
    await refuse(personBody('Nobody Known'), 400, /Choose a father, a mother or a spouse/);
    const response = await clerk.post('/api/people').send({ ...personBody('Found Child'), parentUnknownNote: 'Raised by the church' });
    expect(response.status).toBe(201);
    expect((await profile(clerk, response.body.id)).placement).toBe('UNCONNECTED');
  });

  it('refuses a child older than a parent, and saves nothing', async () => {
    const before = await t.prisma.person.count();
    await refuse(personBody('Too Old', { born: '1950-01-01', parents: [id.daughter!] }), 409, /cannot be older/);
    expect(await t.prisma.person.count()).toBe(before);
  });

  it('refuses a loop of ancestors, even when the database is written to directly', async () => {
    await expect(
      t.prisma.parentChild.create({ data: { parentId: id.grandchild!, childId: id.founder! } }),
    ).rejects.toThrow(/relationship_loop/);
  });

  it('refuses a third biological parent and a second biological mother', async () => {
    await clerk.post(`/api/people/${id.grandchild}/parents`).send({ personId: id.wife2, kind: 'BIOLOGICAL' }).expect(409);
  });

  it('flags an unusual age gap but still saves', async () => {
    const child = await register(clerk, 'Early Child', { born: '1973-01-01', parents: [id.daughter!] });
    const flags: FlagView[] = (await clerk.get('/api/review')).body;
    const flag = flags.find((entry) => entry.person.id === child);
    expect(flag?.kind).toBe('AGE_GAP');
    await clerk.post(`/api/review/${flag!.id}/resolve`).send({ reason: 'Confirmed by her mother' }).expect(204);
    expect((await clerk.get('/api/review')).body.some((entry: FlagView) => entry.id === flag!.id)).toBe(false);
  });

  it('warns about a likely duplicate until the clerk confirms', async () => {
    const body = { ...personBody('Daughter Akinyi', { gender: 'FEMALE', born: '1960-03-01', parents: [id.founder!] }), duplicatesChecked: false };
    const response = await clerk.post('/api/people').send(body).expect(409);
    expect(response.body.duplicates[0].person.id).toBe(id.daughter);
  });

  it('does not warn about a grandchild named after a grandparent', async () => {
    const body = { ...personBody('Founder Mzee', { born: '2015-01-01', parents: [id.halfBrother!] }), duplicatesChecked: false };
    await clerk.post('/api/people').send(body).expect(201);
  });

  it('allows a sixth generation', async () => {
    let parent = id.grandchild!;
    await t.prisma.person.update({ where: { id: parent }, data: { birthDate: new Date('1978-01-01') } });
    for (const born of ['1996-01-01', '2014-01-01']) parent = await register(clerk, `Line ${born}`, { born, parents: [parent] });
    const last = await t.prisma.person.create({
      data: { refNo: 'P-X', fullName: 'Sixth', gender: 'MALE', birthDate: new Date('2026-01-01'), parentLinks: { create: { parentId: parent } } },
    });
    expect((await profile(clerk, last.id)).generation).toBe(6);
    await t.prisma.person.update({ where: { id: id.grandchild! }, data: { birthDate: new Date('2012-01-01') } });
  });
});

describe('marriages', () => {
  it('keeps two marriages at once and links each child to the right mother', async () => {
    const founder = await profile(clerk, id.founder!);
    expect(founder.marriages.map((marriage) => marriage.spouse.id)).toEqual([id.wife1, id.wife2]);
    const parents = async (child: string) => (await profile(clerk, child)).parents.map((link) => link.person.id).sort();
    expect(await parents(id.daughter!)).toEqual([id.founder, id.wife1].sort());
    expect(await parents(id.halfBrother!)).toEqual([id.founder, id.wife2].sort());
    const links = await t.prisma.parentChild.findMany({ where: { childId: { in: [id.daughter!, id.halfBrother!] } } });
    expect(new Set(links.map((link) => link.marriageId)).size).toBe(2);
    expect(links.every((link) => link.marriageId)).toBe(true);
  });

  it('keeps a married daughter in her own branch and does not change her name', async () => {
    const daughter = await profile(clerk, id.daughter!);
    expect(daughter.fullName).toBe('Akinyi Daughter');
    expect(daughter.branches.map((branch) => branch.id)).toEqual([id.daughter]);
    const tree: TreeData = (await clerk.get('/api/tree')).body;
    const husband = tree.people.find((person) => person.id === id.husband)!;
    expect(husband).toMatchObject({ generation: 2, placement: 'SPOUSE', branchIds: [id.daughter] });
  });

  it('joins two people already in the tree without copying either, and flags close relatives', async () => {
    const before = await t.prisma.person.count();
    const marriage = { partnerAId: id.daughter, partnerBId: id.halfBrother, type: 'OTHER', status: 'MARRIED' };
    await clerk.post('/api/marriages').send(marriage).expect(204);
    await clerk.post('/api/marriages').send(marriage).expect(409);
    expect(await t.prisma.person.count()).toBe(before);
    const flags: FlagView[] = (await clerk.get('/api/review')).body;
    expect(flags.some((flag) => flag.kind === 'CLOSE_RELATIVES')).toBe(true);
    const added = await t.prisma.marriage.findFirstOrThrow({ where: { partnerBId: id.halfBrother! } });
    await clerk.delete(`/api/marriages/${added.id}`).send({ reason: 'Entered by mistake' }).expect(204);
  });
});

describe('membership', () => {
  it('gives a member number only to registered members, one person at a time', async () => {
    expect((await profile(clerk, id.daughter!)).memberNo).toBe('M-0001');
    // Her membership does not pass to her husband or child.
    expect((await profile(clerk, id.husband!)).memberNo).toBeNull();
    expect((await profile(clerk, id.grandchild!)).memberNo).toBeNull();
  });

  it("registers a daughter's husband and children like anyone else, once there is consent", async () => {
    await clerk.post(`/api/people/${id.husband}/membership`).send({}).expect(409);
    await clerk.post(`/api/people/${id.husband}/consents`).send({ method: 'VERBAL', givenOn: '2025-02-01' }).expect(204);
    await clerk.post(`/api/people/${id.husband}/membership`).send({}).expect(204);
    await clerk.post(`/api/people/${id.husband}/membership`).send({}).expect(409);

    const own = { method: 'SIGNED_FORM', givenOn: '2025-02-01' };
    // She is a child, so she cannot consent herself, and neither can someone who is not her parent.
    await clerk.post(`/api/people/${id.grandchild}/consents`).send(own).expect(400);
    await clerk.post(`/api/people/${id.grandchild}/consents`).send({ ...own, givenById: id.wife2 }).expect(400);
    await clerk.post(`/api/people/${id.grandchild}/consents`).send({ ...own, givenById: id.daughter }).expect(204);
    await clerk.post(`/api/people/${id.grandchild}/membership`).send({}).expect(204);
    expect((await profile(clerk, id.grandchild!)).memberNo).toBe('M-0003');
  });

  it('refuses someone who is not connected to the tree', async () => {
    const response = await clerk.post('/api/people').send({ ...personBody('Outsider', { member: true }), parentUnknownNote: 'Unknown' });
    expect(response.status).toBe(409);
    expect(response.body.message).toMatch(/not yet connected/);
  });

  it('keeps the number and the history through suspension, ending and return', async () => {
    const path = `/api/people/${id.husband}/membership/status`;
    const change = (status: string, effectiveOn: string) => clerk.post(path).send({ status, effectiveOn, reason: 'Test' });
    const { memberNo } = await profile(clerk, id.husband!);
    const start = new Date().toISOString().slice(0, 10);
    await change('SUSPENDED', '2020-01-01').expect(400);
    await change('SUSPENDED', start).expect(204);
    await change('ENDED', start).expect(204);
    await change('SUSPENDED', start).expect(409);
    await change('ACTIVE', start).expect(204);
    const after = await profile(clerk, id.husband!);
    expect(after.memberNo).toBe(memberNo);
    expect(after.details!.membership!.events).toHaveLength(4);
    await expect(t.prisma.membershipEvent.deleteMany()).rejects.toThrow();
  });

  it('does not end a membership on divorce, but asks the clerk to review it', async () => {
    const marriage = await t.prisma.marriage.findFirstOrThrow({ where: { partnerAId: id.husband! } });
    const body = { type: 'CIVIL', status: 'DIVORCED', endDate: '2024-01-01' };
    await clerk.put(`/api/marriages/${marriage.id}`).send(body).expect(204);
    const husband = await profile(clerk, id.husband!);
    expect(husband.membershipStatus).toBe('ACTIVE');
    expect(husband.details!.flags.map((flag) => flag.kind)).toContain('MEMBERSHIP_REVIEW');
    await clerk.put(`/api/marriages/${marriage.id}`).send({ type: 'CIVIL', status: 'MARRIED' }).expect(204);
  });
});

describe('deaths and archiving', () => {
  it('ends the membership, keeps the number, closes the login and marks the marriage widowed', async () => {
    await t.addUser('husband@test.example', ['MEMBER'], id.husband);
    const login = await t.signIn('husband@test.example');
    await clerk.put(`/api/people/${id.husband}/death`).send({ deathDate: new Date().toISOString().slice(0, 10), burialPlace: 'Home' }).expect(204);
    const husband = await profile(clerk, id.husband!);
    expect(husband).toMatchObject({ isDeceased: true, membershipStatus: 'ENDED' });
    expect(husband.memberNo).not.toBeNull();
    expect(husband.details!.membership!.events[0]!.reason).toBe('Deceased');
    expect(husband.marriages[0]!.status).toBe('WIDOWED');
    await login.get('/api/tree').expect(401);
    const tree: TreeData = (await clerk.get('/api/tree')).body;
    expect(tree.people.some((person) => person.id === id.husband)).toBe(true);
  });

  it('never deletes a linked person, and archives only after the membership ends', async () => {
    await clerk.delete(`/api/people/${id.daughter}`).send({ reason: 'x' }).expect(403);
    await admin.delete(`/api/people/${id.daughter}`).send({ reason: 'x' }).expect(409);
    await clerk.post(`/api/people/${id.daughter}/archive`).send({ reason: 'x' }).expect(409);
    await clerk.post(`/api/people/${id.halfBrother}/archive`).send({ reason: 'Entered twice' }).expect(204);
    const list = await clerk.get('/api/people?page=1&search=Otieno Brother');
    expect(list.body.total).toBe(0);
    await clerk.post(`/api/people/${id.halfBrother}/restore`).expect(204);
  });
});

describe('import', () => {
  const upload = (rows: string[]) =>
    clerk
      .post('/api/imports')
      .attach('file', Buffer.from(['ref,full_name,gender,birth_date,father,mother,spouse,consent_date,member,registered_on', ...rows].join('\n')), 'people.csv');

  it('reports every problem and saves nobody', async () => {
    const before = await t.prisma.person.count();
    const numbers = await t.prisma.counter.findMany();
    const { body } = await upload(['A,Good Person,M,1990-01-01,P-00001,,,2025-01-01,yes,', 'B,,X,31/31/1990,Z9,,,,,', 'C,Older Child,F,1920,P-00001,,,,,']).expect(201);
    expect(body).toMatchObject({ rowCount: 3, errorCount: 2 });
    expect(body.rows[1].errors).toHaveLength(3);
    expect(body.rows[2].errors[0]).toMatch(/cannot be older/);
    expect(await t.prisma.person.count()).toBe(before);
    expect(await t.prisma.counter.findMany()).toEqual(numbers);
    await clerk.post(`/api/imports/${body.id}/commit`).expect(409);
    expect(await t.prisma.person.count()).toBe(before);
  });

  it('adds a family whose rows are in any order', async () => {
    const { body } = await upload([
      'kid,Import Kid,F,2015-05-05,dad,mum,,2025-01-01,yes,2025-02-01',
      'mum,Import Mum,F,1988-01-01,,,dad,2025-01-01,yes,2025-02-01',
      'dad,Import Dad,M,01/02/1985,P-00001,,mum,2025-01-01,yes,2025-02-01',
    ]).expect(201);
    expect(body.errorCount).toBe(0);
    await clerk.post(`/api/imports/${body.id}/commit`).expect(204);
    await clerk.post(`/api/imports/${body.id}/commit`).expect(409);
    const kid = await t.prisma.person.findFirstOrThrow({ where: { fullName: 'Import Kid' } });
    const view = await profile(clerk, kid.id);
    expect(view.generation).toBe(3);
    expect(view.membershipStatus).toBe('ACTIVE');
    expect(view.parents).toHaveLength(2);
    expect(view.details!.consents[0]!.capacity).toBe('PARENT');
  });
});
