import type { MemberWelfare } from '@family/shared';
import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { FamilyService } from '../family/family.service.js';
import { CasesService } from './cases.service.js';
import { CheckInsService } from './check-ins.service.js';
import { ContactsService } from './contacts.service.js';
import { supportBlocked } from './eligibility.js';
import { CaseDto, CaseFieldsDto, CaseQuery, CheckInDto, CloseCaseDto, NeedDto, PlanFieldsDto, PlansDto, SupportDto } from './welfare.dto.js';

/** Routes without @Roles are open to contact persons, and the services show them only what is theirs. */
@ApiTags('welfare')
@Controller('welfare')
export class WelfareController {
  constructor(
    private readonly cases: CasesService,
    private readonly checkIns: CheckInsService,
    private readonly contacts: ContactsService,
    private readonly family: FamilyService,
  ) {}

  @Get('contacts')
  @Roles('ADMIN', 'CLERK')
  listContacts() {
    return this.contacts.list();
  }

  @Get('members/:personId')
  @Roles('ADMIN', 'CLERK')
  async member(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string): Promise<MemberWelfare> {
    const family = await this.family.snapshot();
    const [needs, cases, plans] = await Promise.all([
      this.cases.needs(personId),
      this.cases.ofPerson(actor, personId),
      this.checkIns.ofPerson(actor, personId),
    ]);
    return { person: family.brief(actor, personId), needs, cases, plans, blocked: supportBlocked(family, personId) };
  }

  @Post('needs')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async addNeed(@CurrentActor() actor: Actor, @Body() dto: NeedDto) {
    await this.cases.addNeed(actor, dto);
  }

  @Post('needs/:id/end')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async endNeed(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.cases.endNeed(actor, id);
  }

  @Get('cases')
  listCases(@CurrentActor() actor: Actor, @Query() query: CaseQuery) {
    return this.cases.list(actor, query);
  }

  @Post('cases')
  @Roles('ADMIN', 'CLERK')
  openCase(@CurrentActor() actor: Actor, @Body() dto: CaseDto) {
    return this.cases.open(actor, dto);
  }

  @Get('cases/:id')
  viewCase(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.view(actor, id);
  }

  @Put('cases/:id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async changeCase(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CaseFieldsDto) {
    await this.cases.update(actor, id, dto);
  }

  @Post('cases/:id/support')
  @HttpCode(204)
  async support(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SupportDto) {
    await this.cases.addSupport(actor, id, dto);
  }

  @Post('cases/:id/close')
  @HttpCode(204)
  async closeCase(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseCaseDto) {
    await this.cases.close(actor, id, dto);
  }

  @Get('check-ins')
  listCheckIns(@CurrentActor() actor: Actor) {
    return this.checkIns.list(actor);
  }

  @Get('check-ins/suggestions')
  @Roles('ADMIN', 'CLERK')
  suggestions(@CurrentActor() actor: Actor) {
    return this.checkIns.suggestions(actor);
  }

  @Post('check-ins')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async plan(@CurrentActor() actor: Actor, @Body() dto: PlansDto) {
    await this.checkIns.plan(actor, dto);
  }

  @Put('check-ins/:id')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async changePlan(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PlanFieldsDto) {
    await this.checkIns.update(actor, id, dto);
  }

  @Post('check-ins/:id/end')
  @Roles('ADMIN', 'CLERK')
  @HttpCode(204)
  async endPlan(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.checkIns.end(actor, id);
  }

  @Post('check-ins/:id/done')
  @HttpCode(204)
  async record(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckInDto) {
    await this.checkIns.record(actor, id, dto);
  }
}

@Module({
  controllers: [WelfareController],
  providers: [CasesService, CheckInsService, ContactsService],
  exports: [CasesService, CheckInsService],
})
export class WelfareModule {}
