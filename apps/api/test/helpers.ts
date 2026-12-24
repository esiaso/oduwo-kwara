import type { PersonProfile, Role } from '@family/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/common/prisma.service.js';
import { setupApp } from '../src/setup-app.js';

export const PASSWORD = 'correct horse battery';
let passwordHash: string | undefined;

/** Runs SQL as the database owner, which the API itself never does. */
export async function asOwner(sql: string) {
  const client = new pg.Client({ connectionString: process.env.MIGRATE_DATABASE_URL });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}

async function emptyDatabase() {
  await asOwner(`
    ALTER TABLE audit_log DISABLE TRIGGER USER;
    ALTER TABLE membership_events DISABLE TRIGGER USER;
    TRUNCATE persons, parent_child, marriages, memberships, membership_events, consents, next_of_kin, skills,
      person_skills, review_flags, import_batches, import_rows, users, user_roles, sessions, policy_settings,
      files, audit_log, contribution_rules, charges, exemptions, payments, payment_allocations, other_income,
      appeals, budget_lines, expenses, fund_transfers, reversals, approvals, ledger_entries, schools, school_records,
      bursary_applications, bursary_scores, bursary_disbursements, notices, welfare_needs, welfare_cases, case_support,
      check_in_plans, check_ins, directory_entries, events, event_attendance, announcements, notifications,
      notification_preferences;
    DELETE FROM funds WHERE kind = 'APPEAL';
    UPDATE counters SET value = 0;
    ALTER TABLE audit_log ENABLE TRIGGER USER;
    ALTER TABLE membership_events ENABLE TRIGGER USER;
  `);
}

export type Client = Awaited<ReturnType<TestApp['signIn']>>;

export class TestApp {
  private constructor(
    readonly app: NestExpressApplication,
    readonly prisma: PrismaService,
  ) {}

  static async start(): Promise<TestApp> {
    await emptyDatabase();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = module.createNestApplication<NestExpressApplication>({ logger: ['error'], rawBody: true });
    setupApp(app);
    await app.init();
    return new TestApp(app, app.get(PrismaService));
  }

  stop() {
    return this.app.close();
  }

  async addUser(email: string, roles: Role[], personId?: string) {
    passwordHash ??= await hash(PASSWORD);
    return this.prisma.user.create({
      data: { displayName: email.split('@')[0]!, email, passwordHash, personId, roles: { create: roles.map((role) => ({ role })) } },
    });
  }

  /** A signed-in browser. Two-factor sign-in has its own tests, so it is skipped here. */
  async signIn(email: string) {
    const agent = request.agent(this.app.getHttpServer());
    agent.set('X-Requested-With', 'test');
    await agent.post('/api/auth/login').send({ identifier: email, password: PASSWORD }).expect(204);
    await this.prisma.session.updateMany({ where: { user: { email } }, data: { stage: 'FULL' } });
    return agent;
  }
}

export interface NewPerson {
  gender?: 'MALE' | 'FEMALE';
  born?: string;
  parents?: string[];
  kind?: 'BIOLOGICAL' | 'ADOPTIVE' | 'GUARDIAN' | 'STEP';
  spouse?: string;
  founder?: boolean;
  member?: boolean;
  consentBy?: string;
}

export function personBody(fullName: string, options: NewPerson = {}) {
  return {
    fullName,
    gender: options.gender ?? 'MALE',
    birthDate: options.born ?? '1980-01-01',
    birthPrecision: 'EXACT',
    isFounder: options.founder ?? false,
    parents: (options.parents ?? []).map((personId) => ({ personId, kind: options.kind ?? 'BIOLOGICAL' })),
    spouse: options.spouse ? { personId: options.spouse, type: 'CUSTOMARY', status: 'MARRIED' } : null,
    consent: options.member ? { method: 'SIGNED_FORM', givenOn: '2025-01-01', givenById: options.consentBy ?? null } : null,
    registerAsMember: options.member ?? false,
    registeredOn: options.member ? '2025-01-15' : null,
    duplicatesChecked: true,
  };
}

/** Registers someone and returns their id. */
export async function register(client: Client, fullName: string, options: NewPerson = {}): Promise<string> {
  const response = await client.post('/api/people').send(personBody(fullName, options));
  if (response.status !== 201) throw new Error(`${fullName}: ${response.status} ${response.body.message}`);
  return response.body.id;
}

export async function profile(client: Client, id: string): Promise<PersonProfile> {
  const response = await client.get(`/api/people/${id}`).expect(200);
  return response.body;
}
