import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthModule } from '../auth/auth.module.js';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { SaveUserDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users')
@Roles('ADMIN')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() dto: SaveUserDto) {
    return this.users.create(actor, dto);
  }

  @Put(':id')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveUserDto) {
    await this.users.update(actor, id, dto);
  }

  @Post(':id/disable')
  @HttpCode(204)
  async disable(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.setDisabled(actor, id, true);
  }

  @Post(':id/enable')
  @HttpCode(204)
  async enable(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.setDisabled(actor, id, false);
  }

  @Post(':id/setup-link')
  setupLink(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.newSetupLink(actor, id);
  }

  @Post(':id/reset-two-factor')
  @HttpCode(204)
  async resetTwoFactor(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.resetTwoFactor(actor, id);
  }
}

@Module({ imports: [AuthModule], controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
