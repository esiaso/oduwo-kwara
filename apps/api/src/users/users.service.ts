import { type SetupLink, type UserView, WORKING_ROLES } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { Actor } from '../common/actor.js';
import { normaliseEmail, normalisePhone } from '../common/contacts.js';
import { ENV, type Env } from '../common/env.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { SaveUserDto } from './users.dto.js';

const include = { roles: true, person: { select: { id: true, fullName: true } } } as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(): Promise<UserView[]> {
    const users = await this.prisma.user.findMany({ include, orderBy: { displayName: 'asc' } });
    return users.map((user) => ({
      id: user.id,
      displayName: user.displayName,
      phone: user.phone,
      email: user.email,
      roles: user.roles.map((r) => r.role),
      person: user.person,
      state: user.disabledAt
        ? 'DISABLED'
        : !user.passwordHash
          ? 'INVITED'
          : user.lockedUntil && user.lockedUntil > new Date()
            ? 'LOCKED'
            : 'ACTIVE',
      twoFactorEnabled: user.twoFactorEnabledAt !== null,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    }));
  }

  async create(actor: Actor, dto: SaveUserDto): Promise<SetupLink> {
    const data = await this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { ...data, roles: { create: dto.roles.map((role) => ({ role, grantedById: actor.userId })) } },
      });
      const { token, expiresAt } = await this.auth.issueSetupToken(tx, user.id);
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'user',
        entityId: user.id,
        summary: `Added the user ${user.displayName}`,
        new: { ...data, roles: dto.roles },
      });
      return this.link(token, expiresAt);
    });
  }

  async update(actor: Actor, id: string, dto: SaveUserDto): Promise<void> {
    const data = await this.check(dto, id);
    await this.prisma.$transaction(async (tx) => {
      await lockUsers(tx);
      const user = await tx.user.findUniqueOrThrow({ where: { id }, include });
      const oldRoles = user.roles.map((r) => r.role).sort();
      const newRoles = [...dto.roles].sort();
      const rolesChanged = oldRoles.join() !== newRoles.join();
      if (rolesChanged) {
        if (id === actor.userId) {
          throw new ForbiddenException('You cannot change your own roles. Ask another administrator');
        }
        await tx.userRole.deleteMany({ where: { userId: id, role: { notIn: dto.roles } } });
        await tx.userRole.createMany({
          data: dto.roles
            .filter((role) => !oldRoles.includes(role))
            .map((role) => ({ userId: id, role, grantedById: actor.userId })),
        });
        await this.keepAnAdministrator(tx);
      }
      await tx.user.update({ where: { id }, data });
      // New roles, or a different linked person, apply from the next sign-in.
      if (rolesChanged || user.personId !== data.personId) {
        await tx.session.deleteMany({ where: { userId: id, id: { not: actor.sessionId } } });
      }
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'user',
        entityId: id,
        summary: `Changed the user ${data.displayName}`,
        old: {
          displayName: user.displayName,
          phone: user.phone,
          email: user.email,
          personId: user.personId,
          roles: oldRoles,
        },
        new: { ...data, roles: newRoles },
      });
    });
  }

  async setDisabled(actor: Actor, id: string, disabled: boolean): Promise<void> {
    if (id === actor.userId) throw new ForbiddenException('You cannot turn off your own account');
    await this.prisma.$transaction(async (tx) => {
      await lockUsers(tx);
      const user = await tx.user.update({
        where: { id },
        data: { disabledAt: disabled ? new Date() : null, setupTokenHash: null },
      });
      if (disabled) {
        await this.keepAnAdministrator(tx);
        await tx.session.deleteMany({ where: { userId: id } });
      }
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'user',
        entityId: id,
        summary: `Turned ${disabled ? 'off' : 'on'} the account of ${user.displayName}`,
      });
    });
  }

  /** For someone who has forgotten their password. */
  async newSetupLink(actor: Actor, id: string): Promise<SetupLink> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id } });
      if (user.disabledAt) throw new BadRequestException('Turn this account on first');
      const { token, expiresAt } = await this.auth.issueSetupToken(tx, id);
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'user',
        entityId: id,
        summary: `Created a new set-up link for ${user.displayName}`,
      });
      return this.link(token, expiresAt);
    });
  }

  /** For someone who has lost the phone with their authenticator app. */
  async resetTwoFactor(actor: Actor, id: string): Promise<void> {
    if (id === actor.userId) {
      throw new ForbiddenException('Another administrator must reset your two-factor sign-in');
    }
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: { twoFactorSecret: null, twoFactorEnabledAt: null, twoFactorLastStep: null },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'user',
        entityId: id,
        summary: `Reset two-factor sign-in for ${user.displayName}`,
      });
    });
  }

  private async check(dto: SaveUserDto, ownId?: string) {
    const phone = dto.phone ? normalisePhone(dto.phone) : null;
    if (dto.phone && !phone) throw new BadRequestException('Enter a real phone number, such as 0712 345 678');
    const email = dto.email ? normaliseEmail(dto.email) : null;
    if (!phone && !email) throw new BadRequestException('Enter a phone number or an email address to sign in with');
    if (dto.roles.includes('AUDITOR') && dto.roles.some((role) => WORKING_ROLES.includes(role))) {
      throw new BadRequestException('An auditor cannot also be an administrator, clerk, treasurer or committee member');
    }
    const personId = dto.personId ?? null;
    if (dto.roles.includes('MEMBER') && !personId) {
      throw new BadRequestException('Link this user to their own record in the family tree');
    }
    if (personId) {
      const person = await this.prisma.person.findUnique({ where: { id: personId }, include: { membership: true } });
      if (!person) throw new BadRequestException('That person is not in the family tree');
      if (person.isDeceased) throw new BadRequestException('That person is recorded as deceased');
      if (dto.roles.includes('MEMBER') && !person.membership) {
        throw new BadRequestException(`${person.fullName} is not a registered member`);
      }
    }
    const others = await this.prisma.user.findMany({
      where: {
        id: { not: ownId },
        OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : []), ...(personId ? [{ personId }] : [])],
      },
    });
    for (const other of others) {
      if (phone && other.phone === phone) throw new ConflictException('Another user already has this phone number');
      if (email && other.email === email) throw new ConflictException('Another user already has this email address');
      throw new ConflictException('This person already has a login');
    }
    return { displayName: dto.displayName, phone, email, personId };
  }

  private async keepAnAdministrator(tx: Tx) {
    const admins = await tx.user.count({ where: { disabledAt: null, roles: { some: { role: 'ADMIN' } } } });
    if (admins === 0) throw new ConflictException('There must always be at least one administrator');
  }

  private link(token: string, expiresAt: Date): SetupLink {
    // After the # so that the token never reaches a server log.
    return { url: `${this.env.webOrigin}/setup#${token}`, expiresAt: expiresAt.toISOString() };
  }
}

/** One change to roles at a time, so the last administrator cannot be removed twice over. */
async function lockUsers(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(7203)`;
}
