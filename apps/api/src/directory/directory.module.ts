import type { DirectoryEntryView, DirectoryPage } from '@family/shared';
import { HELP_KINDS, type HelpKind } from '@family/shared';
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople } from '../common/actor.js';
import { today } from '../common/dates.js';
import { CurrentActor, Roles, Trim } from '../common/decorators.js';
import { PrismaService } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { saveSkills } from '../people/skills.js';

export class DirectoryQuery {
  @Trim() @IsOptional() @IsString() @MaxLength(100) search?: string | null;
  @IsOptional() @IsIn(HELP_KINDS) helpsWith?: HelpKind;
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

export class DirectoryEntryDto {
  /** The person agreed to be listed. False takes them off. */
  @IsBoolean() isListed: boolean;
  @IsArray() @IsIn(HELP_KINDS, { each: true }) helpsWith: HelpKind[];
  @Trim() @IsOptional() @IsString() @MaxLength(500) about?: string | null;
  @IsBoolean() showsContact: boolean;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true }) skills: string[];
}

/** Only adults who agreed are listed, and only for as long as their consent to be recorded stands. */
@Injectable()
export class DirectoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, query: DirectoryQuery): Promise<DirectoryPage> {
    const pageSize = 50;
    const [family, entries] = await Promise.all([
      this.family.snapshot(),
      this.prisma.directoryEntry.findMany({
        where: {
          person: { isDeceased: false, archivedAt: null, consents: { some: { withdrawnOn: null } } },
          ...(query.helpsWith && { helpsWith: { has: query.helpsWith } }),
        },
        include: { person: { include: { skills: { include: { skill: true } } } } },
        orderBy: { person: { fullName: 'asc' } },
      }),
    ]);
    const words = (query.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const rows = entries
      .map(({ person, helpsWith, about, showsContact }) => ({
        person: family.brief(actor, person.id),
        skills: person.skills.map((entry) => entry.skill.name).sort(),
        occupation: person.occupation,
        residence: person.residence,
        helpsWith,
        about,
        phone: showsContact ? person.phone : null,
        email: showsContact ? person.email : null,
      }))
      .filter((row) => {
        const text = [row.person.fullName, row.occupation, row.residence, row.about, ...row.skills].join(' ').toLowerCase();
        return words.every((word) => text.includes(word));
      });
    return {
      total: rows.length,
      page: query.page,
      pageSize,
      items: rows.slice((query.page - 1) * pageSize, query.page * pageSize),
      skills: [...new Set(rows.flatMap((row) => row.skills))].sort(),
    };
  }

  async entry(actor: Actor, personId: string): Promise<DirectoryEntryView> {
    const family = await this.family.snapshot();
    requireOwn(actor, personId);
    const person = await this.prisma.person.findUniqueOrThrow({
      where: { id: personId },
      include: { directoryEntry: true, skills: { include: { skill: true } } },
    });
    return {
      person: family.brief(actor, personId),
      isListed: person.directoryEntry !== null,
      blocked: cannotBeListed(family, personId),
      helpsWith: person.directoryEntry?.helpsWith ?? [],
      about: person.directoryEntry?.about ?? null,
      showsContact: person.directoryEntry?.showsContact ?? false,
      skills: person.skills.map((entry) => entry.skill.name).sort(),
    };
  }

  async save(actor: Actor, personId: string, dto: DirectoryEntryDto): Promise<void> {
    requireOwn(actor, personId);
    await this.prisma.$transaction(async (tx) => {
      const family = await this.family.snapshot(tx);
      const blocked = cannotBeListed(family, personId);
      if (dto.isListed && blocked) throw new ConflictException(blocked);
      const before = await tx.person.findUniqueOrThrow({
        where: { id: personId },
        include: { directoryEntry: true, skills: { include: { skill: true } } },
      });
      const fields = { helpsWith: [...new Set(dto.helpsWith)], about: dto.about ?? null, showsContact: dto.showsContact };
      if (dto.isListed) {
        await tx.directoryEntry.upsert({
          where: { personId },
          create: { personId, agreedOn: today(), ...fields },
          update: fields,
        });
      } else {
        await tx.directoryEntry.deleteMany({ where: { personId } });
      }
      await saveSkills(tx, personId, dto.skills);
      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'person',
        entityId: personId,
        summary: `${dto.isListed ? 'Listed' : 'Did not list'} ${before.fullName} in the skills directory`,
        old: {
          isListed: before.directoryEntry !== null,
          ...before.directoryEntry,
          skills: before.skills.map((entry) => entry.skill.name).sort(),
        },
        new: { isListed: dto.isListed, ...(dto.isListed && fields), skills: [...dto.skills].sort() },
      });
    });
  }
}

function requireOwn(actor: Actor, personId: string) {
  if (canManagePeople(actor) || actor.personId === personId) return;
  throw new ForbiddenException('You can only change your own place in the directory');
}

function cannotBeListed(family: FamilySnapshot, personId: string): string | null {
  const person = family.get(personId);
  if (person.isDeceased) return `${person.fullName} has died`;
  if (person.archivedAt) return `${person.fullName}'s record is archived`;
  return family.isMinor(person) ? 'Children are not listed in the directory' : null;
}

@ApiTags('directory')
@Controller('directory')
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @Get()
  @Roles('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'MEMBER')
  list(@CurrentActor() actor: Actor, @Query() query: DirectoryQuery) {
    return this.directory.list(actor, query);
  }

  @Get(':personId')
  entry(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string) {
    return this.directory.entry(actor, personId);
  }

  @Put(':personId')
  @HttpCode(204)
  async save(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string, @Body() dto: DirectoryEntryDto) {
    await this.directory.save(actor, personId, dto);
  }
}

@Module({ controllers: [DirectoryController], providers: [DirectoryService], exports: [DirectoryService] })
export class DirectoryModule {}
