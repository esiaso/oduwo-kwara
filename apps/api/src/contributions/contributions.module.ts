import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type Actor, FINANCE_VIEWERS, PAYMENT_VIEWERS } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { ChargesService } from '../money/charges.service.js';
import { ReasonDto } from '../people/people.dto.js';
import { AppealsService } from './appeals.service.js';
import {
  AppealDto,
  AppealFieldsDto,
  ExemptionDto,
  ExemptionQuery,
  IncomeDto,
  PaymentDto,
  PaymentQuery,
  StatusQuery,
  YearDto,
} from './contributions.dto.js';
import { ContributionsService } from './contributions.service.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('contributions')
@Controller('contributions')
export class ContributionsController {
  constructor(
    private readonly contributions: ContributionsService,
    private readonly charges: ChargesService,
  ) {}

  @Get('years')
  @Roles(...FINANCE_VIEWERS)
  years() {
    return this.charges.years();
  }

  @Post('years')
  @Roles('TREASURER')
  open(@CurrentActor() actor: Actor, @Body() dto: YearDto) {
    return this.charges.openYear(actor, dto.year);
  }

  @Post('years/:year/undo')
  @Roles('TREASURER')
  @HttpCode(204)
  async undo(@CurrentActor() actor: Actor, @Param('year', ParseIntPipe) year: number, @Body() dto: ReasonDto) {
    await this.charges.undoYear(actor, year, dto.reason);
  }

  @Get('status')
  @Roles(...FINANCE_VIEWERS)
  status(@CurrentActor() actor: Actor, @Query() query: StatusQuery) {
    return this.contributions.status(actor, query);
  }

  @Get('owing/:personId')
  @Roles('TREASURER')
  owing(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string) {
    return this.contributions.owing(actor, personId);
  }

  /** Open to every signed-in user: the service checks whose statement it is. */
  @Get('statement/:personId')
  statement(@CurrentActor() actor: Actor, @Param('personId', ParseUUIDPipe) personId: string) {
    return this.contributions.statement(actor, personId);
  }

  @Get('exemptions')
  @Roles(...FINANCE_VIEWERS)
  exemptions(@CurrentActor() actor: Actor, @Query() query: ExemptionQuery) {
    return this.contributions.exemptions(actor, query.year);
  }

  @Post('exemptions')
  @Roles('ADMIN', 'TREASURER')
  @HttpCode(204)
  async addExemption(@CurrentActor() actor: Actor, @Body() dto: ExemptionDto) {
    await this.contributions.addExemption(actor, dto);
  }

  @Post('exemptions/:id/end')
  @Roles('ADMIN', 'TREASURER')
  @HttpCode(204)
  async endExemption(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.contributions.endExemption(actor, id, dto.reason);
  }
}

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @Roles(...PAYMENT_VIEWERS)
  list(@Query() query: PaymentQuery) {
    return this.payments.list(query.search, query.page);
  }

  @Post()
  @Roles('TREASURER')
  record(@CurrentActor() actor: Actor, @Body() dto: PaymentDto) {
    return this.payments.record(actor, dto);
  }

  @Get('income')
  @Roles(...FINANCE_VIEWERS)
  income() {
    return this.payments.income();
  }

  @Post('income')
  @Roles('TREASURER')
  @HttpCode(204)
  async addIncome(@CurrentActor() actor: Actor, @Body() dto: IncomeDto) {
    await this.payments.addIncome(actor, dto);
  }

  /** Open to every signed-in user: the service shows only their own part. */
  @Get(':id')
  view(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.view(actor, id);
  }
}

@ApiTags('appeals')
@Controller('appeals')
export class AppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @Get()
  @Roles(...FINANCE_VIEWERS, 'MEMBER')
  list(@CurrentActor() actor: Actor) {
    return this.appeals.list(actor);
  }

  @Post()
  @Roles('TREASURER')
  open(@CurrentActor() actor: Actor, @Body() dto: AppealDto) {
    return this.appeals.open(actor, dto);
  }

  @Put(':id')
  @Roles('TREASURER')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AppealFieldsDto) {
    await this.appeals.update(actor, id, dto);
  }

  @Post(':id/close')
  @Roles('TREASURER')
  @HttpCode(204)
  async close(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.appeals.close(actor, id);
  }
}

@Module({
  controllers: [ContributionsController, PaymentsController, AppealsController],
  providers: [ContributionsService, PaymentsService, AppealsService],
  exports: [ContributionsService, PaymentsService, AppealsService],
})
export class ContributionsModule {}
