import { type Me, TWO_FACTOR_ROLES, WORKING_ROLES } from '@family/shared';
import { BadRequestException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import QRCode from 'qrcode';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { normaliseEmail, normalisePhone } from '../common/contacts.js';
import { CryptoService, hashToken, newToken } from '../common/crypto.service.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { Role, SessionStage, User } from '../generated/prisma/client.js';
import { SettingsService } from '../settings/settings.service.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MAX_FAILURES = 5;
const LOCK_FOR = 15 * MINUTE;

/** People who handle the family's records are signed out sooner. */
const STAFF_LIMITS = { idle: 30 * MINUTE, total: 12 * HOUR };
const MEMBER_LIMITS = { idle: 24 * HOUR, total: 7 * 24 * HOUR };

interface RequestInfo {
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class AuthService {
  /** Checked when no such user exists, so that both cases take the same time. */
  private readonly decoyHash = hash(newToken());

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async login(identifier: string, password: string, info: RequestInfo): Promise<string> {
    const user = await this.findByIdentifier(identifier);
    const matches = await verify(user?.passwordHash ?? (await this.decoyHash), password);
    if (!user?.passwordHash || user.disabledAt) {
      throw new UnauthorizedException('That phone number, email or password is not right');
    }
    this.refuseIfLocked(user);
    if (!matches) {
      await this.countFailure(user, info.ip, 'Wrong password');
      throw new UnauthorizedException('That phone number, email or password is not right');
    }

    const roles = user.roles.map((r) => r.role);
    const stage: SessionStage = user.twoFactorEnabledAt
      ? 'VERIFY_TWO_FACTOR'
      : roles.some((role) => TWO_FACTOR_ROLES.includes(role))
        ? 'ENROL_TWO_FACTOR'
        : 'FULL';
    return this.prisma.$transaction(async (tx) => {
      const token = await this.startSession(tx, user.id, roles, stage, info);
      if (stage === 'FULL') await this.recordLogin(tx, user, info.ip);
      return token;
    });
  }

  /** Finds the session behind a cookie, or null if it has run out. */
  async resolve(token: string, ip: string | null): Promise<Actor | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { roles: true } } },
    });
    if (!session) return null;
    const roles = session.user.roles.map((r) => r.role);
    const now = Date.now();
    const idle = now - session.lastSeenAt.getTime();
    if (session.expiresAt.getTime() < now || idle > limitsFor(roles).idle || session.user.disabledAt) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }
    if (idle > MINUTE) {
      await this.prisma.session.updateMany({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }
    return {
      userId: session.userId,
      sessionId: session.id,
      displayName: session.user.displayName,
      personId: session.user.personId,
      roles,
      stage: session.stage,
      ip,
    };
  }

  async me(actor: Actor): Promise<Me> {
    const [user, settings] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: actor.userId },
        include: { _count: { select: { casesAssigned: { where: { status: 'OPEN' } }, checkInsAssigned: { where: { endedOn: null } } } } },
      }),
      this.settings.values(),
    ]);
    return {
      id: user.id,
      displayName: user.displayName,
      personId: user.personId,
      roles: actor.roles,
      stage: actor.stage,
      twoFactorEnabled: user.twoFactorEnabledAt !== null,
      familyName: String(settings['family.name']),
      helpsMembers: user._count.casesAssigned + user._count.checkInsAssigned > 0,
    };
  }

  async logout(actor: Actor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.session.deleteMany({ where: { id: actor.sessionId } });
      await this.audit.record(tx, actor, {
        action: 'LOGOUT',
        entity: 'user',
        entityId: actor.userId,
        summary: 'Signed out',
      });
    });
  }

  // Two-factor --------------------------------------------------------------

  /** Creates a new secret. It takes effect only once a code from it is confirmed. */
  async beginTwoFactor(actor: Actor): Promise<{ secret: string; qrCode: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (user.twoFactorEnabledAt) throw new BadRequestException('Two-factor sign-in is already on');
    const secret = generateSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { twoFactorSecret: this.crypto.encrypt(secret), twoFactorLastStep: null },
    });
    const settings = await this.settings.values();
    const uri = generateURI({
      issuer: String(settings['family.name']),
      label: user.email ?? user.phone ?? user.displayName,
      secret,
    });
    return { secret, qrCode: await QRCode.toDataURL(uri, { margin: 1, width: 240 }) };
  }

  /** Checks a code, then replaces the session with a fully signed-in one. */
  async submitCode(actor: Actor, code: string, info: RequestInfo): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: { roles: true },
    });
    this.refuseIfLocked(user);
    if (!user.twoFactorSecret) throw new BadRequestException('Start by scanning the code');
    if (actor.stage === 'FULL' && user.twoFactorEnabledAt) {
      throw new BadRequestException('Two-factor sign-in is already on');
    }

    const result = await verifyTotp({
      secret: this.crypto.decrypt(user.twoFactorSecret),
      token: code,
      epochTolerance: 30,
    });
    const step = result.valid ? Math.floor(Date.now() / 30_000) + result.delta : null;
    if (step === null || (user.twoFactorLastStep !== null && step <= user.twoFactorLastStep)) {
      await this.countFailure(user, info.ip, 'Wrong two-factor code');
      throw new UnauthorizedException('That code is not right. Wait for a new code and try again');
    }

    return this.prisma.$transaction(async (tx) => {
      // The condition stops one code from being used twice at the same moment.
      const claimed = await tx.user.updateMany({
        where: { id: user.id, OR: [{ twoFactorLastStep: null }, { twoFactorLastStep: { lt: step } }] },
        data: { twoFactorLastStep: step, twoFactorEnabledAt: user.twoFactorEnabledAt ?? new Date() },
      });
      if (claimed.count === 0) throw new UnauthorizedException('That code has already been used');
      if (!user.twoFactorEnabledAt) {
        await this.audit.record(tx, actor, {
          action: 'UPDATE',
          entity: 'user',
          entityId: user.id,
          summary: 'Turned on two-factor sign-in',
        });
      }
      await tx.session.deleteMany({ where: { id: actor.sessionId } });
      const token = await this.startSession(tx, user.id, user.roles.map((r) => r.role), 'FULL', info);
      await this.recordLogin(tx, user, info.ip);
      return token;
    });
  }

  // Passwords ---------------------------------------------------------------

  /** Creates a one-time link for choosing a password. Any earlier link stops working. */
  async issueSetupToken(tx: Tx, userId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + 72 * HOUR);
    await tx.user.update({
      where: { id: userId },
      data: { setupTokenHash: hashToken(token), setupExpiresAt: expiresAt },
    });
    return { token, expiresAt };
  }

  async checkSetupToken(token: string): Promise<{ displayName: string }> {
    const user = await this.findBySetupToken(token);
    return { displayName: user.displayName };
  }

  async setPassword(token: string, password: string, ip: string | null): Promise<void> {
    const user = await this.findBySetupToken(token);
    const passwordHash = await hash(password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.user.updateMany({
        where: { id: user.id, setupTokenHash: hashToken(token) },
        data: { passwordHash, setupTokenHash: null, setupExpiresAt: null, failedLogins: 0, lockedUntil: null },
      });
      if (claimed.count === 0) throw new BadRequestException('This link has already been used');
      await tx.session.deleteMany({ where: { userId: user.id } });
      await this.audit.record(
        tx,
        { userId: user.id, displayName: user.displayName, ip },
        { action: 'PASSWORD', entity: 'user', entityId: user.id, summary: 'Chose a password with a set-up link' },
      );
    });
  }

  async changePassword(actor: Actor, current: string, next: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    this.refuseIfLocked(user);
    if (!user.passwordHash || !(await verify(user.passwordHash, current))) {
      await this.countFailure(user, actor.ip, 'Wrong current password');
      throw new BadRequestException('Your current password is not right');
    }
    const passwordHash = await hash(next);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0 } });
      await tx.session.deleteMany({ where: { userId: user.id, id: { not: actor.sessionId } } });
      await this.audit.record(tx, actor, {
        action: 'PASSWORD',
        entity: 'user',
        entityId: user.id,
        summary: 'Changed their password',
      });
    });
  }

  // Helpers -----------------------------------------------------------------

  private async findByIdentifier(identifier: string) {
    const include = { roles: true };
    if (identifier.includes('@')) {
      return this.prisma.user.findUnique({ where: { email: normaliseEmail(identifier) }, include });
    }
    const phone = normalisePhone(identifier);
    return phone ? this.prisma.user.findUnique({ where: { phone }, include }) : null;
  }

  private async findBySetupToken(token: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { setupTokenHash: hashToken(token) } });
    if (!user || user.disabledAt || !user.setupExpiresAt || user.setupExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException(
        'This link has been used or has run out. Ask an administrator for a new one',
      );
    }
    return user;
  }

  private refuseIfLocked(user: User) {
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new HttpException('Too many wrong attempts. Try again in 15 minutes', 429);
    }
  }

  private async countFailure(user: User, ip: string | null, summary: string) {
    await this.prisma.$transaction(async (tx) => {
      const { failedLogins } = await tx.user.update({
        where: { id: user.id },
        data: { failedLogins: { increment: 1 } },
      });
      if (failedLogins >= MAX_FAILURES) {
        await tx.user.update({
          where: { id: user.id },
          data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_FOR) },
        });
      }
      await this.audit.record(
        tx,
        { userId: user.id, displayName: user.displayName, ip },
        { action: 'LOGIN_FAILED', entity: 'user', entityId: user.id, summary },
      );
    });
  }

  private async startSession(tx: Tx, userId: string, roles: Role[], stage: SessionStage, info: RequestInfo) {
    const token = newToken();
    const lifetime = stage === 'FULL' ? limitsFor(roles).total : 15 * MINUTE;
    await tx.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
    await tx.session.create({
      data: {
        tokenHash: hashToken(token),
        userId,
        stage,
        userAgent: info.userAgent?.slice(0, 300),
        expiresAt: new Date(Date.now() + lifetime),
      },
    });
    return token;
  }

  private async recordLogin(tx: Tx, user: User, ip: string | null) {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit.record(
      tx,
      { userId: user.id, displayName: user.displayName, ip },
      { action: 'LOGIN', entity: 'user', entityId: user.id, summary: 'Signed in' },
    );
  }
}

function limitsFor(roles: Role[]) {
  return roles.some((role) => WORKING_ROLES.includes(role) || role === 'AUDITOR') ? STAFF_LIMITS : MEMBER_LIMITS;
}
