import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import { normaliseEmail, normalisePhone } from '../common/contacts.js';
import { ENV, type Env } from '../common/env.js';
import { PrismaService } from '../common/prisma.service.js';

// Creates the first administrator. For an administrator who is locked out, it
// also issues a new set-up link and clears two-factor sign-in.
const [identifier, ...nameParts] = process.argv.slice(2);
const isEmail = identifier?.includes('@');
const email = identifier && isEmail ? normaliseEmail(identifier) : null;
const phone = identifier && !isEmail ? normalisePhone(identifier) : null;
if (!email && !phone) {
  console.error('Usage: npm run admin:create -w @family/api -- <phone or email> <full name>');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
const prisma = app.get(PrismaService);
const link = await prisma.$transaction(async (tx) => {
  const existing = await tx.user.findFirst({ where: email ? { email } : { phone }, include: { roles: true } });
  if (existing && !existing.roles.some((entry) => entry.role === 'ADMIN')) {
    throw new Error('That person has a login but is not an administrator. Ask an administrator to change their role.');
  }
  const user =
    existing ??
    (await tx.user.create({
      data: { displayName: nameParts.join(' ') || 'Administrator', email, phone, roles: { create: { role: 'ADMIN' } } },
    }));
  await tx.user.update({
    where: { id: user.id },
    data: { twoFactorSecret: null, twoFactorEnabledAt: null, twoFactorLastStep: null, lockedUntil: null },
  });
  await tx.session.deleteMany({ where: { userId: user.id } });
  await app.get(AuditService).record(tx, null, {
    action: existing ? 'UPDATE' : 'CREATE',
    entity: 'user',
    entityId: user.id,
    summary: `${existing ? 'Reset the sign-in of' : 'Created the'} administrator ${user.displayName} from the server`,
  });
  return app.get(AuthService).issueSetupToken(tx, user.id);
});
console.log('Open this link within 3 days to choose a password:\n');
console.log(`  ${app.get<Env>(ENV).webOrigin}/setup#${link.token}\n`);
await app.close();
