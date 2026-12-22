import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService } from '../family/family.service.js';
import { FilesService } from '../files/files.service.js';
import { MembershipsModule } from '../memberships/memberships.module.js';
import {
  ConsentDto,
  DeathDto,
  DuplicateQuery,
  ParentDto,
  PeopleQuery,
  ReasonDto,
  RegisterPersonDto,
  RemoveParentDto,
  UpdatePersonDto,
  WithdrawConsentDto,
} from './people.dto.js';
import { PeopleService } from './people.service.js';
import { flagView, ProfileService } from './profile.service.js';

@ApiTags('people')
@Controller('people')
export class PeopleController {
  constructor(
    private readonly people: PeopleService,
    private readonly profiles: ProfileService,
  ) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query() query: PeopleQuery) {
    return this.people.list(actor, query);
  }

  @Get('duplicates')
  @Roles('ADMIN', 'CLERK')
  duplicates(@CurrentActor() actor: Actor, @Query() query: DuplicateQuery) {
    return this.people.duplicates(actor, query);
  }

  @Get(':id')
  profile(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.profile(actor, id);
  }

  @Post()
  @Roles('ADMIN', 'CLERK')
  register(@CurrentActor() actor: Actor, @Body() dto: RegisterPersonDto) {
    return this.people.register(actor, dto);
  }

  @Put(':id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePersonDto) {
    await this.people.update(actor, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.people.remove(actor, id, dto.reason);
  }

  @Post(':id/parents')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async addParent(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ParentDto) {
    await this.people.addParent(actor, id, dto);
  }

  @Delete(':id/parents/:linkId')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async removeParent(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Body() dto: RemoveParentDto,
  ) {
    await this.people.removeParent(actor, id, linkId, dto.reason);
  }

  @Put(':id/death')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async recordDeath(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeathDto) {
    await this.people.recordDeath(actor, id, dto);
  }

  @Delete(':id/death')
  @Roles('ADMIN')
  @HttpCode(204)
  async undoDeath(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.people.undoDeath(actor, id, dto.reason);
  }

  @Post(':id/archive')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async archive(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.people.archive(actor, id, dto.reason);
  }

  @Post(':id/restore')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async restore(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.people.restore(actor, id);
  }

  @Post(':id/consents')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async addConsent(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConsentDto) {
    await this.people.addConsent(actor, id, dto);
  }

  @Post(':id/consents/:consentId/withdraw')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async withdrawConsent(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('consentId', ParseUUIDPipe) consentId: string,
    @Body() dto: WithdrawConsentDto,
  ) {
    await this.people.withdrawConsent(actor, id, consentId, dto.withdrawnOn);
  }

  @Put(':id/photo')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  async setPhoto(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() photo?: Express.Multer.File,
  ) {
    await this.people.setPhoto(actor, id, photo?.buffer ?? null);
  }
}

@ApiTags('people')
@Controller('photos')
export class PhotosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly files: FilesService,
  ) {}

  /** Follows the same rule as the profile: a child's photo is only for their parents and clerks. */
  @Get(':fileId')
  async photo(
    @CurrentActor() actor: Actor,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Query('size') size: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.prisma.storedFile.findUnique({ where: { id: fileId }, include: { person: true } });
    const visible = file?.person && (await this.family.snapshot()).brief(actor, file.person.id).photoFileId === fileId;
    if (!file || !visible) throw new NotFoundException('There is no such photo');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    this.files
      .open(file.storageKey, size === 'thumb' ? 'thumb' : 'full')
      .on('error', () => res.headersSent || res.status(404).end())
      .pipe(res);
  }
}

@ApiTags('review')
@Controller('review')
@Roles('ADMIN', 'CLERK')
export class ReviewController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentActor() actor: Actor) {
    const [flags, family] = await Promise.all([
      this.prisma.reviewFlag.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: 'desc' } }),
      this.family.snapshot(),
    ]);
    return flags.map((flag) => flagView(actor, family, flag));
  }

  @Post(':id/resolve')
  @HttpCode(204)
  async resolve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.prisma.$transaction(async (tx) => {
      const flag = await tx.reviewFlag.update({
        where: { id, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedById: actor.userId, resolutionNote: dto.reason },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'review',
        entityId: flag.personId,
        summary: `Checked: ${flag.detail}`,
        new: { note: dto.reason },
      });
    });
  }
}

@Module({
  imports: [MembershipsModule],
  controllers: [PeopleController, PhotosController, ReviewController],
  providers: [PeopleService, ProfileService, FilesService],
  exports: [PeopleService, FilesService],
})
export class PeopleModule {}
