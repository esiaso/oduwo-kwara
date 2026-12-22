import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { type Actor, canManagePeople } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { documentUpload, requireUpload, sendDocument } from '../files/send.js';
import { MessagesModule } from '../messages/messages.module.js';
import { ReasonDto } from '../people/people.dto.js';
import { PeopleModule } from '../people/people.module.js';
import { AnnouncementsService } from './announcements.service.js';
import { AnnouncementDto, AttendanceDto, EventDto, EventQuery, MinutesDto } from './events.dto.js';
import { EventsService } from './events.service.js';

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@Query() query: EventQuery) {
    return this.events.list(query);
  }

  @Post()
  @Roles('ADMIN', 'CLERK')
  add(@CurrentActor() actor: Actor, @Body() dto: EventDto) {
    return this.events.save(actor, null, dto);
  }

  @Get(':id')
  view(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.events.view(actor, id);
  }

  @Put(':id')
  @Roles('ADMIN', 'CLERK')
  change(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EventDto) {
    return this.events.save(actor, id, dto);
  }

  @Post(':id/cancel')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async cancel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.events.cancel(actor, id, dto.reason);
  }

  @Put(':id/minutes')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async minutes(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MinutesDto) {
    await this.events.saveMinutes(actor, id, dto.minutes ?? null);
  }

  @Put(':id/minutes-file')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(documentUpload('file'))
  async attach(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    await this.events.attachMinutes(actor, id, requireUpload(file, 'minutes'));
  }

  @Get(':id/minutes-file')
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    sendDocument(res, await this.events.minutesFile(id), 'minutes');
  }

  @Put(':id/attendance')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async attendance(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AttendanceDto) {
    await this.events.markAttendance(actor, id, dto);
  }
}

@ApiTags('announcements')
@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.announcements.list(canManagePeople(actor));
  }

  @Post()
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async post(@CurrentActor() actor: Actor, @Body() dto: AnnouncementDto) {
    await this.announcements.save(actor, null, dto);
  }

  @Put(':id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async change(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnnouncementDto) {
    await this.announcements.save(actor, id, dto);
  }

  @Post(':id/withdraw')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async withdraw(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.announcements.withdraw(actor, id);
  }
}

@Module({
  imports: [PeopleModule, MessagesModule],
  controllers: [EventsController, AnnouncementsController],
  providers: [EventsService, AnnouncementsService],
  exports: [EventsService, AnnouncementsService],
})
export class EventsModule {}
