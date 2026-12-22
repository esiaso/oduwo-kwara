import type { SchoolHistory } from '@family/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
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
import { PeopleModule } from '../people/people.module.js';
import { LevelDto, SchoolDto, SchoolRecordDto, StudentQuery } from './education.dto.js';
import { SchoolsService } from './schools.service.js';
import { StudentsService } from './students.service.js';

@ApiTags('education')
@Controller('education')
export class EducationController {
  constructor(
    private readonly students: StudentsService,
    private readonly schools: SchoolsService,
  ) {}

  @Get('students')
  @Roles('ADMIN', 'CLERK')
  list(@CurrentActor() actor: Actor, @Query() query: StudentQuery) {
    return this.students.list(actor, query);
  }

  @Get('students/:personId')
  async history(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string): Promise<SchoolHistory> {
    const family = await this.students.requireAccess(actor, personId);
    const clerk = canManagePeople(actor);
    return {
      person: family.brief(actor, personId),
      records: await this.students.records(actor, personId),
      canEdit: clerk && family.get(personId).membership !== null,
      canApply: (clerk || family.isOwnOrChild(actor, personId)) && family.get(personId).membership?.status === 'ACTIVE',
    };
  }

  @Put('students/:personId/:year')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async save(
    @CurrentActor() actor: Actor,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Param('year', ParseIntPipe) year: number,
    @Body() dto: SchoolRecordDto,
  ) {
    await this.students.save(actor, personId, year, dto);
  }

  @Put('students/:personId/:year/report-card')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(documentUpload('file'))
  async attach(
    @CurrentActor() actor: Actor,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Param('year', ParseIntPipe) year: number,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    await this.students.attachReportCard(actor, personId, year, requireUpload(file, 'report card'));
  }

  @Get('students/:personId/:year/report-card')
  async reportCard(
    @CurrentActor() actor: Actor,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Param('year', ParseIntPipe) year: number,
    @Res() res: Response,
  ) {
    sendDocument(res, await this.students.reportCard(actor, personId, year), 'report-card');
  }

  @Get('schools')
  listSchools(@CurrentActor() actor: Actor) {
    return this.schools.schools(actor);
  }

  @Post('schools')
  @Roles('ADMIN', 'CLERK')
  addSchool(@CurrentActor() actor: Actor, @Body() dto: SchoolDto) {
    return this.schools.saveSchool(actor, null, dto);
  }

  @Put('schools/:id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async changeSchool(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SchoolDto) {
    await this.schools.saveSchool(actor, id, dto);
  }

  @Get('levels')
  levels() {
    return this.schools.levels();
  }

  @Post('levels')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async addLevel(@CurrentActor() actor: Actor, @Body() dto: LevelDto) {
    await this.schools.saveLevel(actor, null, dto);
  }

  @Put('levels/:id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async changeLevel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LevelDto) {
    await this.schools.saveLevel(actor, id, dto);
  }
}

@Module({
  imports: [PeopleModule],
  controllers: [EducationController],
  providers: [StudentsService, SchoolsService],
  exports: [StudentsService, SchoolsService],
})
export class EducationModule {}
