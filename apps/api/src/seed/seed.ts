import 'reflect-metadata';
import type { Role } from '@family/shared';
import { NestFactory } from '@nestjs/core';
import { hash } from '@node-rs/argon2';
import { AppModule } from '../app.module.js';
import type { Actor } from '../common/actor.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { PeopleService } from '../people/people.service.js';
import { addSampleMoney } from './add-sample-money.js';
import { SAMPLE_FAMILY } from './sample-family.js';

/** For trying the system out. Never use these accounts with real people's details. */
const PASSWORD = 'sample-password';
const SAMPLE_USERS: { email: string; name: string; roles: Role[]; person?: string }[] = [
  { email: 'admin@example.com', name: 'Sample Administrator', roles: ['ADMIN'] },
  { email: 'clerk@example.com', name: 'Sample Clerk', roles: ['CLERK'] },
  { email: 'treasurer@example.com', name: 'Sample Treasurer', roles: ['TREASURER'] },
  { email: 'committee@example.com', name: 'Beatrice Akinyi Okoth', roles: ['COMMITTEE', 'MEMBER'], person: 'beatrice' },
  { email: 'committee2@example.com', name: 'Paul Omolo Onyango', roles: ['COMMITTEE', 'MEMBER'], person: 'paul' },
  { email: 'committee3@example.com', name: 'Fatuma Hassan Ali', roles: ['COMMITTEE', 'MEMBER'], person: 'fatuma' },
  { email: 'member@example.com', name: 'Pamela Atieno Ouma', roles: ['MEMBER'], person: 'pamela' },
  { email: 'auditor@example.com', name: 'Sample Auditor', roles: ['AUDITOR'] },
];

const userIds = new Map<string, string>();
function actorFor(email: string): Actor {
  const { name, roles } = SAMPLE_USERS.find((user) => user.email === email)!;
  return { userId: userIds.get(email)!, sessionId: '', displayName: name, personId: null, roles, stage: 'FULL', ip: null };
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
const prisma = app.get(PrismaService);
const people = app.get(PeopleService);
const memberships = app.get(MembershipsService);
const families = app.get(FamilyService);

try {
  if (process.env.NODE_ENV === 'production') throw new Error('Sample data is not for a live system.');
  if ((await prisma.person.count()) > 0) throw new Error('There are already people here. Sample data needs an empty database.');

  const passwordHash = await hash(PASSWORD);
  for (const user of SAMPLE_USERS) {
    const { id } = await prisma.user.create({
      data: { displayName: user.name, email: user.email, passwordHash, roles: { create: user.roles.map((role) => ({ role })) } },
    });
    userIds.set(user.email, id);
  }
  const clerk = actorFor('clerk@example.com');

  await prisma.$transaction(async (tx) => {
    await tx.policySetting.createMany({
      data: [
        { key: 'family.name', value: 'Sample Family', effectiveFrom: new Date('2025-01-01') },
        { key: 'contributions.yearlyAmount', value: 200_000, effectiveFrom: new Date('2025-01-01') },
        { key: 'contributions.educationAmount', value: 100_000, effectiveFrom: new Date('2025-01-01') },
        { key: 'bursary.yearlyLimit', value: 2_000_000, effectiveFrom: new Date('2025-01-01') },
      ],
    });
  });

  const ids = new Map<string, string>();
  for (const sample of SAMPLE_FAMILY) {
    const yearOnly = sample.born.length === 4;
    const { spouse } = sample;
    const { id } = await prisma.$transaction((tx) =>
      people.registerIn(tx, clerk, {
        fullName: sample.name,
        gender: sample.gender,
        birthDate: yearOnly ? `${sample.born}-07-01` : sample.born,
        birthPrecision: yearOnly ? 'YEAR' : 'EXACT',
        residence: sample.home,
        occupation: sample.work,
        skills: sample.skills,
        isFounder: sample.founder ?? false,
        parents: (sample.parents ?? []).map((key) => ({ personId: ids.get(key)!, kind: sample.parentKind ?? 'BIOLOGICAL' })),
        parentUnknownNote: sample.note,
        spouse: spouse && {
          personId: ids.get(spouse.key)!,
          type: spouse.type,
          status: spouse.status ?? 'MARRIED',
          startDate: spouse.since,
          endDate: spouse.until,
        },
        death: sample.died && { deathDate: sample.died.on, burialPlace: sample.died.at, tribute: sample.died.tribute },
        registerAsMember: false,
        duplicatesChecked: true,
      }),
    );
    ids.set(sample.key, id);

    if (sample.member) {
      const family = await families.snapshot();
      const parent = family.parentsOf(id).find((link) => !family.get(link.parentId).isDeceased);
      await people.addConsent(clerk, id, {
        method: 'SIGNED_FORM',
        givenOn: sample.member,
        givenById: family.isMinor(family.get(id)) ? parent?.parentId : null,
      });
      await memberships.register(clerk, id, sample.member);
    }
    if (sample.suspended) {
      await memberships.change(clerk, id, { status: 'SUSPENDED', effectiveOn: sample.suspended, reason: 'Asked for a break from the association' });
    }
  }
  for (const user of SAMPLE_USERS) {
    if (user.person) await prisma.user.update({ where: { email: user.email }, data: { personId: ids.get(user.person)! } });
  }

  await addSampleMoney(app, (key) => ids.get(key)!, {
    treasurer: actorFor('treasurer@example.com'),
    committee: ['committee@example.com', 'committee2@example.com'].map((email) => ({
      ...actorFor(email),
      personId: ids.get(SAMPLE_USERS.find((user) => user.email === email)!.person!)!,
    })),
  });

  console.log(`Added ${SAMPLE_FAMILY.length} invented people, two years of payments, and these logins, all with the password "${PASSWORD}":`);
  for (const user of SAMPLE_USERS) console.log(`  ${user.email.padEnd(24)} ${user.roles.join(', ')}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await app.close();
}
