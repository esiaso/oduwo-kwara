import { randomBytes } from 'node:crypto';
import type { MessageChannel, MessageChoices, MessagePage } from '@family/shared';
import { Inject, Injectable, Logger, NotFoundException, type OnModuleDestroy } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { today } from '../common/dates.js';
import { ENV, type Env } from '../common/env.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import type { Event, Message, Prisma } from '../generated/prisma/client.js';
import { SettingsService } from '../settings/settings.service.js';
import type { MessageChoicesDto, MessageQuery } from './messages.dto.js';
import { type Draft, eventTime, RemindersService } from './reminders.service.js';
import { SendError, Senders } from './senders.js';

const HOUR = 3_600_000;
const MOST_ATTEMPTS = 3;

@Injectable()
export class MessagesService implements OnModuleDestroy {
  private readonly log = new Logger('Messages');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly settings: SettingsService,
    private readonly reminders: RemindersService,
    private readonly senders: Senders,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Looks once an hour, and only during the day, so that nobody is woken by a reminder. */
  startTimer() {
    const run = () => {
      const hour = new Date(Date.now() + 3 * HOUR).getUTCHours();
      if (hour < 8 || hour >= 18) return;
      this.run().catch((error: unknown) => this.log.error(error));
    };
    run();
    this.timer = setInterval(run, HOUR);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Writes whatever is due, then sends what is waiting. Safe to run at any time. */
  async run(now = new Date()): Promise<{ written: number }> {
    const written = await this.prisma.$transaction(async (tx) => {
      const count = await this.write(tx, await this.reminders.due(tx, await this.settings.values(today(), tx), now));
      if (count > 0) {
        await this.audit.record(tx, null, { action: 'CREATE', entity: 'message', summary: `Wrote ${count} ${count === 1 ? 'reminder' : 'reminders'}` });
      }
      return count;
    });
    await this.sendWaiting();
    return { written };
  }

  /** People already reminded are told, and a reminder that has not left yet is dropped. */
  async eventCancelled(tx: Tx, event: Event): Promise<void> {
    await tx.message.updateMany({
      where: { eventId: event.id, status: 'QUEUED' },
      data: { status: 'FAILED', error: 'The event was cancelled', finishedAt: new Date() },
    });
    const told = await tx.message.findMany({
      where: { eventId: event.id, status: { in: ['SENT', 'SENDING', 'TEST'] } },
      select: { personId: true },
      distinct: ['personId'],
    });
    const name = String((await this.settings.values(today(), tx))['family.name']);
    await this.write(
      tx,
      told.map(({ personId }) => ({
        personId,
        kind: 'MEETING',
        about: `cancelled:${event.id}`,
        eventId: event.id,
        subject: `${name}: ${event.title} is cancelled`,
        text: `${name}: ${event.title} on ${eventTime(event.startsAt)} has been cancelled.`,
      })),
    );
  }

  // Looking ------------------------------------------------------------------

  async list(actor: Actor, query: MessageQuery): Promise<MessagePage> {
    const pageSize = 50;
    const where: Prisma.MessageWhereInput = { ...(query.kind && { kind: query.kind }), ...(query.status && { status: query.status }) };
    const [family, total, rows] = await Promise.all([
      this.family.snapshot(),
      this.prisma.message.count({ where }),
      this.prisma.message.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      total,
      page: query.page,
      pageSize,
      items: rows.map((row) => ({
        id: row.id,
        person: family.brief(actor, row.personId),
        kind: row.kind,
        channel: row.channel,
        sentTo: row.sentTo,
        subject: row.subject,
        text: row.text,
        status: row.status,
        error: row.error,
        at: (row.finishedAt ?? row.createdAt).toISOString(),
      })),
      isConnected: { SMS: this.senders.for('SMS').isConnected, EMAIL: this.senders.for('EMAIL').isConnected },
    };
  }

  // Opting out ---------------------------------------------------------------

  async choices(personId: string): Promise<MessageChoices> {
    const person = await this.prisma.person.findUniqueOrThrow({ where: { id: personId }, include: { messagePreferences: true } });
    return {
      name: person.fullName,
      phone: person.phone,
      email: person.email,
      off: person.messagePreferences.map(({ kind, channel }) => ({ kind, channel })),
    };
  }

  async saveChoices(actor: Actor | null, personId: string, dto: MessageChoicesDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, include: { messagePreferences: true } });
      const off = [...new Map(dto.off.map(({ kind, channel }) => [`${kind} ${channel}`, { kind, channel }])).values()];
      await tx.notificationPreference.deleteMany({ where: { personId } });
      await tx.notificationPreference.createMany({ data: off.map((entry) => ({ personId, ...entry })) });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'message_choice',
        entityId: personId,
        summary: `Changed which messages ${person.fullName} receives${actor ? '' : ', from the link in a message'}`,
        old: { turnedOff: person.messagePreferences.map(({ kind, channel }) => `${kind} ${channel}`).sort() },
        new: { turnedOff: off.map(({ kind, channel }) => `${kind} ${channel}`).sort() },
      });
    });
  }

  /** From the link in a message. It works without signing in, so it gives away as little as possible. */
  async byToken(messageToken: string): Promise<{ personId: string; choices: MessageChoices }> {
    const person = await this.prisma.person.findUnique({ where: { messageToken }, select: { id: true } });
    if (!person) throw new NotFoundException('This link does not work. Copy all of it from the message, or ask the family clerk');
    const { name, phone, email, off } = await this.choices(person.id);
    return {
      personId: person.id,
      choices: {
        name: name.split(' ')[0]!,
        phone: phone && `••• ${phone.slice(-3)}`,
        email: email && `${email[0]}•••${email.slice(email.indexOf('@'))}`,
        off,
      },
    };
  }

  // Writing and sending --------------------------------------------------------

  private async write(tx: Tx, drafts: Draft[]): Promise<number> {
    if (drafts.length === 0) return 0;
    // One run at a time, so that nobody is written to twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7203)`;
    const order = String((await this.settings.values(today(), tx))['messages.channel']);
    const people = await tx.person.findMany({
      where: { id: { in: drafts.map((draft) => draft.personId) } },
      select: { id: true, phone: true, email: true, messageToken: true, messagePreferences: true },
    });
    const byId = new Map(people.map((person) => [person.id, person]));
    const rows: Prisma.MessageCreateManyInput[] = [];
    for (const { personId, about, ...draft } of drafts) {
      const person = byId.get(personId)!;
      const address: Record<MessageChannel, string | null> = { SMS: person.phone, EMAIL: person.email };
      const wants = (order === 'EMAIL_FIRST' ? (['EMAIL', 'SMS'] as const) : (['SMS', 'EMAIL'] as const)).filter(
        (channel) => address[channel] && !person.messagePreferences.some((off) => off.kind === draft.kind && off.channel === channel),
      );
      for (const channel of order === 'BOTH' ? wants : wants.slice(0, 1)) {
        person.messageToken ??= await this.newToken(tx, personId);
        const stop = `${this.env.webOrigin}/stop/${person.messageToken}`;
        rows.push({
          ...draft,
          personId,
          channel,
          sentTo: address[channel]!,
          text: channel === 'SMS' ? `${draft.text} Stop: ${stop}` : `${draft.text}\n\nTo stop these messages: ${stop}`,
          onceKey: [draft.kind, about, personId, ...(order === 'BOTH' ? [channel] : [])].join(':'),
          status: this.senders.for(channel).isConnected ? 'QUEUED' : 'TEST',
        });
      }
    }
    const { count } = await tx.message.createMany({ data: rows, skipDuplicates: true });
    return count;
  }

  private async newToken(tx: Tx, personId: string): Promise<string> {
    const messageToken = randomBytes(9).toString('base64url');
    await tx.person.update({ where: { id: personId }, data: { messageToken } });
    return messageToken;
  }

  private async sendWaiting(): Promise<void> {
    // Left behind when the server stopped half-way. Sending again could deliver it twice.
    await this.prisma.message.updateMany({
      where: { status: 'SENDING', finishedAt: { lt: new Date(Date.now() - HOUR / 2) } },
      data: { status: 'FAILED', error: 'Stopped while sending. It may or may not have arrived' },
    });
    const waiting = await this.prisma.message.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 2000 });
    for (const message of waiting) await this.sendOne(message);
  }

  private async sendOne(message: Message): Promise<void> {
    const { id, channel, kind, personId } = message;
    const claimed = await this.prisma.message.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'SENDING', attempts: { increment: 1 }, finishedAt: new Date() },
    });
    if (claimed.count === 0) return;
    const finish = (status: 'SENT' | 'FAILED' | 'QUEUED', error: string | null) =>
      this.prisma.message.update({ where: { id }, data: { status, error, finishedAt: new Date() } });

    // Much can change while a message waits.
    const person = await this.prisma.person.findUniqueOrThrow({ where: { id: personId }, include: { messagePreferences: true } });
    if (person.isDeceased || person.archivedAt) return void (await finish('FAILED', 'This person no longer receives messages'));
    if (person.messagePreferences.some((off) => off.kind === kind && off.channel === channel)) {
      return void (await finish('FAILED', 'They turned these messages off'));
    }
    try {
      const sender = this.senders.for(channel);
      if (!sender.isConnected) throw new SendError('No service is connected any more', false);
      await sender.send({ to: message.sentTo, subject: message.subject, text: message.text });
      await finish('SENT', null);
    } catch (error) {
      if (!(error instanceof SendError)) this.log.error(error);
      const reason = error instanceof SendError ? error.message : 'Something went wrong while sending';
      const again = error instanceof SendError && error.mayRetry && message.attempts + 1 < MOST_ATTEMPTS;
      await finish(again ? 'QUEUED' : 'FAILED', reason);
    }
  }
}
