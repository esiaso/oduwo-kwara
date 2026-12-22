import type { NoticeView } from '@family/shared';
import { Controller, Get, Global, HttpCode, Injectable, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor } from '../common/decorators.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';

@Injectable()
export class NoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
  ) {}

  /** Tells whoever looks after this person's affairs: the person, their parents if a minor, and anyone named. */
  async tell(tx: Tx, actor: Actor, about: { personId: string; userIds: string[] }, text: string, href: string) {
    const family = await this.family.snapshot(tx);
    const people = [about.personId];
    if (family.isMinor(family.get(about.personId))) {
      people.push(...family.parentsOf(about.personId).filter((link) => link.kind !== 'STEP').map((link) => link.parentId));
    }
    const users = await tx.user.findMany({
      where: {
        disabledAt: null,
        id: { not: actor.userId },
        OR: [{ id: { in: about.userIds } }, { personId: { in: people } }],
      },
      select: { id: true },
    });
    await tx.notice.createMany({ data: users.map((user) => ({ userId: user.id, text, href })) });
  }

  /** Tells people with a login directly, for example that they have been asked to do something. */
  async tellUsers(tx: Tx, actor: Actor, userIds: string[], text: string, href: string) {
    const others = userIds.filter((userId) => userId !== actor.userId);
    await tx.notice.createMany({ data: others.map((userId) => ({ userId, text, href })) });
  }

  /** Everything unread, then the latest few that were read. */
  async list(actor: Actor): Promise<NoticeView[]> {
    const own = { userId: actor.userId };
    const orderBy = { createdAt: 'desc' as const };
    const [unread, read] = await Promise.all([
      this.prisma.notice.findMany({ where: { ...own, readAt: null }, orderBy, take: 50 }),
      this.prisma.notice.findMany({ where: { ...own, readAt: { not: null } }, orderBy, take: 5 }),
    ]);
    return [...unread, ...read].map(({ id, text, href, createdAt, readAt }) => ({
      id,
      text,
      href,
      at: createdAt.toISOString(),
      isRead: readAt !== null,
    }));
  }

  async markRead(actor: Actor): Promise<void> {
    await this.prisma.notice.updateMany({ where: { userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
  }
}

@ApiTags('notices')
@Controller('notices')
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.notices.list(actor);
  }

  @Post('read')
  @HttpCode(204)
  async markRead(@CurrentActor() actor: Actor) {
    await this.notices.markRead(actor);
  }
}

@Global()
@Module({ controllers: [NoticesController], providers: [NoticesService], exports: [NoticesService] })
export class NoticesModule {}
