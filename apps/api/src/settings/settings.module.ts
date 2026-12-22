import { Body, Controller, Get, Global, Module, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { UpdateSettingDto } from './settings.dto.js';
import { SettingsService } from './settings.service.js';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @Roles('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR')
  list() {
    return this.settings.list();
  }

  @Put(':key')
  @Roles('ADMIN')
  async update(@CurrentActor() actor: Actor, @Param('key') key: string, @Body() dto: UpdateSettingDto) {
    await this.settings.update(actor, key, dto);
  }
}

@Global()
@Module({ controllers: [SettingsController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
