import type { MessageChoices } from '@family/shared';
import { Body, ConflictException, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Public, Roles } from '../common/decorators.js';
import { ContributionsModule } from '../contributions/contributions.module.js';
import { EducationModule } from '../education/education.module.js';
import { MessageChoicesDto, MessageQuery } from './messages.dto.js';
import { MessagesService } from './messages.service.js';
import { RemindersService } from './reminders.service.js';
import { EmailSender, Senders, SmsSender, WhatsAppSender } from './senders.js';
import { WhatsAppController } from './whatsapp.controller.js';

@ApiTags('messages')
@Controller('messages')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get()
  @Roles('ADMIN', 'CLERK')
  list(@CurrentActor() actor: Actor, @Query() query: MessageQuery) {
    return this.messages.list(actor, query);
  }

  /** Does now what the system does by itself every hour. */
  @Post('run')
  @Roles('ADMIN')
  run() {
    return this.messages.run();
  }

  @Get('choices')
  own(@CurrentActor() actor: Actor) {
    return this.messages.choices(ownRecord(actor));
  }

  @Put('choices')
  @HttpCode(204)
  async saveOwn(@CurrentActor() actor: Actor, @Body() dto: MessageChoicesDto) {
    await this.messages.saveChoices(actor, ownRecord(actor), dto);
  }

  @Get('choices/person/:personId')
  @Roles('ADMIN', 'CLERK')
  ofPerson(@Param('personId', ParseUUIDPipe) personId: string) {
    return this.messages.choices(personId);
  }

  @Put('choices/person/:personId')
  @Roles('ADMIN')
  @HttpCode(204)
  async saveOf(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string, @Body() dto: MessageChoicesDto) {
    await this.messages.saveChoices(actor, personId, dto);
  }

  @Get('choices/link/:token')
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async byLink(@Param('token') token: string): Promise<MessageChoices> {
    return (await this.messages.byToken(token)).choices;
  }

  @Put('choices/link/:token')
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(204)
  async saveByLink(@Param('token') token: string, @Body() dto: MessageChoicesDto) {
    const { personId } = await this.messages.byToken(token);
    await this.messages.saveChoices(null, personId, dto);
  }
}

function ownRecord(actor: Actor): string {
  if (!actor.personId) throw new ConflictException('Your login is not linked to a person in the tree, so it receives no reminders');
  return actor.personId;
}

@Module({
  imports: [ContributionsModule, EducationModule],
  controllers: [MessagesController, WhatsAppController],
  providers: [MessagesService, RemindersService, Senders, WhatsAppSender, SmsSender, EmailSender],
  exports: [MessagesService],
})
export class MessagesModule {}
