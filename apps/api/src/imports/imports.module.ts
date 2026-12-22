import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { MembershipsModule } from '../memberships/memberships.module.js';
import { PeopleModule } from '../people/people.module.js';
import { ImportsService } from './imports.service.js';
import { templateCsv } from './spreadsheet.js';

@ApiTags('imports')
@Controller('imports')
@Roles('ADMIN', 'CLERK')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('template.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="people-template.csv"')
  template() {
    return templateCsv();
  }

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  preview(@CurrentActor() actor: Actor, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file first');
    return this.imports.preview(actor, file.originalname, file.buffer);
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.view(id);
  }

  @Get(':id/problems.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="import-problems.csv"')
  problems(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.errorReport(id);
  }

  @Post(':id/commit')
  @HttpCode(204)
  async commit(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.imports.commit(actor, id);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  async cancel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.imports.cancel(actor, id);
  }
}

@Module({
  imports: [PeopleModule, MembershipsModule],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
