import { Body, Controller, Delete, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { MarriageFieldsDto, ReasonDto } from '../people/people.dto.js';
import { CreateMarriageDto } from './marriages.dto.js';
import { MarriagesService } from './marriages.service.js';

@ApiTags('marriages')
@Controller('marriages')
@Roles('ADMIN', 'CLERK')
export class MarriagesController {
  constructor(private readonly marriages: MarriagesService) {}

  @Post()
  @HttpCode(204)
  async create(@CurrentActor() actor: Actor, @Body() dto: CreateMarriageDto) {
    await this.marriages.create(actor, dto);
  }

  @Put(':id')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MarriageFieldsDto) {
    await this.marriages.update(actor, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.marriages.remove(actor, id, dto.reason);
  }
}

@Module({ controllers: [MarriagesController], providers: [MarriagesService] })
export class MarriagesModule {}
