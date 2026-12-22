import { Body, Controller, HttpCode, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { ChangeMembershipDto, RegisterMemberDto } from './memberships.dto.js';
import { MembershipsService } from './memberships.service.js';

@ApiTags('memberships')
@Controller('people/:id/membership')
@Roles('ADMIN', 'CLERK')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Post()
  @HttpCode(204)
  async register(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterMemberDto,
  ) {
    await this.memberships.register(actor, id, dto.registeredOn ?? null);
  }

  @Post('status')
  @HttpCode(204)
  async change(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeMembershipDto,
  ) {
    await this.memberships.change(actor, id, dto);
  }
}

@Module({
  controllers: [MembershipsController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
